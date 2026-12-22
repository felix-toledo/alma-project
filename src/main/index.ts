import { execFile } from 'node:child_process'
import {
  app,
  nativeImage,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  MessageChannelMain,
  net,
  Notification,
  powerMonitor,
  protocol,
  session,
  shell,
  Tray,
  utilityProcess,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type UtilityProcess
} from 'electron'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { access, realpath } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type {
  CoordinatorToParent,
  HostRequest,
  McpServerStatus,
  ParentToCoordinator,
  PublicSettings,
  RemoteSettings,
  SecretProviderId,
  Settings
} from '../shared/types'
import { audit, initAudit } from '../shared/audit'
import { CatalogSchema, catalogIssues, type CatalogEntry } from '../shared/mcp-catalog'
import { createSecretStage, fillSecrets, StagedSecrets } from '../shared/mcp-connect'
import { unmaskMcp } from '../shared/mcp-secrets'
import { translate } from '../shared/i18n/messages'
import { OAUTH_LOGIN_TIMEOUT_MS } from '../shared/oauth'
import { acknowledgeNotice, threadReaders } from '../shared/attach/readers'
import { IDLE_POLL_MS } from '../shared/presence'
import { planRemoteChange, stripRemotePatch } from '../shared/remote/confirmations'
import { Grants, inspectGranted, openableAttachment, pickPaths, readGranted, touchesAttachmentStore } from './attach'
import { electronEngine } from './browser/engine'
import { registerPanelChannels } from './browser/panel-ipc'
import { fileAttachments } from './browser/attachments'
import { BrowserManager } from './browser/manager'
import { playYoutubeHost } from './browser/youtube-play'
import type { AnyBrowserRequest } from '../shared/browser/host'
import { newCommands } from './guard'
import { confirmationsOwed, decideAgentChange, decideSettingsChange, settingsReply } from '../shared/settings-policy'
import { UiPrefsPatchSchema } from '../shared/settings-registry'
import { connectInstagram, disconnectInstagram, instagramStatus, publishToInstagram } from './instagram'
import { mailChannels } from './mail-channels'
import { createCredentialStore } from './oauth/credentials'
import { createOAuthHostHandler, isOAuthRequest } from './oauth/host'
import { createLoopback } from './oauth/loopback'
import { openYoutube } from './youtube-open'
import { realProcessRun } from './process-run'
import { RunAborts } from './run-aborts'
import { installSpotify } from './spotify-install'
import { launchSpotify, readInstallState, realInstallProbes } from './spotify-host'
import { confirmOllama } from './ollama-confirm'
import { reapOllama } from './ollama-reap'
import { realReapDeps } from './ollama-reap-real'
import { acknowledgedProviders, attachPickTitle, hostConfirmation, mainError, mcpRemoteLines, REMOTE_OPEN_URLS, remoteDialog, securityDialog, settingsOwedLines, trayMenu, trayState } from './messages'
import { deliver, discard, registerSink } from './input-sinks'
import { movedExclusions } from './remote-exclusions'
import { type TrackerInput, type TrackerState, trackPresence } from './presence'
import { renderSvgToPng } from './render'
import { decrypt, encrypt, SECRET_PROVIDERS, secretsProtected, SettingsStore } from './settings'
import { applyFromAgent, skillsHandlers, type SkillsIpcDeps } from './skills-ipc'
import { createCatalog } from './catalog'
import { createSkillsStore, type SkillsStore } from './skills-store'

// Separate profile (settings + conversations) for testing or portable use.
// Dev runs inside electron.exe: without this the process and its notifications are called "Electron".
app.setName('Alma')
if (process.env.ALMA_USER_DATA) app.setPath('userData', process.env.ALMA_USER_DATA)

// Alma used to be called MultiAgente: carry its conversations, settings (with the key that decrypts the API keys)
// and Instagram session over once. Runs before Chromium reads the profile, so nothing there is open yet.
const legacyProfile = join(app.getPath('appData'), 'MultiAgente')
if (!process.env.ALMA_USER_DATA && existsSync(legacyProfile) && !existsSync(join(app.getPath('userData'), 'settings.json'))) {
  try {
    cpSync(legacyProfile, app.getPath('userData'), {
      recursive: true,
      filter: (path) => !/^(lockfile|Singleton\w*|Cache|Code Cache|GPUCache|DawnCache|Crashpad)$/.test(basename(path))
    })
  } catch (error) {
    console.error('[main] could not copy the MultiAgente data:', error)
  }
}

// Routines keep running in the tray, so a second launch should bring up the existing window instead.
if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

protocol.registerSchemesAsPrivileged([{ scheme: 'alma-vault', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])

const RESOURCES = join(__dirname, '../../resources')

/** The bundled MCP catalog; a broken file means no catalog, never a broken start. */
function loadCatalog(): CatalogEntry[] {
  try {
    const catalog = CatalogSchema.parse(JSON.parse(readFileSync(join(RESOURCES, 'mcp-catalog.json'), 'utf8')))
    const issues = catalogIssues(catalog)
    if (issues.length) throw new Error(issues.join('; '))
    return catalog.entries
  } catch (error) {
    console.error('[catalog] not loaded:', (error as Error).message)
    return []
  }
}
const startHidden = process.argv.includes('--hidden')

let settings: SettingsStore
let coordinator: UtilityProcess | null = null
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
/** Paired device names, owned by the coordinator; the turn-on dialog lists them (spec 026 AC-1.11). */
let dormantDeviceNames: string[] = []
/** The paths the window may ask `attach:inspect` and `attach:read` about (spec 030 AC-1.8). */
const attachGrants = new Grants()

function postToCoordinator(message: ParentToCoordinator, transfer?: Electron.MessagePortMain[]): void {
  coordinator?.postMessage(message, transfer)
}

let presence: TrackerState = { locked: false }

/** Presence signals (spec 034): what powerMonitor sees goes to the coordinator, which decides. Nothing is kept here. */
function trackAndPost(input: TrackerInput): void {
  const step = trackPresence(presence, input)
  presence = step.state
  // Dropped when there is no coordinator: never queued nor replayed (AC-1.4).
  for (const event of step.events) postToCoordinator({ type: 'presence', event })
}

function watchPresence(): void {
  const idleSec = (): number => powerMonitor.getSystemIdleTime()
  powerMonitor.on('lock-screen', () => trackAndPost({ type: 'lock', now: Date.now(), idleSec: idleSec() }))
  powerMonitor.on('suspend', () => trackAndPost({ type: 'suspend', now: Date.now(), idleSec: idleSec() }))
  powerMonitor.on('unlock-screen', () => trackAndPost({ type: 'unlock', now: Date.now() }))
  powerMonitor.on('resume', () => trackAndPost({ type: 'resume', now: Date.now() }))
  setInterval(() => {
    trackAndPost({ type: 'poll', now: Date.now(), idleSec: idleSec() })
    // The same poll, no new timer: the initiative engine holds the desktop while the person is locked or away (035 AC-3.4).
    postToCoordinator({ type: 'activity', locked: presence.locked, idleSec: idleSec() })
  }, IDLE_POLL_MS)
}

/** The skills folder, its store and the doors that open from the window and from agents (spec 056). */
let skillsStore: SkillsStore | undefined
function skillsDeps(): SkillsIpcDeps {
  skillsStore ??= createSkillsStore({
    folder: join(app.getPath('userData'), 'skills'),
    bundled: join(RESOURCES, 'skills'),
    tempRoot: join(app.getPath('userData'), 'skills-tmp'),
    state: { get: () => settings.get().skills, set: (next) => void settings.setSkills(next) },
    audit: (action, detail, actor) => audit({ action, actor: actor === 'agent' ? 'agent' : 'user', target: detail.skill, outcome: 'ok', detail: { ...(detail.files === undefined ? {} : { files: detail.files }) } })
  })
  return {
    store: skillsStore,
    state: { get: () => settings.get().skills, set: (next) => void settings.setSkills(next) },
    hasWindow: () => !!mainWindow,
    changed: () => {
      pushSettings(settings.get())
      mainWindow?.webContents.send('settings:changed')
    },
    pick: async (kind) => {
      const result = await dialog.showOpenDialog(mainWindow!, kind === 'folder' ? { properties: ['openDirectory'] } : { properties: ['openFile'], filters: [{ name: 'zip', extensions: ['zip'] }] })
      return result.canceled ? undefined : result.filePaths[0]
    }
  }
}

/**
 * The Catalog view's service (spec 056 S5). It saves through the window's own `updateSettings` (so the native confirmation of a
 * local program is the one of 017). The window holds the live statuses and the sign-in requests (they travel to the coordinator
 * on its own channel), so it sends the statuses with `catalog:list` and starts or ends a login itself after a switch.
 */
let catalogStatuses = new Map<string, McpServerStatus>()
let catalogService: ReturnType<typeof createCatalog> | undefined
function catalogApi(): ReturnType<typeof createCatalog> {
  catalogService ??= createCatalog({
    data: { entries: loadCatalog() },
    settings: () => settings.get(),
    status: (name) => catalogStatuses.get(name),
    updateSettings: (patch) => void updateSettings(patch),
    saveCatalogState: (next) => void settings.setCatalog(next),
    login: async () => undefined,
    logout: async () => undefined,
    pathKind: (path) => {
      try {
        return statSync(path).isDirectory() ? 'folder' : 'file'
      } catch {
        return 'none'
      }
    }
  })
  return catalogService
}

function pushSettings(updated: Settings): void {
  postToCoordinator({ type: 'settings', settings: updated })
  // A saved login a Do run used may have lost its right (057 AC-6.24).
  browser?.settingsChanged()
  applyBackgroundSettings(updated)
  applyVoiceHotkey(updated)
}

/** The settings save behind both the window and the tray kill switch (spec 026 T34). */
function updateSettings(patch: Partial<PublicSettings>, origin: 'window' | 'agent' = 'window'): PublicSettings {
  const actor = origin === 'agent' ? 'agent' : 'user'
  // The two changes that hand an agent more power than the person gave it get a native confirmation first.
  const commands = patch.mcpServers ? newCommands(settings.get().mcpServers, unmaskMcp(patch.mcpServers, settings.get().mcpServers)) : []
  const unlocking = patch.approvalMode === 'always-allow' && settings.get().approvalMode !== 'always-allow'
  if (commands.length || unlocking) {
    const text = securityDialog(settings.get().language, commands.length ? 'mcp' : 'always-allow', commands)
    const answer = dialog.showMessageBoxSync(mainWindow!, {
      type: 'warning',
      buttons: [text.allow, text.cancel],
      defaultId: 1,
      cancelId: 1,
      title: text.title,
      message: text.message,
      detail: text.detail
    })
    if (answer !== 0) {
      audit({ action: 'settings.update', actor, target: commands.length ? 'mcpServers' : 'approvalMode', outcome: 'denied' })
      throw new CancelledError(mainError(settings.get().language, 'cancelled'))
    }
  }
  // A remote server an agent proposed owes its own native confirmation as well (spec 052 AC-3.2); the window's own edits do not (AC-3.4).
  const remotes =
    origin === 'agent' && patch.mcpServers
      ? confirmationsOwed(settings.get(), { mcpServers: unmaskMcp(patch.mcpServers, settings.get().mcpServers) }, 'agent').flatMap((owed) => (owed.kind === 'mcpRemote' ? owed.names : []))
      : []
  if (remotes.length) {
    const text = securityDialog(settings.get().language, 'mcp-remote', mcpRemoteLines(settings.get().language, unmaskMcp(patch.mcpServers!, settings.get().mcpServers), remotes))
    const answer = dialog.showMessageBoxSync(mainWindow!, { type: 'warning', buttons: [text.allow, text.cancel], defaultId: 1, cancelId: 1, title: text.title, message: text.message, detail: text.detail })
    if (answer !== 0) {
      audit({ action: 'settings.update', actor, target: 'mcpServers', outcome: 'denied' })
      throw new CancelledError(mainError(settings.get().language, 'cancelled'))
    }
  }
  // Remote access widenings get one native confirmation each; a refusal saves nothing (spec 026 BR-29, AC-1.4).
  let remote: RemoteSettings | undefined
  let acknowledged: Settings['attachments'] | undefined
  if (patch.remote) {
    // The providers the Send files dialog names are the ones that read the remote chat's agent (spec 031 AC-1.4).
    const attachReaders = threadReaders(settings.get(), { agentId: settings.get().remote.agentId }, true, process.env)
    const planned = planRemoteChange(settings.get().remote, { ...settings.get().remote, ...patch.remote }, dormantDeviceNames, { activeVault: settings.get().activeVault, attachReaders })
    for (const confirmation of planned.confirmations) {
      const text = remoteDialog(settings.get().language, confirmation)
      const answer = dialog.showMessageBoxSync(mainWindow!, {
        type: 'warning',
        buttons: text.buttons,
        defaultId: text.defaultId,
        cancelId: text.defaultId,
        title: text.title,
        message: text.message,
        detail: text.detail
      })
      if (answer !== 0) {
        audit({ action: 'settings.update', actor: 'user', target: 'remote', outcome: 'denied' })
        throw new Error(mainError(settings.get().language, 'cancelled'))
      }
    }
    remote = planned.next
    // Allow was answered for every confirmation: the providers it named count as acknowledged (Cancel never reaches here).
    const owed = acknowledgedProviders(planned.confirmations)
    if (owed.length) acknowledged = acknowledgeNotice(settings.get().attachments, owed)
  }
  const effective = { ...patch, ...(remote ? { remote } : {}), ...(acknowledged ? { attachments: acknowledged } : {}) }
  const changed = changedKeys(effective as Record<string, unknown>)
  pushSettings(settings.update(effective))
  // The ones that widen what agents may do get their new value in the trail; the rest, just the name.
  if (changed.length) {
    audit({ action: 'settings.update', actor, target: changed.join(','), outcome: 'ok', ...(changed.includes('approvalMode') ? { detail: { approvalMode: settings.get().approvalMode } } : {}) })
  }
  return settings.getPublic()
}

let voiceHotkey = ''

/** The push-to-talk shortcut works from any app while the voice assistant is on. */
function applyVoiceHotkey(current: Settings): void {
  const wanted = current.voice.enabled ? current.voice.hotkey.trim() : ''
  if (wanted === voiceHotkey) return
  if (voiceHotkey) globalShortcut.unregister(voiceHotkey)
  voiceHotkey = ''
  if (!wanted) return
  try {
    if (globalShortcut.register(wanted, () => postToCoordinator({ type: 'voice.trigger' }))) voiceHotkey = wanted
    else console.error(`[main] the shortcut ${wanted} is already used by another app`)
  } catch (error) {
    console.error(`[main] invalid shortcut ${wanted}:`, error)
  }
}

/** The greeting conversation the window lands in at its next opening, held until then (spec 033 BR-29, plan G7). */
let landing: string | null = null

/** An opening is the window becoming visible from hidden, minimized or not created; a window already visible keeps it pending. */
function land(): void {
  if (!landing || !mainWindow) return
  mainWindow.webContents.send('app:openThread', landing)
  postToCoordinator({ type: 'landing.used', threadId: landing })
  landing = null
}

function showWindow(): void {
  if (!mainWindow) createWindow()
  mainWindow!.show()
  if (mainWindow!.isMinimized()) mainWindow!.restore()
  mainWindow!.focus()
}

function notify(title: string, body: string, threadId?: string, always = false): void {
  if (always && mainWindow) {
    // Windows can silently drop toasts (Focus Assist, an unregistered app id): reminders also show inside Alma.
    mainWindow.webContents.send('app:reminder', { title, body })
    if (!mainWindow.isFocused()) mainWindow.flashFrame(true)
  }
  if (!always && mainWindow?.isVisible() && mainWindow.isFocused()) return
  if (!Notification.isSupported()) return
  const notification = new Notification({ title, body, icon: join(RESOURCES, 'icon.png') })
  notification.on('click', () => {
    // Clicking the greeting's notification is its landing too, even on a window that was already visible.
    if (threadId && threadId === landing) land()
    showWindow()
    if (threadId) mainWindow?.webContents.send('app:openThread', threadId)
  })
  notification.show()
}

/** The login listener and the sealed credential store (spec 051, ADR 0024), built on first use. */
let oauthHost: ReturnType<typeof createOAuthHostHandler> | undefined
function oauthHandler(): ReturnType<typeof createOAuthHostHandler> {
  oauthHost ??= createOAuthHostHandler({
    loopback: createLoopback({
      openExternal: (url) => shell.openExternal(url),
      timeoutMs: OAUTH_LOGIN_TIMEOUT_MS,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout),
      pageText: (kind) => translate(settings.get().language, kind === 'done' ? 'mcp.loginDone' : kind === 'denied' ? 'mcp.loginPageDenied' : 'mcp.loginPageError')
    }),
    store: createCredentialStore({
      file: join(app.getPath('userData'), 'oauth-credentials.json'),
      seal: (text) => (secretsProtected() ? encrypt(text) : undefined),
      open: (cipher) => decrypt(cipher) || undefined
    })
  })
  return oauthHost
}

/** The person's own refusal in a native dialog, told apart from a failure so a host request can answer `cancelled`. */
class CancelledError extends Error {}

/** What the person typed in the password fields of a connect card, by thread and server name: in memory only, from the window straight to here (spec 052 AC-6.1). */
const stagedSecrets = createSecretStage(Date.now, 15 * 60_000)
const stagedKey = (threadId: string, server: string): string => `${threadId}|${server}`

/** A settings change an agent proposed and the person allowed on a card (spec 052): decided again here, from the settings of this moment. */
function applyAgentSettings(request: Extract<HostRequest, { action: 'settings.apply'; patch: unknown }>): { ok: boolean; message: string } {
  if (!mainWindow) return { ok: false, message: 'noWindow' }
  const empty: string[] = []
  let decided: ReturnType<typeof decideAgentChange>
  try {
    // The typed values join the entry here, so the coordinator and the model never hold them; a refusal below still drops them.
    const mcpServers = Object.fromEntries(
      Object.entries(request.patch.mcpServers).map(([name, config]) => {
        const filled = fillSecrets(config, stagedSecrets.take(stagedKey(request.origin.threadId, name)))
        empty.push(...filled.empty)
        return [name, filled.config]
      })
    )
    decided = decideAgentChange(settings.get(), { mcpServers })
  } catch {
    return { ok: false, message: 'invalid' }
  }
  if (!decided.ok) return { ok: false, message: 'invalid' }
  try {
    updateSettings(decided.patch, 'agent')
    mainWindow.webContents.send('settings:changed')
    return { ok: true, message: empty.length ? `applied:${empty.join(',')}` : 'applied' }
  } catch (error) {
    return { ok: false, message: error instanceof CancelledError ? 'cancelled' : 'invalid' }
  }
}

/** The interface preferences live in the window: it applies them and answers with the values it replaced; no answer in time means nothing changed (spec 041 AC-5.4). */
const UI_PREFS_WAIT_MS = 3000
const uiPrefsWaiting = new Map<string, (previous: unknown) => void>()
function applyUiPrefs(patch: unknown): Promise<{ ok: boolean; message: string }> {
  const parsed = UiPrefsPatchSchema.safeParse(patch)
  if (!mainWindow || !parsed.success || !Object.keys(parsed.data).length) return Promise.resolve({ ok: false, message: mainWindow ? 'invalid' : 'noWindow' })
  const id = randomUUID()
  return new Promise((done) => {
    const timer = setTimeout(() => {
      uiPrefsWaiting.delete(id)
      done({ ok: false, message: 'noWindow' })
    }, UI_PREFS_WAIT_MS)
    uiPrefsWaiting.set(id, (previous) => {
      clearTimeout(timer)
      done({ ok: true, message: JSON.stringify(UiPrefsPatchSchema.safeParse(previous).data ?? {}) })
    })
    mainWindow!.webContents.send('ui:prefs.apply', { id, patch: parsed.data })
  })
}

/** The home engine lives in the coordinator: a token typed on a card goes there from here and only whether it connected comes back (spec 041 AC-4.3). */
let homeConnectId = 0
const homeConnecting = new Map<number, (ok: boolean) => void>()
function connectHome(url: string, token: string): Promise<boolean> {
  const reqId = ++homeConnectId
  return new Promise((done) => {
    const timer = setTimeout(() => {
      homeConnecting.delete(reqId)
      done(false)
    }, 30_000)
    homeConnecting.set(reqId, (ok) => {
      clearTimeout(timer)
      done(ok)
    })
    postToCoordinator({ type: 'home.connect', reqId, url, token })
  })
}

/** An `update_settings` call the person allowed (spec 041): decided again here from the settings of this moment, with a native dialog for each change that widens what agents may do. */
async function applySettingsChanges(request: Extract<HostRequest, { action: 'settings.apply'; changes: unknown }>): Promise<{ ok: boolean; message: string }> {
  if (!mainWindow) return { ok: false, message: 'noWindow' }
  // What the person typed in the card's password fields: taken first, so any refusal below drops it (spec 041 AC-4.1).
  const typed = stagedSecrets.take(stagedKey(request.origin.threadId, 'settings')) ?? {}
  const decided = decideSettingsChange(settings.get(), request.changes)
  if (!decided.ok) return { ok: false, message: 'invalid' }
  // The program, remote-address and always-allow dialogs are asked by `updateSettings` itself; the rest are asked here.
  const lines = settingsOwedLines(settings.get().language, decided.owed)
  if (lines.length) {
    const text = securityDialog(settings.get().language, 'settings', lines)
    const answer = dialog.showMessageBoxSync(mainWindow, { type: 'warning', buttons: [text.allow, text.cancel], defaultId: 1, cancelId: 1, title: text.title, message: text.message, detail: text.detail })
    if (answer !== 0) {
      audit({ action: 'settings.update', actor: 'agent', target: decided.owed.map((item) => item.kind).join(','), outcome: 'denied' })
      return { ok: false, message: 'cancelled' }
    }
  }
  try {
    // The patch holds registry sections only; the xAI address goes the way the dialog sends it, from the public view, so no key is read here (spec 041 AC-3.6).
    const patch: Partial<PublicSettings> = { ...(decided.patch as Partial<PublicSettings>) }
    if (decided.providerAddress) {
      const { providers } = settings.getPublic()
      patch.providers = { ...providers, xai: { ...providers.xai, baseUrl: decided.providerAddress.xai } }
    }
    if (Object.keys(patch).length) updateSettings(patch, 'agent')
    // The mail accounts change through the store functions the Mail tab calls, so the label, limit and unknown-id rules run again (spec 041 AC-2.14, plan 3.8).
    if (decided.mail) {
      for (const { id, fields } of decided.mail.edits) {
        const stored = settings.get().mailAccounts.find((account) => account.id === id)
        if (!stored) return { ok: false, message: 'invalid' }
        const { id: _id, ...input } = stored
        if (!settings.saveMailAccount(id, { ...input, ...fields }).ok) return { ok: false, message: 'invalid' }
      }
      if (decided.mail.defaultId !== undefined && !settings.setMailDefault(decided.mail.defaultId).ok) return { ok: false, message: 'invalid' }
      pushSettings(settings.get())
      audit({ action: 'settings.update', actor: 'agent', target: decided.mail.edits.length ? 'mailAccounts' : 'mailDefaultId', outcome: 'ok' })
    }
    // The typed values go straight into the sealed store; the slot is all the trail and the reply say (006 AC-2.9).
    const empty: string[] = []
    for (const slot of decided.secrets) {
      const value = Object.hasOwn(typed, slot) ? typed[slot].trim() : ''
      const mailAccount = slot.startsWith('email:') ? slot.slice('email:'.length) : undefined
      if (!value || (mailAccount === undefined && !SECRET_PROVIDERS.includes(slot as SecretProviderId))) {
        empty.push(slot)
        continue
      }
      // A mail password is stored and audited as the Mail tab's own channel does: the target is `email:<id>`, never the value.
      if (mailAccount !== undefined) pushSettings(settings.setMailPassword(mailAccount, value))
      else pushSettings(settings.setApiKey(slot as SecretProviderId, value))
      audit({ action: 'secret.set', actor: 'user', target: slot, outcome: 'ok' })
    }
    // The Home Assistant token is not stored here: the engine verifies and seals it, with the address stored a moment ago.
    let home: 'connected' | 'failed' | undefined
    if (decided.homeToken) {
      const token = Object.hasOwn(typed, 'homeToken') ? typed.homeToken.trim() : ''
      const url = settings.get().home.externalUrl
      if (!token) empty.push('homeToken')
      else home = url && (await connectHome(url, token)) ? 'connected' : 'failed'
    }
    mainWindow?.webContents.send('settings:changed')
    return { ok: true, message: settingsReply(empty, home) }
  } catch (error) {
    return { ok: false, message: error instanceof CancelledError ? 'cancelled' : 'invalid' }
  }
}

/** Alma's own browser (spec 036): created at the first use, destroyed with the run, after five idle minutes or when the app quits. */
const BUILD_FACTS = { cookieEncryption: false }
let browser: BrowserManager | undefined
function browserManager(): BrowserManager {
  browser ??= new BrowserManager({
    engine: electronEngine({
      language: () => settings.get().language,
      mainWindow: () => mainWindow ?? undefined,
      icon: join(RESOURCES, 'icon.png')
    }),
    settings: () => settings.get(),
    audit,
    now: () => Date.now(),
    after: (ms, fn) => {
      const timer = setTimeout(fn, ms)
      return () => clearTimeout(timer)
    },
    // Stop in the window cancels the run exactly as the chat's Stop does (AC-2.2).
    stopRun: (threadId) => postToCoordinator({ type: 'run.stop', threadId }),
    // Spec 037: cookie encryption is not on in any build yet (T80), so «Keep logins» stays off.
    buildFacts: () => BUILD_FACTS,
    registerSink,
    newId: () => randomUUID(),
    saveLogin: (entry) => {
      settings.addSavedLogin(entry)
      audit({ action: 'browser.session.save', actor: 'user', target: entry.host, outcome: 'ok', detail: { host: entry.host } })
      pushSettings(settings.get())
      mainWindow?.webContents.send('settings:changed')
    },
    clearSensitive: () => {
      settings.clearBrowserSensitive()
      pushSettings(settings.get())
      mainWindow?.webContents.send('settings:changed')
    },
    attachments: fileAttachments(attachmentRoot()),
    realPath: (path) => realpath(path)
  })
  return browser
}

const isBrowserRequest = (request: HostRequest): request is AnyBrowserRequest => request.action.startsWith('browser.')

/** The aborts of what runs now, so a cancelled run ends its winget process (spec 046 AC-6.13) or stops its YouTube step (AC-7.6). */
const runAborts = new RunAborts()

async function handleHostRequest(request: HostRequest): Promise<{ ok: boolean; message: string }> {
  if (isBrowserRequest(request)) return browserManager().handle(request)
  if (isOAuthRequest(request)) return oauthHandler()(request)
  switch (request.action) {
    case 'skills.apply':
      return applyFromAgent(skillsDeps(), request.change)
    case 'settings.apply':
      return 'changes' in request ? applySettingsChanges(request) : applyAgentSettings(request)
    case 'ui.prefs':
      return applyUiPrefs(request.patch)
    case 'input.supply':
      return { ok: (await deliver(request.requestId, request.value)) === 'ok', message: '' }
    case 'home.secret.begin': {
      // Spec 056: the value goes window or Telegram -> here -> the coordinator's home step, never through a model call.
      const requestId = randomUUID()
      registerSink(requestId, {
        accept: async (value) => {
          postToCoordinator({ type: 'home.secret', requestId, value })
          return 'ok'
        },
        discard: () => {}
      })
      return { ok: true, message: requestId }
    }
    case 'instagram.publish':
      return publishToInstagram(request, settings.get().language).then((result) => {
        audit({ action: 'instagram.publish', actor: 'agent', outcome: result.ok ? 'ok' : 'error' })
        return result
      })
    case 'image.render':
      return renderSvgToPng(request)
    case 'trash': {
      // The coordinator already confined the path; refuse anything outside the active vault anyway.
      const vault = settings.get().activeVault
      if (!vault || !isInside(vault, request.path) || resolve(request.path) === resolve(vault)) {
        return { ok: false, message: 'Ruta fuera del vault.' }
      }
      await shell.trashItem(request.path)
      audit({ action: 'vault.trash', actor: 'agent', outcome: 'ok', detail: { path: relative(vault, request.path) } })
      return { ok: true, message: '' }
    }
    case 'secret.seal':
      return { ok: true, message: encrypt(request.text) }
    case 'secret.open':
      return { ok: true, message: decrypt(request.text) }
    case 'remote.confirm': {
      const confirmation = hostConfirmation(request.kind, request.params)
      if (!confirmation) return { ok: false, message: mainError(settings.get().language, 'missing-data') }
      const text = remoteDialog(settings.get().language, confirmation)
      const answer = dialog.showMessageBoxSync(mainWindow!, {
        type: 'warning',
        buttons: text.buttons,
        defaultId: text.defaultId,
        cancelId: text.defaultId,
        title: text.title,
        message: text.message,
        detail: text.detail
      })
      return { ok: answer === 0, message: '' }
    }
    case 'remote.open': {
      const url = REMOTE_OPEN_URLS[request.target as keyof typeof REMOTE_OPEN_URLS]
      if (!url) return { ok: false, message: mainError(settings.get().language, 'unknown-target') }
      if (request.target === 'tailscale-download') {
        const text = remoteDialog(settings.get().language, { kind: 'download', url })
        const answer = dialog.showMessageBoxSync(mainWindow!, {
          type: 'warning',
          buttons: text.buttons,
          defaultId: text.defaultId,
          cancelId: text.defaultId,
          title: text.title,
          message: text.message,
          detail: text.detail
        })
        if (answer !== 0) return { ok: false, message: '' }
      }
      await shell.openExternal(url)
      return { ok: true, message: '' }
    }
    case 'ollama.confirm':
      return confirmOllama(request, {
        showMessageBox: (options) => dialog.showMessageBoxSync(mainWindow!, options),
        language: () => settings.get().language,
        audit
      })
    case 'youtube.play': {
      const call = runAborts.begin(`youtube:${request.run.threadId}`)
      return playYoutubeHost(request, { flow: (run) => browserManager().flowPort(run, call.signal), audit, signal: call.signal }).finally(call.end)
    }
    case 'youtube.play.cancel':
      runAborts.cancel(`youtube:${request.threadId}`)
      return { ok: true, message: '' }
    case 'youtube.open':
      return openYoutube(request.url, { openExternal: (url) => shell.openExternal(url), audit })
    case 'spotify.launch':
      return launchSpotify({ openExternal: (address) => shell.openExternal(address), audit })
    case 'spotify.install': {
      const call = runAborts.begin('spotify-install')
      return installSpotify({ run: realProcessRun, signal: call.signal, audit }).finally(call.end)
    }
    case 'spotify.install.cancel':
      runAborts.cancel('spotify-install')
      return { ok: true, message: '' }
    case 'spotify.state': {
      const probes = realInstallProbes(realProcessRun, (path) => access(path).then(() => true, () => false), process.env)
      return { ok: true, message: JSON.stringify(await readInstallState(probes)) }
    }
    case 'net.online':
      return { ok: net.isOnline(), message: '' }
    // The coordinator already checked the record and the extension; main re-checks the real file (spec 030 AC-7.5).
    case 'attachment.open': {
      const target = openableAttachment(request.path, attachmentRoot())
      if (!target) {
        audit({ action: 'attachment.open', actor: 'user', outcome: 'denied' })
        return { ok: false, message: mainError(settings.get().language, 'no-programs') }
      }
      const failure = await shell.openPath(target)
      audit({ action: 'attachment.open', actor: 'user', outcome: failure ? 'error' : 'ok' })
      return { ok: !failure, message: failure }
    }
  }
}

/** Where the coordinator keeps chat attachments: `<userData>/inbox/attachments`. */
const attachmentRoot = (): string => join(app.getPath('userData'), 'inbox', 'attachments')

const defaultVaultPath = (): string => join(app.getPath('documents'), 'Alma', 'Vault')

function isInside(root: string, target: string): boolean {
  const rel = relative(resolve(root), resolve(target))
  return rel === '' || (!!rel && !rel.startsWith('..') && !isAbsolute(rel))
}

/**
 * `alma-vault://file/<vault-relative path>` serves images and attachments of the active vault to the editor,
 * which can't read the disk itself (sandboxed renderer). Only files inside the active vault are served.
 */
function registerVaultProtocol(): void {
  protocol.handle('alma-vault', async (req) => {
    const vault = settings.get().activeVault
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '')
    const target = resolve(vault, rel)
    if (!vault || !isInside(vault, target) || rel.split(/[\\/]/).some((part) => part.startsWith('.'))) {
      return new Response('Not found', { status: 404 })
    }
    // A symlink inside the vault must not lead out of it.
    try {
      if (!isInside(realpathSync(vault), realpathSync(target))) return new Response('Not found', { status: 404 })
    } catch {
      return new Response('Not found', { status: 404 })
    }
    // The window reads drawings embedded in notes with fetch(), which needs CORS; it's the only page this app loads.
    const file = await net.fetch(pathToFileURL(target).toString())
    const headers = new Headers(file.headers)
    headers.set('Access-Control-Allow-Origin', '*')
    return new Response(file.body, { status: file.status, headers })
  })
}

/** Starts the agent coordinator. It owns agent runs, tools, MCP connections, routines and thread storage. */
function startCoordinator(): void {
  coordinator = utilityProcess.fork(join(__dirname, 'coordinator.js'), [], {
    serviceName: 'Alma Coordinator',
    stdio: 'inherit'
  })
  // Spec 056: stale reviews go, and the starter skills are copied or upgraded (BR-19, BR-20) before the first run reads the folder.
  void skillsDeps().store.sweep().then(() => skillsDeps().store.syncStarters()).then(() => pushSettings(settings.get())).catch((error: Error) => console.error('[skills] starter sync failed:', error.message))
  postToCoordinator({ type: 'init', dataDir: app.getPath('userData'), settings: settings.get(), packaged: app.isPackaged, defaultVaultPath: defaultVaultPath(), catalog: loadCatalog() })
  coordinator.on('message', (message: CoordinatorToParent) => {
    switch (message.type) {
      case 'browser.siteAllow': {
        // The person chose «Always allow on <site>» on a card (spec 037 AC-2.9); only the desktop's answer reaches here.
        settings.addSiteAllow({ host: message.host, kind: message.kind })
        audit({ action: 'browser.siteAllow.add', actor: 'user', target: message.host, outcome: 'ok', detail: { host: message.host, kind: message.kind } })
        pushSettings(settings.get())
        mainWindow?.webContents.send('settings:changed')
        break
      }
      case 'alwaysAllow': {
        const current = settings.get().alwaysAllowTools
        if (!current.includes(message.toolName)) {
          audit({ action: 'always-allow.add', actor: 'user', target: message.toolName, outcome: 'ok' })
          pushSettings(settings.update({ alwaysAllowTools: [...current, message.toolName] }))
          mainWindow?.webContents.send('settings:changed')
        }
        break
      }
      case 'home.connected':
        homeConnecting.get(message.reqId)?.(message.ok)
        homeConnecting.delete(message.reqId)
        break
      case 'host.request':
        void handleHostRequest(message.request)
          .catch((error: Error) => ({ ok: false, message: error.message }))
          .then((result) => postToCoordinator({ type: 'host.result', reqId: message.reqId, ...result }))
        break
      case 'notify':
        notify(message.title, message.body, message.threadId, message.always)
        break
      case 'settings.patch':
        pushSettings(settings.update(stripRemotePatch(message.patch), 'coordinator'))
        mainWindow?.webContents.send('settings:changed')
        break
      case 'remote.devices':
        dormantDeviceNames = message.names
        break
      case 'landing':
        landing = message.threadId
        break
      case 'input.request':
        mainWindow?.webContents.send('input:request', message.request)
        break
      case 'input.closed':
        // A request that ended without a value (Stop, expiry, answered on Telegram): the consumer's staged sink goes too.
        if (message.why !== 'given') discard(message.requestId)
        mainWindow?.webContents.send('input:closed', message.requestId, message.why)
        break
    }
  })
  coordinator.on('exit', (code) => {
    coordinator = null
    if (code !== 0 && !quitting) {
      console.error(`[main] coordinator exited with code ${code}; restarting`)
      startCoordinator()
      // Renderers reconnect when they get a fresh port.
      mainWindow?.webContents.send('coordinator:restarted')
    }
  })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 860,
    minHeight: 560,
    show: false,
    backgroundColor: '#05070d',
    title: 'Alma',
    icon: nativeImage.createFromPath(join(RESOURCES, 'icon.png')),
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The voice assistant keeps listening and speaking while the window is hidden in the tray.
      backgroundThrottling: false
    }
  })
  mainWindow.on('ready-to-show', () => {
    if (!startHidden) mainWindow?.show()
  })
  // ponytail: a landing the coordinator reports after the first show at start waits for the next opening; a startup flag if that race shows up.
  mainWindow.on('show', land)
  mainWindow.on('restore', land)
  // The page cannot see that it is hidden (backgroundThrottling is off for the voice), so the robot is told and stops drawing (060 BR-6).
  const shown = (value: boolean) => (): void => mainWindow?.webContents.send('app:shown', value)
  mainWindow.on('show', shown(true))
  mainWindow.on('restore', shown(true))
  mainWindow.on('hide', shown(false))
  mainWindow.on('minimize', shown(false))
  // With the tray enabled, closing the window keeps the app (and its routines) running.
  mainWindow.on('close', (event) => {
    if (!quitting && settings.get().background.runInTray) {
      event.preventDefault()
      mainWindow?.hide()
    }
  })
  mainWindow.on('closed', () => (mainWindow = null))

  // Links from chat messages open in the system browser, never inside the app.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  const stayHere = (event: { preventDefault(): void }, url: string): void => {
    if (url !== mainWindow?.webContents.getURL()) event.preventDefault()
  }
  mainWindow.webContents.on('will-navigate', stayHere)
  mainWindow.webContents.on('will-redirect', stayHere)

  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function applyBackgroundSettings(current: Settings): void {
  const rule = trayState(current)
  if (rule.icon && !tray) {
    tray = new Tray(join(RESOURCES, 'tray.png'))
    tray.on('click', showWindow)
  } else if (!rule.icon && tray) {
    tray.destroy()
    tray = null
  }
  // Rebuilt on every push, so a change of language shows in the tray at once (spec 025 AC-1.7).
  if (tray) {
    const text = trayMenu(current.language)
    tray.setToolTip(text.tooltip)
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: text.open, click: showWindow },
        ...(rule.remoteOff
          ? [
              {
                label: text.remoteOff,
                click: () => updateSettings({ remote: { ...settings.get().remote, enabled: false } })
              } as const
            ]
          : []),
        { type: 'separator' },
        {
          label: text.quit,
          click: () => {
            quitting = true
            app.quit()
          }
        }
      ])
    )
  }
  const openAtLogin = current.background.launchAtLogin
  if (app.getLoginItemSettings().openAtLogin !== openAtLogin) {
    app.setLoginItemSettings({
      openAtLogin,
      path: process.execPath,
      // An unpackaged app needs its folder as the first argument.
      args: app.isPackaged ? ['--hidden'] : [app.getAppPath(), '--hidden']
    })
  }
}

/**
 * Only the top frame of our own window, still on the page we loaded, may call main: not a sub-frame, not another
 * window. (Navigation away is blocked in createWindow, so the window's current URL is the app's page.)
 */
function isTrusted(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame
  const page = mainWindow?.webContents.getURL().split('#')[0]
  return !!frame && !frame.parent && event.sender === mainWindow?.webContents && !!page && frame.url.split('#')[0] === page
}

function handle<A extends unknown[], R>(channel: string, fn: (event: IpcMainInvokeEvent, ...args: A) => R): void {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrusted(event)) {
      audit({ action: 'ipc.rejected', actor: 'system', target: channel, outcome: 'denied', throttle: true })
      throw new Error(mainError(settings.get().language, 'rejected-origin'))
    }
    return fn(event, ...(args as A))
  })
}

/** What Chromium may ask for: the microphone (voice) and copying to the clipboard. Never the camera, location, USB… */
function lockDownPermissions(): void {
  const allowed = (permission: string, details: object): boolean => {
    const { mediaType, mediaTypes } = details as { mediaType?: string; mediaTypes?: string[] }
    return permission === 'clipboard-sanitized-write' || (permission === 'media' && mediaType !== 'video' && !mediaTypes?.includes('video'))
  }
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => callback(contents === mainWindow?.webContents && allowed(permission, details)))
  session.defaultSession.setPermissionCheckHandler((contents, permission, _origin, details) => contents === mainWindow?.webContents && allowed(permission, details))
  // No <webview>: it would load content outside the sandbox settings of the window.
  app.on('web-contents-created', (_event, contents) => contents.on('will-attach-webview', (e) => e.preventDefault()))
}

const EXECUTABLE = /\.(exe|bat|cmd|com|msi|msp|scr|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|jar|reg|dll|cpl|pif|appx|msix|sh|command|app|desktop)$/i

/** Names of the settings a patch really changes, for the audit trail. */
function changedKeys(patch: Record<string, unknown>): string[] {
  const current = settings.get() as unknown as Record<string, unknown>
  return Object.keys(patch).filter((key) => JSON.stringify(patch[key]) !== JSON.stringify(current[key]))
}

function registerIpc(): void {
  ipcMain.on('window:refocus', (event) => {
    if (!isTrusted(event) || !mainWindow || mainWindow.isDestroyed()) return
    mainWindow.blur()
    mainWindow.focus()
  })
  // Hand the renderer a direct MessagePort to the coordinator.
  ipcMain.on('coordinator:connect', (event) => {
    if (!isTrusted(event)) return
    if (!coordinator) startCoordinator()
    const { port1, port2 } = new MessageChannelMain()
    postToCoordinator({ type: 'client' }, [port1])
    event.sender.postMessage('coordinator:port', null, [port2])
  })

  // The docked browser's commands (spec 055 AC-5.3): only from the main window, each payload validated, nothing when there is no session.
  registerPanelChannels(ipcMain, {
    trusted: (event) => isTrusted(event as IpcMainEvent),
    reject: (channel) => audit({ action: 'ipc.rejected', actor: 'system', target: channel, outcome: 'denied', throttle: true }),
    commands: () => browser?.panelCommands()
  })

  // The password fields of a connect card (spec 052 AC-6.1): values go from the window to memory in main, never to the coordinator.
  handle('mcp:stageSecrets', (_event, threadId: unknown, server: unknown, values: unknown) => {
    const parsed = StagedSecrets.safeParse({ threadId, server, values })
    if (parsed.success) stagedSecrets.put(stagedKey(parsed.data.threadId, parsed.data.server), parsed.data.values)
  })
  handle('mcp:dropSecrets', (_event, threadId: unknown, server: unknown) => {
    if (typeof threadId === 'string' && typeof server === 'string') stagedSecrets.drop(stagedKey(threadId, server))
  })
  // A typed secret goes window -> main -> the consumer's sink; the coordinator only learns the outcome (spec 054 AC-1.4).
  handle('input:answer', async (_event, requestId: unknown, answer: unknown) => {
    if (typeof requestId !== 'string') return
    const typed = typeof answer === 'object' && answer !== null && 'value' in answer && typeof answer.value === 'string' ? answer.value : null
    const outcome = typed !== null && (await deliver(requestId, typed)) === 'ok' ? 'given' : 'cancelled'
    if (outcome === 'cancelled') discard(requestId)
    postToCoordinator({ type: 'input.answered', requestId, outcome })
  })
  ipcMain.on('ui:prefs.applied', (event, answer: { id?: unknown; previous?: unknown }) => {
    if (!isTrusted(event) || typeof answer?.id !== 'string') return
    const resolveWaiting = uiPrefsWaiting.get(answer.id)
    uiPrefsWaiting.delete(answer.id)
    resolveWaiting?.(answer.previous)
  })
  handle('settings:get', (): PublicSettings => settings.getPublic())

  handle('settings:update', (_event, patch: Partial<PublicSettings>): PublicSettings => updateSettings(patch))

  handle('settings:setApiKey', (_event, provider: SecretProviderId, apiKey: string): PublicSettings => {
    if (!SECRET_PROVIDERS.includes(provider)) throw new Error(mainError(settings.get().language, 'unknown-provider'))
    pushSettings(settings.setApiKey(provider, apiKey))
    audit({ action: apiKey ? 'secret.set' : 'secret.clear', actor: 'user', target: provider, outcome: 'ok' })
    return settings.getPublic()
  })

  handle('settings:setCompanySecret', (_event, companyId: string, secret: string): PublicSettings => {
    if (typeof companyId !== 'string' || !settings.get().companies.some((c) => c.id === companyId)) throw new Error(mainError(settings.get().language, 'unknown-company'))
    pushSettings(settings.setCompanySecret(companyId, String(secret ?? '')))
    audit({ action: secret ? 'secret.set' : 'secret.clear', actor: 'user', target: `company:${companyId}`, outcome: 'ok' })
    return settings.getPublic()
  })

  // Spec 049: the mail accounts. A password travels only through mail:setPassword, never through settings:update.
  const mail = mailChannels({ settings, audit, push: pushSettings })
  handle('mail:saveAccount', (_event, id: unknown, input: unknown) => mail.saveAccount(id, input))
  handle('mail:removeAccount', (_event, id: unknown) => mail.removeAccount(id))
  handle('mail:setDefault', (_event, id: unknown) => mail.setDefault(id))
  handle('mail:setPassword', (_event, id: unknown, password: unknown) => mail.setPassword(id, password))

  handle('instagram:status', () => instagramStatus())
  handle('instagram:connect', () => {
    audit({ action: 'instagram.connect', actor: 'user', outcome: 'ok' })
    return connectInstagram(settings.get().language, mainWindow ?? undefined)
  })
  handle('instagram:disconnect', () => {
    audit({ action: 'instagram.disconnect', actor: 'user', outcome: 'ok' })
    return disconnectInstagram()
  })

  // Chat attachments (spec 030): the page reads only paths that came from a real File or the dialog, once each.
  ipcMain.on('attach:grant', (event, path: unknown) => {
    if (isTrusted(event) && typeof path === 'string') attachGrants.grant(path)
  })
  handle('attach:pick', () =>
    pickPaths(async () => {
      const options = { title: attachPickTitle(settings.get().language), properties: ['openFile' as const, 'multiSelections' as const] }
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      return result.canceled ? [] : result.filePaths
    }, attachGrants)
  )
  handle('attach:inspect', (_event, path: unknown) => inspectGranted(path as string, attachGrants))
  handle('attach:read', (_event, path: unknown) => readGranted(path as string, attachGrants))

  handle('catalog:list', (_event, statuses: unknown) => {
    catalogStatuses = new Map((Array.isArray(statuses) ? (statuses as McpServerStatus[]) : []).map((s) => [s.name, s]))
    return catalogApi().list()
  })
  handle('catalog:switch-on', async (_event, id: unknown, answers: unknown, secrets: unknown) => {
    const result = await catalogApi().switchOn(String(id), (answers ?? {}) as Record<string, string>, (secrets ?? {}) as Record<string, string>)
    mainWindow?.webContents.send('settings:changed')
    return result
  })
  handle('catalog:switch-off', (_event, id: unknown) => {
    const result = catalogApi().switchOff(String(id))
    mainWindow?.webContents.send('settings:changed')
    return result
  })
  handle('catalog:remove', async (_event, id: unknown) => {
    const result = await catalogApi().remove(String(id))
    mainWindow?.webContents.send('settings:changed')
    return result
  })

  const skillsApi = (): ReturnType<typeof skillsHandlers> => skillsHandlers(skillsDeps())
  handle('skills:set-enabled', (_event, name: unknown, on: unknown) => skillsApi().setEnabled(name, on))
  handle('skills:review', (_event, kind: unknown) => skillsApi().review(kind))
  handle('skills:confirm-import', (_event, id: unknown, resolution: unknown, newName: unknown) => skillsApi().confirmImport(id, resolution, newName))
  handle('skills:discard-review', (_event, id: unknown) => skillsApi().discardReview(id))
  handle('skills:restore-starters', () => skillsApi().restoreStarters())
  handle('skills:restore-original', (_event, name: unknown) => skillsApi().restoreOriginal(name))
  handle('skills:show-new-version', (_event, name: unknown) => skillsApi().showNewVersion(name))
  handle('skills:delete', (_event, name: unknown) => skillsApi().remove(name))

  handle('dialog:pickFolder', async (): Promise<string | null> => {
    const result = await dialog.showOpenDialog(mainWindow!, { properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : result.filePaths[0]
  })

  // Opening a file hands it to the OS, which would run a program: only folders and documents.
  handle('shell:openPath', (_event, path: string): string | Promise<string> => {
    if (typeof path !== 'string' || !isAbsolute(path) || !existsSync(path)) return mainError(settings.get().language, 'path-missing')
    // Stored attachments open only through attachments.open, which checks the type (spec 030 AC-7.5).
    if (touchesAttachmentStore(path, attachmentRoot())) {
      // no file name: an attachment is called what the person called it, and the trail never carries that
      audit({ action: 'shell.openPath', actor: 'user', outcome: 'denied' })
      return mainError(settings.get().language, 'no-programs')
    }
    if (statSync(path).isFile() && EXECUTABLE.test(path)) {
      audit({ action: 'shell.openPath', actor: 'user', target: basename(path), outcome: 'denied' })
      return mainError(settings.get().language, 'no-programs')
    }
    return shell.openPath(path)
  })

  handle('vault:defaultPath', defaultVaultPath)

  // «Forget» in Settings (spec 037 AC-4.4): checked here, because the window is not trusted with a shape.
  handle('browser:forget', async (_event, target: unknown): Promise<void> => {
    const entry = target as { host?: unknown; provider?: unknown } | null
    if (target === 'all') await browserManager().forget('all')
    else if (entry && typeof entry === 'object' && typeof entry.host === 'string' && entry.host.length > 0 && entry.host.length < 254 && (entry.provider === undefined || typeof entry.provider === 'string')) {
      await browserManager().forget({ host: entry.host, ...(entry.provider ? { provider: entry.provider } : {}) })
    }
    audit({ action: 'browser.session.forget', actor: 'user', target: target === 'all' ? 'all' : (entry as { host: string }).host, outcome: 'ok' })
  })

  // A folder renamed in Alma's own vault view keeps its remote exclusion: no dialog, only existing entries move (spec 028 AC-1.11).
  handle('remote:moveExclusions', (_event, args: unknown): void => {
    const vault = settings.get().activeVault
    const onDisk = (rel: string): boolean => {
      const target = resolve(vault, rel)
      return !!vault && isInside(vault, target) && existsSync(target)
    }
    const vaultExcluded = movedExclusions(settings.get().remote, args, onDisk)
    if (!vaultExcluded) return
    pushSettings(settings.update({ remote: { ...settings.get().remote, vaultExcluded } }))
    audit({ action: 'settings.update', actor: 'user', target: 'remote.vaultExcluded', outcome: 'ok' })
    mainWindow?.webContents.send('settings:changed')
  })
}

app.on('second-instance', showWindow)

app.whenReady().then(() => {
  // Windows shows notifications only for apps with an identity.
  app.setAppUserModelId('app.alma.desktop')
  // Without an installed shortcut the taskbar takes this identity's name and icon from the registry, else electron.exe's.
  if (process.platform === 'win32') {
    const key = 'HKCU\\Software\\Classes\\AppUserModelId\\app.alma.desktop'
    for (const [name, value] of [['DisplayName', 'Alma'], ['IconUri', join(RESOURCES, 'icon.ico')]]) {
      execFile('reg.exe', ['add', key, '/v', name, '/d', value, '/f'], () => undefined)
    }
  }
  settings = new SettingsStore(app.getPreferredSystemLanguages(), undefined, () => BUILD_FACTS)
  initAudit(app.getPath('userData'), 'main')
  // A server a previous run left behind is ended before the coordinator can start another (spec 061 AC-2.4)
  void reapOllama(app.getPath('userData'), realReapDeps)
  audit({ action: 'app.start', actor: 'system', outcome: 'ok', detail: { version: app.getVersion(), packaged: app.isPackaged } })
  lockDownPermissions()
  registerIpc()
  // What a crash left in the persistent session goes now (spec 037 AC-4.2); nothing happens when it was never used.
  void browserManager().cleanOnStart().catch(() => {})
  registerVaultProtocol()
  startCoordinator()
  // Alma started; a later restart of a crashed coordinator is not (plan 034 §9.1).
  postToCoordinator({ type: 'presence', event: { kind: 'start' } })
  watchPresence()
  createWindow()
  applyBackgroundSettings(settings.get())
  applyVoiceHotkey(settings.get())
  app.on('activate', showWindow)
})

app.on('will-quit', () => globalShortcut.unregisterAll())

app.on('before-quit', () => {
  quitting = true
  browser?.closeAll()
  coordinator?.kill()
  void reapOllama(app.getPath('userData'), realReapDeps)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !settings?.get().background.runInTray) app.quit()
})
