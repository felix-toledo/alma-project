import { guardOwnerUserId, sanitizeOwnerUserId } from '../shared/contacts/owner'
import { app, safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as z from 'zod/v4'
import { sanitizeAttachmentSettings } from '../shared/attach/settings'
import { sanitizeCalendarSettings } from '../shared/calendar/settings'
import { acceptChatPatch, sanitizeChatSettings } from '../shared/chat/toolActivity'
import { acceptBrowserPatch, type BuildFacts, sanitizeBrowserSettings, sanitizeSaved, withSiteAllow } from '../shared/browser/settings'
import type { AlwaysAllowEntry } from '../shared/browser/submit'
import { acceptDreamPatch, sanitizeDreamSettings } from '../shared/dream/settings'
import { acceptSearchPatch, sanitizeSearchSettings } from '../shared/search/settings'
import { acceptInitiativePatch, sanitizeInitiativeSettings } from '../shared/initiative/settings'
import { acceptRecommendationPatch, sanitizeRecommendationSettings } from '../shared/recommendation/settings'
import { acceptContactsPatch, sanitizeContactsSettings } from '../shared/contacts/settings'
import { applyMetaDefault, DEFAULT_AGENTS, defaultSettings, OFFICE_TOOLS } from '../shared/defaults'
import { type Language, parseLanguage, resolveLanguage } from '../shared/i18n/language'
import { acceptImagesPatch, migrateLegacyVision, omitLegacyVision, sanitizeImagesSettings } from '../shared/images/vision'
import { addAccount, type MailAccountError, type MailAccountInput, type MailAccountList, removeAccount, setDefault, updateAccount } from '../shared/mail/accounts'
import { migrateMailbox, sanitizeMailList } from '../shared/mail/migrate'
import { mapMcpSecrets, maskMcp, unmaskMcp } from '../shared/mcp-secrets'
import { migrateDefaults } from '../shared/migrate'
import { acceptOnboardingPatch, sanitizeOnboardingSettings } from '../shared/onboarding/settings'
import { sanitizeRemote } from '../shared/remote/settings'
import { sanitizeOllamaSettings } from '../shared/ollama/settings'
import { sanitizeSpotifySettings } from '../shared/spotify/settings'
import { acceptInstructionsPatch, readInstructions } from '../shared/instructions'
import { mainError } from './messages'
import type { PublicSettings, SecretProviderId, Settings } from '../shared/types'

const ENC_PREFIX = 'enc:'

/** The slots `settings:setApiKey` accepts. */
export const SECRET_PROVIDERS: readonly SecretProviderId[] = ['anthropic', 'xai', 'deepseek', 'vercel', 'meta', 'openai', 'telegram', 'elevenlabs', 'tavily', 'brave']

const languageSchema = z.enum(['es', 'en'])

function settingsPath(): string {
  return join(app.getPath('userData'), 'settings.json')
}

/**
 * Secrets are only ever written to disk sealed by the OS (DPAPI, Keychain, libsecret). Where that isn't available,
 * Linux's `basic_text` fallback included (a key sitting in a file), they stay in memory for the session and are
 * not persisted. ALMA_ALLOW_PLAINTEXT_SECRETS=1 brings the old behaviour back for machines that can't do better.
 */
export function secretsProtected(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false
  return !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text')
}

let warnedUnsealed = false

export function encrypt(secret: string): string {
  if (!secret) return ''
  if (secretsProtected()) return ENC_PREFIX + safeStorage.encryptString(secret).toString('base64')
  if (process.env.ALMA_ALLOW_PLAINTEXT_SECRETS === '1') return secret
  if (!warnedUnsealed) {
    warnedUnsealed = true
    console.error('[settings] the system has no secure storage: keys are not saved to disk (they only live in this session).')
  }
  return ''
}

export function decrypt(stored: string): string {
  if (!stored.startsWith(ENC_PREFIX)) return stored
  try {
    return safeStorage.decryptString(Buffer.from(stored.slice(ENC_PREFIX.length), 'base64'))
  } catch {
    return ''
  }
}

/** Owns settings.json. API keys are encrypted at rest and never leave the main/coordinator processes. */
export class SettingsStore {
  private settings: Settings
  /** A secret was found unsealed on disk (older versions, or a machine without a keychain): rewrite sealed. */
  private legacyPlaintext = false
  /** A key was found in a model field on disk and blanked: rewrite without it. */
  private wipedKey = false
  /** Exa was dropped (it trains on queries): a key stored for it is not carried over, and the file is rewritten without it. */
  private droppedExa = false
  /** Set only when the person chose a language; without it `language` keeps following the system (spec 025 D3). */
  private explicitLanguage: Language | undefined

  /** The old single mailbox moved into the list on this load (spec 049 BR-8). */
  private migratedMail = false

  constructor(
    private readonly systemLocales: readonly string[],
    private readonly newId: () => string = randomUUID,
    /** What this build can do (spec 037 AC-4.10): «Keep logins» needs encrypted cookies, which no build has yet. */
    private readonly buildFacts: () => BuildFacts = () => ({ cookieEncryption: false })
  ) {
    this.settings = this.load()
    this.settings.language = resolveLanguage(this.explicitLanguage, this.systemLocales)
    // Meta is the default provider now: saves from before move over once, if there is a Meta key (spec 024).
    const migrated = applyMetaDefault(this.settings, !!(this.settings.providers.meta.apiKey || process.env.META_API_KEY))
    const movedToMeta = migrated !== this.settings
    this.settings = migrated
    // The vision model moves from the House tab to the Images tab once (spec 038). A fresh install has nothing to rewrite.
    const vision = migrateLegacyVision(this.settings)
    this.settings = vision.settings
    const movedVision = vision.changed && existsSync(settingsPath())
    // Resealing without a keychain would blank the keys on disk, so only when they can be sealed.
    // The moved mailbox is written when its password can be sealed (or there is none), so the old keys leave the file (spec 049 AC-2.6).
    const movedMail = this.migratedMail && (secretsProtected() || !Object.keys(this.settings.mailSecrets).length)
    if (this.wipedKey || this.droppedExa || vision.wipedKey || movedMail || ((this.legacyPlaintext || movedToMeta || movedVision) && secretsProtected())) this.save()
  }

  /** MCP values whose ciphertext could not be decrypted, by server and key: the next save writes it back instead of an empty string. */
  private undecryptable = new Map<string, string>()

  private open(stored: string | undefined): string {
    if (stored && !stored.startsWith(ENC_PREFIX)) this.legacyPlaintext = true
    return decrypt(stored ?? '')
  }

  private load(): Settings {
    // What a fresh install ships is written in the language in effect: the chosen one, or the system's.
    let base = defaultSettings(resolveLanguage(this.explicitLanguage, this.systemLocales))
    if (!existsSync(settingsPath())) return base
    try {
      const stored = JSON.parse(readFileSync(settingsPath(), 'utf8')) as Partial<Settings>
      this.explicitLanguage = parseLanguage(stored.language)
      base = defaultSettings(resolveLanguage(this.explicitLanguage, this.systemLocales))
      // A key pasted into a model field would be sent as a model name and sit unencrypted on disk: blanked here, the file rewritten.
      const images = sanitizeImagesSettings(stored.images, base.images)
      this.wipedKey = images.wipedKey
      this.droppedExa = !!(stored.providers as Record<string, unknown> | undefined)?.exa
      const merged: Settings = {
        ...base,
        ...stored,
        providers: {
          anthropic: { apiKey: this.open(stored.providers?.anthropic?.apiKey ?? '') },
          xai: {
            apiKey: this.open(stored.providers?.xai?.apiKey ?? ''),
            baseUrl: stored.providers?.xai?.baseUrl || base.providers.xai.baseUrl
          },
          deepseek: { apiKey: this.open(stored.providers?.deepseek?.apiKey ?? '') },
          vercel: { apiKey: this.open(stored.providers?.vercel?.apiKey ?? '') },
          meta: { apiKey: this.open(stored.providers?.meta?.apiKey ?? '') },
          openai: { apiKey: this.open(stored.providers?.openai?.apiKey ?? '') },
          telegram: { apiKey: this.open(stored.providers?.telegram?.apiKey ?? '') },
          elevenlabs: { apiKey: this.open(stored.providers?.elevenlabs?.apiKey ?? '') },
          tavily: { apiKey: this.open(stored.providers?.tavily?.apiKey ?? '') },
          brave: { apiKey: this.open(stored.providers?.brave?.apiKey ?? '') }
        },
        telegram: { ...base.telegram, ...stored.telegram, ownerUserId: sanitizeOwnerUserId(stored.telegram?.ownerUserId) },
        voice: { ...base.voice, ...stored.voice },
        whatsapp: { ...base.whatsapp, ...stored.whatsapp },
        // The old vision keys come only from the file, for the one-time move into `images.vision` (spec 038).
        home: { ...base.home, ...stored.home },
        remote: { ...base.remote, ...sanitizeRemote(stored.remote) },
        companies: stored.companies ?? [],
        mcpServers: mapMcpSecrets(stored.mcpServers ?? {}, (value, name, key) => {
          const plain = this.open(value)
          if (value && !plain) this.undecryptable.set(`${name} ${key}`, value)
          return plain
        }),
        companySecrets: Object.fromEntries(Object.entries(stored.companySecrets ?? {}).map(([id, value]) => [id, this.open(value)])),
        autoReview: { ...base.autoReview, ...stored.autoReview },
        // Settings saved by older versions lack these sections.
        images: images.images,
        instagram: { ...base.instagram, ...stored.instagram },
        background: { ...base.background, ...stored.background },
        privacy: { ...base.privacy, ...stored.privacy },
        attachments: sanitizeAttachmentSettings(stored.attachments),
        chat: sanitizeChatSettings(stored.chat),
        dream: sanitizeDreamSettings(stored.dream),
        browser: sanitizeBrowserSettings(stored.browser, this.buildFacts()),
        search: sanitizeSearchSettings(stored.search),
        initiatives: sanitizeInitiativeSettings(stored.initiatives),
        recommendations: sanitizeRecommendationSettings(stored.recommendations),
        calendars: sanitizeCalendarSettings(stored.calendars),
        spotify: sanitizeSpotifySettings(stored.spotify),
        ollama: sanitizeOllamaSettings(stored.ollama),
        contacts: sanitizeContactsSettings(stored.contacts, (stored.companies ?? []).map((c) => c.id)),
        // A file with no section is from before the onboarding: those people are not interrupted (spec 042 AC-1.2).
        onboarding: sanitizeOnboardingSettings(stored.onboarding, false),
        // Spec 056: a missing or broken field reads as empty; skills and catalog state are sanitized where they are written.
        instructions: readInstructions(stored.instructions).value,
        skills: { ...base.skills, ...stored.skills },
        catalog: { ...base.catalog, ...stored.catalog },
        routines: stored.routines ?? []
      }
      // Spec 049: the single mailbox of older versions becomes the first account once; afterwards the old keys are never read.
      // The old single mailbox is read here only, from the raw file, for the one-time move.
      const legacy = stored as unknown as { email?: Record<string, unknown>; providers?: { email?: { apiKey?: string } } }
      const legacyPassword = this.open(legacy.providers?.email?.apiKey ?? '')
      if (stored.mailMigrated) {
        const list = sanitizeMailList(stored.mailAccounts, stored.mailDefaultId)
        const sealed = (stored.mailSecrets ?? {}) as Record<string, unknown>
        merged.mailAccounts = list.accounts
        merged.mailDefaultId = list.defaultId
        merged.mailSecrets = Object.fromEntries(list.accounts.map((a) => [a.id, this.open(typeof sealed[a.id] === 'string' ? (sealed[a.id] as string) : '')] as const).filter(([, password]) => password))
      } else {
        const moved = migrateMailbox({ ...legacy.email, password: legacyPassword }, this.newId())
        merged.mailAccounts = moved.list.accounts
        merged.mailDefaultId = moved.list.defaultId
        merged.mailSecrets = moved.secrets
        merged.mailMigrated = true
        this.migratedMail = true
      }
      // The old key came in with the spread of the stored file; it is never kept (spec 049 AC-2.6).
      delete (merged as { email?: unknown }).email
      if (!merged.agents?.length) merged.agents = base.agents
      // Only «Ey Alma» ships now (its id stays hola_alma); older saves may still name hey_jarvis, alexa or hey_mycroft.
      if (merged.voice.wakeWord !== 'off') merged.voice.wakeWord = 'hola_alma'
      // Agents saved before the Office tools existed: readers get office_read, writers all three. Once.
      if (!stored.officeToolsAdded) {
        merged.agents = merged.agents.map((agent) => {
          const add = agent.tools.includes('write_file') ? OFFICE_TOOLS : agent.tools.includes('read_file') ? ['office_read'] : []
          return { ...agent, tools: [...new Set([...agent.tools, ...add])] }
        })
        merged.officeToolsAdded = true
      }
      // Saves from before the Multimedia agent get it once (and keep it deleted if they delete it).
      if (!stored.multimediaAdded) {
        const multimedia = DEFAULT_AGENTS.find((a) => a.id === 'multimedia')
        if (multimedia && !merged.agents.some((a) => a.id === 'multimedia')) merged.agents = [...merged.agents, structuredClone(multimedia)]
        merged.multimediaAdded = true
      }
      // Agents saved before compose_image existed get it wherever they could generate images.
      merged.agents = merged.agents.map((agent) =>
        agent.tools.includes('generate_image') && !agent.tools.includes('compose_image')
          ? {
              ...agent,
              tools: [...agent.tools, 'compose_image'],
              autoApproveTools: agent.autoApproveTools?.includes('generate_image')
                ? [...agent.autoApproveTools, 'compose_image']
                : agent.autoApproveTools
            }
          : agent
      )
      return merged
    } catch {
      // A file that exists but cannot be read is not a first run.
      return { ...base, onboarding: sanitizeOnboardingSettings(undefined, false) }
    }
  }

  private save(): void {
    const dir = app.getPath('userData')
    mkdirSync(dir, { recursive: true })
    const { language: _resolved, ...saved } = this.settings
    const onDisk: Omit<Settings, 'language' | 'email' | 'providers'> & { language?: Language; providers: Omit<Settings['providers'], 'email'> } = {
      ...saved,
      ...(this.explicitLanguage ? { language: this.explicitLanguage } : {}),
      providers: {
        anthropic: { apiKey: encrypt(this.settings.providers.anthropic.apiKey) },
        xai: { ...this.settings.providers.xai, apiKey: encrypt(this.settings.providers.xai.apiKey) },
        deepseek: { apiKey: encrypt(this.settings.providers.deepseek.apiKey) },
        vercel: { apiKey: encrypt(this.settings.providers.vercel.apiKey) },
        meta: { apiKey: encrypt(this.settings.providers.meta.apiKey) },
        openai: { apiKey: encrypt(this.settings.providers.openai.apiKey) },
        telegram: { apiKey: encrypt(this.settings.providers.telegram.apiKey) },
        elevenlabs: { apiKey: encrypt(this.settings.providers.elevenlabs.apiKey) },
        tavily: { apiKey: encrypt(this.settings.providers.tavily.apiKey) },
        brave: { apiKey: encrypt(this.settings.providers.brave.apiKey) }
      },
      mcpServers: mapMcpSecrets(this.settings.mcpServers, (value, name, key) => {
        const lost = this.undecryptable.get(`${name} ${key}`)
        if (!value && lost) return lost
        this.undecryptable.delete(`${name} ${key}`)
        return encrypt(value)
      }),
      companySecrets: Object.fromEntries(Object.entries(this.settings.companySecrets).map(([id, value]) => [id, encrypt(value)])),
      // One sealed slot per account, keyed by id; an account with no password holds an empty string (spec 049 AC-7.1).
      mailSecrets: Object.fromEntries(this.settings.mailAccounts.map((a) => [a.id, encrypt(this.settings.mailSecrets[a.id] ?? '')]))
    }
    const tmp = settingsPath() + '.tmp'
    writeFileSync(tmp, JSON.stringify(onDisk, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, settingsPath())
  }

  get(): Settings {
    return this.settings
  }

  getPublic(): PublicSettings {
    const { providers, companySecrets, mailSecrets, mailAccounts, ...rest } = this.settings
    return {
      ...rest,
      mailAccounts: mailAccounts.map((a) => ({ ...a, isDefault: a.id === rest.mailDefaultId, hasPassword: !!mailSecrets[a.id] })),
      mcpServers: maskMcp(rest.mcpServers),
      companyPasswords: Object.fromEntries(Object.entries(companySecrets).map(([id, value]) => [id, !!value])),
      providers: {
        anthropic: { hasKey: !!providers.anthropic.apiKey, fromEnv: !!process.env.ANTHROPIC_API_KEY },
        xai: { hasKey: !!providers.xai.apiKey, fromEnv: !!process.env.XAI_API_KEY, baseUrl: providers.xai.baseUrl },
        deepseek: { hasKey: !!providers.deepseek.apiKey, fromEnv: !!process.env.DEEPSEEK_API_KEY },
        vercel: { hasKey: !!providers.vercel.apiKey, fromEnv: !!process.env.AI_GATEWAY_API_KEY },
        meta: { hasKey: !!providers.meta.apiKey, fromEnv: !!process.env.META_API_KEY },
        openai: { hasKey: !!providers.openai.apiKey, fromEnv: !!process.env.OPENAI_API_KEY },
        telegram: { hasKey: !!providers.telegram.apiKey, fromEnv: !!process.env.TELEGRAM_BOT_TOKEN },
        elevenlabs: { hasKey: !!providers.elevenlabs.apiKey, fromEnv: !!process.env.ELEVENLABS_API_KEY },
        // No environment variable is read for the search keys.
        tavily: { hasKey: !!providers.tavily.apiKey, fromEnv: false },
        brave: { hasKey: !!providers.brave.apiKey, fromEnv: false }
      }
    }
  }

  /** «Always allow» on a submission or upload card (spec 037 AC-2.9): one entry for that site and kind, once. */
  addSiteAllow(entry: AlwaysAllowEntry): void {
    this.settings.browser = withSiteAllow(this.settings.browser, entry)
    this.save()
  }

  /** The person chose «Keep» on a login card (spec 037 AC-4.3, AC-4.7): the site or provider joins the saved list, once. */
  addSavedLogin(entry: { host: string; provider?: string }): void {
    this.settings.browser = { ...this.settings.browser, saved: sanitizeSaved([...this.settings.browser.saved, entry]) }
    this.save()
  }

  /** «Borrar mi historial» (spec 037 AC-4.8): the saved logins and the «Always allow» list go. */
  clearBrowserSensitive(): void {
    this.settings.browser = { ...this.settings.browser, saved: [], alwaysAllow: [] }
    this.save()
  }

  /** Applies a partial update from the renderer. Provider secrets are changed only through setApiKey. */
  update(patch: Partial<PublicSettings>, from: 'window' | 'coordinator' = 'window'): Settings {
    // The account list and its passwords change only through the mail channels (spec 049 AC-7.2).
    const { providers, companyPasswords: _derived, mailAccounts: _accounts, mailDefaultId: _default, mailMigrated: _migrated, language, chat, dream, browser, search, initiatives, recommendations, contacts, onboarding, images, home, mcpServers, instructions, skills: _skills, catalog: _catalog, calendars, spotify, ollama, ...rest } = patch
    // Validated before anything changes, so a bad value leaves the settings untouched.
    const parsed = language === undefined ? undefined : languageSchema.safeParse(language)
    if (parsed && !parsed.success) throw new Error(mainError(this.settings.language, 'invalid-language'))
    const chosen = parsed?.data
    const previous = this.settings.language
    // Values the window sent back masked keep what is stored (F6); done first because it throws when nothing is stored.
    const unmasked = mcpServers === undefined ? undefined : unmaskMcp(mcpServers, this.settings.mcpServers)
    delete (rest as Record<string, unknown>).mailSecrets
    const previousOnboarding = this.settings.onboarding
    const previousTelegram = this.settings.telegram
    this.settings = { ...this.settings, ...rest }
    // The owner's Telegram id is written by the coordinator at bind, never by the window (spec 043 AC-1.5).
    if (rest.telegram !== undefined) this.settings.telegram = guardOwnerUserId(previousTelegram, this.settings.telegram, from)
    if (unmasked) this.settings.mcpServers = unmasked
    // A malformed switch keeps the previous value (spec 040 AC-1.3).
    if (chat !== undefined) this.settings.chat = acceptChatPatch(this.settings.chat, chat)
    // Over the limit or malformed: the stored fields stay (spec 056 AC-1.2). Skills and catalog state change only through their own paths.
    if (instructions !== undefined) this.settings.instructions = acceptInstructionsPatch(this.settings.instructions, instructions)
    // A bad cap or switch keeps the previous value (spec 033 AC-1.3).
    if (dream !== undefined) this.settings.dream = acceptDreamPatch(this.settings.dream, dream)
    // A bad switch or entry keeps the previous value (spec 036 AC-4.6).
    if (browser !== undefined) this.settings.browser = acceptBrowserPatch(this.settings.browser, browser, this.buildFacts())
    // Same for web search: a bad cap or switch keeps the previous value (spec 044).
    if (search !== undefined) this.settings.search = acceptSearchPatch(this.settings.search, search)
    // The registry changes only through the coordinator's calendar requests, never from the window (spec 050 AC-2.4).
    if (calendars !== undefined && from === 'coordinator') this.settings.calendars = sanitizeCalendarSettings(calendars)
    // The Spotify client id changes only through the coordinator's own request (spec 046).
    if (spotify !== undefined && from === 'coordinator') this.settings.spotify = sanitizeSpotifySettings(spotify)
    // Spec 061 AC-5.6: the window and the settings tool never reach it; only the coordinator writes it
    if (ollama !== undefined && from === 'coordinator') this.settings.ollama = sanitizeOllamaSettings(ollama)
    // Same for the initiatives (spec 035 AC-1.3).
    if (initiatives !== undefined) this.settings.initiatives = acceptInitiativePatch(this.settings.initiatives, initiatives)
    // Same for the recommended tasks (spec 057 AC-1.4).
    if (recommendations !== undefined) this.settings.recommendations = acceptRecommendationPatch(this.settings.recommendations, recommendations)
    // Invalid entries keep the previous list; the spaces follow the companies that exist (spec 043 AC-2.3, AC-8.6).
    this.settings.contacts = acceptContactsPatch(this.settings.contacts, contacts, this.settings.companies.map((c) => c.id))
    // Only known, valid fields get in; a secret or an unknown key in the patch is dropped (spec 042 AC-5.4).
    if (onboarding !== undefined) this.settings.onboarding = acceptOnboardingPatch(previousOnboarding, onboarding)
    // `images` is replaced whole, so a patch that leaves the see choice out or malforms it keeps the current one (spec 038 AC-1.8).
    if (images !== undefined) this.settings.images = acceptImagesPatch(this.settings.images, images)
    // The old House vision keys never come back (AC-3.4).
    if (home !== undefined) this.settings.home = omitLegacyVision(home)
    if (chosen) {
      this.explicitLanguage = chosen
      this.settings.language = chosen
      // The shipped words nobody edited follow the language; what the person wrote stays as it is (AC-8.2, AC-4.1).
      if (chosen !== previous) this.settings = migrateDefaults(this.settings, previous, chosen)
    }
    if (providers?.xai?.baseUrl !== undefined) {
      this.settings.providers.xai.baseUrl = providers.xai.baseUrl.trim() || defaultSettings().providers.xai.baseUrl
    }
    this.save()
    return this.settings
  }

  /** Skills on/off and starter bookkeeping change only through the skills store and its handlers, never through `update` (spec 056 AC-2.8). */
  setSkills(next: Settings['skills']): Settings {
    this.settings.skills = next
    this.save()
    return this.settings
  }

  /** Which servers came from the bundled catalog (spec 056 AC-5.8); written only by the catalog service. */
  setCatalog(next: Settings['catalog']): Settings {
    this.settings.catalog = next
    this.save()
    return this.settings
  }

  /** A company's mailbox password (empty = forget it). */
  setCompanySecret(companyId: string, secret: string): Settings {
    const { [companyId]: _old, ...others } = this.settings.companySecrets
    this.settings.companySecrets = secret.trim() ? { ...others, [companyId]: secret.trim() } : others
    this.save()
    return this.settings
  }

  private mailList(): MailAccountList {
    return { accounts: this.settings.mailAccounts, defaultId: this.settings.mailDefaultId }
  }

  private applyMailList(list: MailAccountList): void {
    this.settings.mailAccounts = list.accounts
    this.settings.mailDefaultId = list.defaultId
  }

  /** Adds (`id` null) or edits an account; its password is never touched here. A new account gets a fresh id that is never reused (BR-1). */
  saveMailAccount(id: string | null, input: MailAccountInput): { ok: true; id: string } | { ok: false; error: MailAccountError } {
    const accountId = id ?? this.newId()
    const result = id === null ? addAccount(this.mailList(), input, accountId) : updateAccount(this.mailList(), id, input)
    if (!result.ok) return { ok: false, error: result.error }
    this.applyMailList(result.value)
    this.save()
    return { ok: true, id: accountId }
  }

  /** The account and its sealed password go together; the default moves to the oldest remaining. */
  removeMailAccount(id: string): Settings {
    this.applyMailList(removeAccount(this.mailList(), id))
    const { [id]: _gone, ...others } = this.settings.mailSecrets
    this.settings.mailSecrets = others
    this.save()
    return this.settings
  }

  setMailDefault(id: string): { ok: true } | { ok: false; error: MailAccountError } {
    const result = setDefault(this.mailList(), id)
    if (!result.ok) return { ok: false, error: result.error }
    this.applyMailList(result.value)
    this.save()
    return { ok: true }
  }

  /** An account's password (empty = forget it). App passwords are shown in groups, so whitespace is dropped. Throws for an account that does not exist and stores nothing (AC-7.5). */
  setMailPassword(id: string, password: string): Settings {
    if (!this.settings.mailAccounts.some((a) => a.id === id)) throw new Error(mainError(this.settings.language, 'unknown-account'))
    const { [id]: _old, ...others } = this.settings.mailSecrets
    const clean = password.replace(/\s+/g, '')
    this.settings.mailSecrets = clean ? { ...others, [id]: clean } : others
    this.save()
    return this.settings
  }

  setApiKey(provider: SecretProviderId, apiKey: string): Settings {
    this.settings.providers[provider].apiKey = apiKey.trim()
    this.save()
    return this.settings
  }
}
