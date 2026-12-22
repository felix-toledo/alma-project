// Agent coordinator: runs in an Electron utilityProcess and talks to renderers over MessagePorts.
import { hostname } from 'node:os'
import type { MessagePortMain } from 'electron'
import { audit, initAudit } from '../shared/audit'
import { runKindOf } from '../shared/browser/offers'
import { withSiteAllow } from '../shared/browser/settings'
import { effectiveProfile } from '../shared/defaults'
import type { JudgmentRule } from '../shared/home'
import { compareText, formatDateTime } from '../shared/i18n/format'
import { translate } from '../shared/i18n/messages'
import type {
  AudioEnvelope,
  ChatMessage,
  CoordinatorMessage,
  CoordinatorRequest,
  CoordinatorToParent,
  HostRequest,
  LiveEvent,
  ParentToCoordinator,
  PendingApproval,
  RemoteStatus,
  RequestEnvelope,
  Routine,
  Company,
  Settings,
  Thread
} from '../shared/types'
import { REMOTE_LIMITS } from '../shared/remote/api'
import { signEs256 } from '../shared/remote/crypto'
import { effectiveRelayDomain, RELAY_DOMAIN, relayAvailable } from '../shared/remote/relay-config'
import { readShellManifest } from '../shared/remote/relay-shell'
import { overlayRelayStatus } from '../shared/remote/relay-status'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CalendarService } from './calendar/service'
import { hostCalendarCredentials } from './calendar/credentials'
import { createIcsParser } from './calendar/ics-adapter'
import { createIcalSource } from './calendar/source-ical'
import { calendarFeeds } from './calendar/feeds'
import { AccountRequestSchema, ChooseRequestSchema, ConnectRequestSchema, SaveClientRequestSchema } from '../shared/calendar/google/request'
import { GoogleAccountsService } from './calendar/google/accounts-service'
import { createGoogleCalendarApi } from './calendar/google/api'
import { createGoogleAuth } from './calendar/google/auth'
import { createGoogleSource } from './calendar/google/source'
import { SpotifySaveClientRequestSchema } from '../shared/spotify/request'
import { MEDIA_TIMEOUT_MS, createMediaSessionPort, realPowerShellRun } from './media/powershell'
import { toMediaStatus } from './media/session'
import { abortableSleep, createSpotifyApi } from './spotify/api'
import { createSpotifyAuth } from './spotify/auth'
import { hostSpotifyPort } from './spotify/host-port'
import { createSpotifyPort } from './spotify/port'
import { createSpotifyService } from './spotify/service'
import { createOllamaDeps } from './ollama/real'
import { handleOllamaRequest } from './ollama/requests'
import { OllamaServer } from './ollama/server'
import { createWritePort } from './calendar/google/write-port'
import { shouldNotifyReconnect } from '../shared/calendar/google/status'
import { calendarExport } from '../shared/calendar/export'
import { repairDanglingToolUses, runAgent } from './agent'
import { previewPrompt } from './prompt-preview'
import { createSkillsReader } from './skills-reader'
import { ApprovalBroker, authorize } from './approval'
import { readRemoteActivity } from './channels/remote/activity'
import { deviceExportList } from './channels/remote/devices-admin'
import { RemoteChannel } from './channels/remote/channel'
import { quietForPhoneRuns } from './channels/remote/quiet'
import type { WebSocketCtor } from './channels/remote/relay-connection'
import { RelayController, runRelayTest } from './channels/remote/relay-controller'
import { eraseRelay, transportExport } from './channels/remote/relay-privacy'
import { RelayStore } from './channels/remote/relay-store'
import { RelayTransport } from './channels/remote/relay-transport'
import { DeviceStore, expiredDevices, RemoteStateStore, type DeviceRecord } from './channels/remote/store'
import { execTailscale, pickFreePort, TailscaleController } from './channels/remote/tailscale'
import { TailscaleTransport } from './channels/remote/tailscale-transport'
import { chooseTransport, planTransportChange } from './channels/remote/transport-choice'
import { TailscaleMonitor } from './channels/remote/monitor'
import { type RemoteTransport, TransportStartError } from './channels/remote/transport'
import { listImageModels } from './images'
import { houseThreadTitle, routineThreadTitle } from './generated'
import { houseRulePrompt } from './prompts/house'
import { approvalNotice, reminderNotice, routineNotice, ruleFailedNotice, searchKeyNotice } from './notices'
import { testSearchKey } from './tools/search/probe'
import { SearchSpendStore } from './tools/search/spend'
import { SearchState } from './tools/search/state'
import type { SearchHost } from './tools/search/types'
import type { CatalogEntry } from '../shared/mcp-catalog'
import { erasePersonalFiles, exportPersonalData } from './privacy'
import { PresenceService } from './presence'
import { presenceThreshold } from '../shared/presence'
import { DreamService } from './dream/service'
import { ECONOMY_MODELS, pickDreamModel } from '../shared/dream/model'
import { todaysAgenda } from '../shared/initiative/greeting'
import { FollowupService } from './followup/service'
import { FollowupStore } from './followup/store'
import { productionReaders } from './followup/readers'
import { followupResult } from './followup/tell'
import { renderContactsSnapshot } from '../shared/contacts/source'
import { dayKey } from '../shared/initiative/candidate'
import { type ContactsPort, ContactsService, } from './contacts/service'
import { companyIdOf, makeContactTurn, makeOwnerRequestRun } from './contacts/turn'
import { type SummariserDeps, summariseExternal } from './contacts/summariser'
import { addContact as addContactRule, emptySpaceSettings, type SpaceSettings } from '../shared/contacts/settings'
import { channelOf, type SpaceKey } from '../shared/contacts/space'
import { secureRandom, } from '../shared/contacts/spotlight'
import { ContactsSource } from './contacts/source'
import { ContactsStore } from './contacts/store'
import { desktopChannel, phoneChannel, telegramChannel, whatsappChannel } from './initiative/channels'
import { heartbeatPass } from './initiative/heartbeat'
import { gatherSnapshot } from './initiative/snapshot'
import { scheduledItems } from '../shared/initiative/scheduled'
import { UnattendedApprovals } from './initiative/approvals'
import { costOf } from '../shared/company'
import { dreamableThreads, unreadSlice } from '../shared/dream/input'
import { estimateCallUsd } from '../shared/dream/model'
import { canRead } from '../shared/recommendation/settings'
import { lastPersonText } from '../shared/recommendation/task'
import { MAIL_BODY_CHARS, MAX_MAIL, type RecommendationInput } from '../shared/recommendation/snapshot'
import type { Snapshot } from '../shared/initiative/heartbeat'
import { usable } from '../shared/mail/view'
import { RECOMMENDATION_OUTPUT_TOKENS, recommendationPass } from './recommendation/pass'
import { RecommendationService } from './recommendation/service'
import { RecommendationStore } from './recommendation/store'
import { InitiativeService } from './initiative/service'
import type { DesktopActivity } from '../shared/initiative/away'
import { InitiativeSources, MailSource } from './initiative/sources'
import { InitiativeStore } from './initiative/store'
import { hasKey } from '../shared/attach/readers'
import { TelegramChannel } from './channels/telegram'
import { InputBroker } from './input/broker'
import { WhatsAppChannel } from './channels/whatsapp'
import { SimulationRunner } from './company/simulation'
import { parseProposals } from '../shared/simulation'
import { CompanyEngine } from './company/engine'
import { CompanyStore } from './company/store'
import { HomeService } from './home'
import { look } from './vision'
import { mailBody, mailHeadersSince, mailRecent, mailRepliesSince, realMailGateway, testAccount } from './tools/email'
import { companyMail, personalView } from '../shared/mail/view'
import { applyProfile, type ProfileResult } from './onboarding'
import { folderHasFiles, initVault } from './vault-fs'
import { VoiceAssistant } from './voice/assistant'
import { conversationEnded } from './voice/speech'
import { DREAM_DIRS, KnowledgeBase } from './knowledge/base'
import { WorkerEmbedder } from './knowledge/embedder'
import { RoutineJudge } from './routines/judge'
import { McpManager } from './mcp'
import { hostOAuthPort, mcpConnectPort, mcpToolPort } from './mcp-oauth'
import { getProvider, useLocalServer } from './providers'
import { RoutineRunner } from './routines'
import { isUntitled, ThreadStore, summarize, untitledTitle } from './store'
import { imageDataUrl } from './tools/media'
import { AttachmentService, attachmentLog, composeUserMessage, countsAsOpened, scheduleSweep } from './attachments/service'
import { PhoneFiles } from './attachments/phone'
import { AttachmentStore } from './attachments/store'
import { inboxFileName, protectFolder, resolveInWorkspace } from './tools/paths'
import { shownError, type CompanyAuthoringHost, type Host } from './tools/types'
import type { StateChange } from './home/hub'

let settings: Settings
let store: ThreadStore
let routines: RoutineRunner
/** Built at `init`; a presence message before it is dropped (spec 034 AC-1.4). */
let presence: PresenceService | undefined
/** The nightly dream and the morning greeting (spec 033), built at `init`. */
let dream: DreamService | undefined
/** Alma's initiatives (spec 035): the engine and the event sources that feed it, built at `init`. */
let initiatives: InitiativeService | undefined
let initiativeSources: InitiativeSources | undefined
let initiativeStore: InitiativeStore | undefined
/** The last idle and lock reading from main (spec 035 T58): memory only, never stored. */
let desktopActivity: DesktopActivity | undefined
/** Approvals of runs nobody started in that conversation: sent to Telegram and denied after 24 hours (spec 035 group 5). */
let unattendedApprovals: UnattendedApprovals | undefined
/** The recommended tasks (spec 057): the service and its store, built at boot. */
let recommendations: RecommendationService | undefined
let recommendationStore: RecommendationStore | undefined
/** Aborts a recommendation pass under way (the master switch turned off). */
let stopRecommendationPass: (() => void) | undefined
/** The heartbeat's own snapshot, reused by the recommendation pass (AC-2.4). */
let heartbeatSnapshot: (() => Promise<Snapshot>) | undefined
/** What Alma follows up on (spec 035 group 8): its own store and tick, reading only. */
let followups: FollowupService | undefined
/** The cheap judge of the create-routine duplicate check (spec 058): the heartbeat's economy model and day pool. */
const routineJudge = new RoutineJudge({
  pickRow: () => pickDreamModel((provider) => hasKey(settings, provider, process.env), ECONOMY_MODELS),
  provider: (row) => getProvider(row.provider, settings),
  settings: () => settings,
  spentToday: () => followups?.spentToday() ?? 0,
  recordSpend: (usd) => followups?.recordSpend(usd),
  random: secureRandom,
  now: () => Date.now(),
  audit
})
/** Conversations with a run the person started themselves: what "busy" means for the desktop (spec 035 Q10). */
const personRuns = new Set<string>()
let dataDir = ''
/** The local model server (spec 061): built at init from files only, so nothing is downloaded or started at launch (AC-5.3). */
let ollama: OllamaServer
let catalog: CatalogEntry[] = []
let embedder: WorkerEmbedder | null = null
let knowledge: KnowledgeBase | null = null
const clients = new Set<MessagePortMain>()
const runs = new Map<string, AbortController>()

/** In-process listeners (channels like Telegram) that see the same live events as the windows. */
const taps = new Set<(event: LiveEvent) => void>()

function broadcast(event: LiveEvent): void {
  const message: CoordinatorMessage = { kind: 'event', event }
  for (const port of clients) port.postMessage(message)
  for (const tap of taps) tap(event)
}

function onEvent(listener: (event: LiveEvent) => void): () => void {
  taps.add(listener)
  return () => taps.delete(listener)
}

function toParent(message: CoordinatorToParent): void {
  process.parentPort.postMessage(message)
}

// Requests the main process fulfils (it owns windows and the Instagram browser session).
let hostRequestId = 0
const hostWaiters = new Map<number, (result: { ok: boolean; message: string }) => void>()
const host: Host = {
  request(request: HostRequest) {
    const reqId = ++hostRequestId
    return new Promise((resolve) => {
      hostWaiters.set(reqId, resolve)
      toParent({ type: 'host.request', reqId, request })
    })
  }
}

function notifyApproval(approval: PendingApproval): void {
  const thread = store.get(approval.threadId)
  const caption = approval.preview?.caption?.split('\n')[0]
  toParent({ type: 'notify', ...approvalNotice(settings.language, { toolName: approval.toolName, caption }, thread.title), threadId: thread.id })
}

// Requests for input (spec 054): the value of a secret goes to the consumer's sink in main, never through a model call.
const inputs = new InputBroker({
  now: Date.now,
  after: (ms, fn) => {
    const timer = setTimeout(fn, ms)
    return () => clearTimeout(timer)
  },
  emit: toParent,
  hostSupply: async (requestId, value) => ((await host.request({ action: 'input.supply', requestId, value })).ok ? 'ok' : 'rejected'),
  audit,
  telegram: {
    send: (spec) => telegram.prompts.send(spec),
    edit: (ref, status) => telegram.prompts.edit(ref, status),
    deleteReply: (ref) => telegram.prompts.deleteReply(ref),
    askKeep: (ref, requestId) => telegram.prompts.askKeep(ref, requestId)
  },
  whatsapp: { send: (spec) => whatsapp.sendInputPrompt(spec) }
})

const approvals = new ApprovalBroker((event) => {
  broadcast(event)
  if (event.type === 'approval.request') {
    notifyApproval(event.approval)
    doApprovalWaiting(event.approval.approvalId, event.approval.threadId, true)
  }
  if (event.type === 'approval.resolved') doApprovalWaiting(event.approvalId, undefined, false)
})
const approvalThreads = new Map<string, string>()
/** A Do run's approval waits or is settled: its card says so and its browser stays alive meanwhile (057 AC-6.4, AC-6.20). */
function doApprovalWaiting(approvalId: string, threadId: string | undefined, waiting: boolean): void {
  const thread = waiting ? threadId : approvalThreads.get(approvalId)
  if (!thread || !recommendations?.isDoThread(thread)) return
  if (waiting) approvalThreads.set(approvalId, thread)
  else approvalThreads.delete(approvalId)
  if (waiting) recommendations.approvalPending(thread)
  else recommendations.approvalResolved(thread)
  void host.request({ action: 'browser.approval', threadId: thread, pending: waiting }).catch(() => {})
}
// What Telegram, WhatsApp and the voice assistant see: nothing of a run a phone started in their conversation (spec 028 BR-34).
const quiet = quietForPhoneRuns((threadId) => remote?.startedByPhone(threadId) ?? false, () => approvals.pending())
const calendarCredentials = hostCalendarCredentials((request) => host.request(request))
const googleAuth = createGoogleAuth({ host: hostOAuthPort((request) => host.request(request)), credentials: calendarCredentials, fetch: (url, init) => fetch(url, init), clientId: () => settings.calendars.google.clientId, now: () => Date.now(), newId: () => crypto.randomUUID() })
const googleApi = createGoogleCalendarApi({ fetch: (url, init) => fetch(url, init) })
// The person's own Spotify login (spec 046): the same loopback and sealed store as the Google account, with no client secret.
let spotifyConnected = false
const spotifyAuth = createSpotifyAuth({ host: hostOAuthPort((request) => host.request(request)), credentials: calendarCredentials, fetch: (url, init) => fetch(url, init), clientId: () => settings.spotify.clientId, now: () => Date.now(), newId: () => crypto.randomUUID() })
const spotifyApi = createSpotifyApi({ auth: spotifyAuth, fetch: (url, init) => fetch(url, init), sleep: abortableSleep })
const spotifyPort = createSpotifyPort({ api: spotifyApi, connected: () => spotifyConnected, launch: { host: hostSpotifyPort((request) => host.request(request)), sleep: abortableSleep, computerName: () => hostname() } })
const spotifyService = createSpotifyService({
  auth: spotifyAuth,
  clientId: () => settings.spotify.clientId,
  saveClientId: (clientId) => patchSettings({ spotify: { clientId } }),
  persistent: () => calendarCredentials.persistent(),
  audit,
  setConnected: (on) => void (spotifyConnected = on)
})
// The Windows media session (spec 046 Step 1): no account, one fixed PowerShell script behind a port.
const mediaPort = createMediaSessionPort({ run: realPowerShellRun, platform: process.platform })
const reconnectNoticed = new Set<string>()
// One desktop notice per account until it is reconnected or removed (spec 053 AC-3.2, Q16).
function notifyReconnect(account: { id: string; address: string }): void {
  if (!shouldNotifyReconnect(reconnectNoticed, account.id)) return
  reconnectNoticed.add(account.id)
  broadcast({ type: 'calendar.needsReconnect', address: account.address })
}
const calendars = new CalendarService({
  registry: () => settings.calendars.list,
  saveRegistry: (list) => patchSettings({ calendars: { ...settings.calendars, list } }),
  credentials: calendarCredentials,
  sources: {
    ical: createIcalSource({ fetch: (url, init) => fetch(url, init), parser: createIcsParser(), zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone, now: () => new Date() }),
    google: createGoogleSource({
      auth: googleAuth,
      api: googleApi,
      accounts: () => settings.calendars.google.accounts,
      now: () => Date.now(),
      onNeedsReconnect: notifyReconnect
    })
  },
  googleAccounts: () => settings.calendars.google.accounts,
  now: () => new Date(),
  zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  newId: () => crypto.randomUUID(),
  audit
})
const googleAccounts = new GoogleAccountsService({
  auth: googleAuth,
  api: googleApi,
  registry: () => settings.calendars.list,
  saveRegistry: (list) => patchSettings({ calendars: { ...settings.calendars, list } }),
  accounts: () => settings.calendars.google.accounts,
  saveAccounts: (accounts) => patchSettings({ calendars: { ...settings.calendars, google: { ...settings.calendars.google, accounts } } }),
  saveClientId: (clientId) => patchSettings({ calendars: { ...settings.calendars, google: { ...settings.calendars.google, clientId } } }),
  newId: () => crypto.randomUUID(),
  audit,
  settled: (account, ids) => {
    reconnectNoticed.delete(account)
    calendars.settle(ids)
  },
  dropCache: (ids) => calendars.settle(ids)
})
const calendarWrite = createWritePort({
  auth: googleAuth,
  api: googleApi,
  entries: () => settings.calendars.list,
  accounts: () => settings.calendars.google.accounts,
  zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  changed: (entry) => calendars.invalidate(entry.id),
  onNeedsReconnect: notifyReconnect
})
const calendarFeedsOf = calendarFeeds({ service: calendars, source: () => settings.calendars.source, language: () => settings.language, now: () => new Date() })

const mcp = new McpManager((servers) => broadcast({ type: 'mcp.status', servers }), () => settings.language, { host: hostOAuthPort((request) => host.request(request)), audit })

let vaultSync = Promise.resolve()

/** Opens the active vault (closing the previous one) whenever settings change. Serialized: settings can arrive back to back. */
function syncVault(): Promise<void> {
  vaultSync = vaultSync.then(openActiveVault, openActiveVault).then(syncProfile)
  return vaultSync
}

let profileSync: Promise<ProfileResult> = Promise.resolve({ written: { name: '', purpose: '' }, failed: [] })

/** The onboarding's name and purpose go into the active vault's memory, in turn; a vault opened later receives them too (spec 042 AC-2.8). */
function writeProfile(): Promise<ProfileResult> {
  const run = (): Promise<ProfileResult> =>
    applyProfile({
      onboarding: () => settings.onboarding,
      language: () => settings.language,
      knowledge: () => knowledge,
      patch: (written) => {
        settings = { ...settings, onboarding: { ...settings.onboarding, written } }
        toParent({ type: 'settings.patch', patch: { onboarding: { written } } as never })
      },
      audit
    })
  profileSync = profileSync.then(run, run)
  return profileSync
}

async function syncProfile(): Promise<void> {
  await writeProfile().catch((error: Error) => console.error('[coordinator] onboarding profile:', error.message))
}

async function openActiveVault(): Promise<void> {
  const target = settings.activeVault
  if (knowledge?.root === target) return
  const previous = knowledge
  knowledge = null
  await previous?.close()
  if (target && existsSync(target)) {
    embedder ??= new WorkerEmbedder(join(dataDir, 'models'), () => knowledge?.emitStatus(), () => settings.language)
    try {
      knowledge = new KnowledgeBase({
        root: target,
        dataDir,
        embedder,
        trash: async (path) => {
          const result = await host.request({ action: 'trash', path })
          if (!result.ok) throw new Error(result.message)
        },
        onStatus: (status) => broadcast({ type: 'knowledge.status', status }),
        onChanged: () => broadcast({ type: 'vault.changed' }),
        language: () => settings.language
      })
      knowledge.start()
      knowledge.warmUp()
    } catch (error) {
      console.error('[coordinator] could not open the vault:', error)
    }
  }
  broadcast({ type: 'knowledge.status', status: knowledge?.status() ?? null })
  broadcast({ type: 'vault.changed' })
}

const companyVaults = new Map<string, KnowledgeBase>()

/** The knowledge base of a company's vault, opened on first use (the active vault is reused if it's the same folder). */
function vaultFor(root: string): KnowledgeBase | null {
  if (!root) return null
  if (knowledge?.root.toLowerCase() === root.toLowerCase()) return knowledge
  let base = companyVaults.get(root.toLowerCase())
  if (!base) {
    try {
      mkdirSync(root, { recursive: true })
      embedder ??= new WorkerEmbedder(join(dataDir, 'models'), () => knowledge?.emitStatus(), () => settings.language)
      base = new KnowledgeBase({
        root,
        dataDir,
        embedder,
        trash: async (path) => {
          const result = await host.request({ action: 'trash', path })
          if (!result.ok) throw new Error(result.message)
        },
        onStatus: () => {},
        onChanged: () => broadcast({ type: 'vault.changed' }),
        language: () => settings.language
      })
      base.start()
      companyVaults.set(root.toLowerCase(), base)
    } catch (error) {
      console.error('[coordinator] could not open the company vault:', error)
      return null
    }
  }
  return base
}

/** Settings as a company agent sees them: its own mailbox as the only mail account, or only the default account when it has none (spec 049 Q5). */
function companySettings(company: Company): Settings {
  return { ...settings, ...companyMail(company, settings, settings.companySecrets[company.id] ?? '') }
}

function activeVault(): KnowledgeBase {
  if (!knowledge) throw new Error(translate(settings.language, 'error.noVault'))
  return knowledge
}

/** Starts an agent run on a thread. Throws right away if one is already running; `done` settles when it ends. */
function startRun(threadId: string, text: string, options: { noAsk?: boolean; autoApprove?: string[]; unattended?: boolean; attachments?: string[]; asked?: boolean; skill?: string; doRun?: { cardId: string } } = {}): { done: Promise<void> } {
  if (runs.has(threadId)) throw new Error(translate(settings.language, 'error.runBusy'))
  const thread = store.get(threadId)
  const agent = settings.agents.find((a) => a.id === thread.agentId) ?? settings.agents[0]
  if (!agent) throw new Error(translate(settings.language, 'error.noAgents'))
  // The model chosen in the chat header answers instead of the agent's own.
  const profile = effectiveProfile(agent, thread)
  // A company agent works with its company's vault, accounts and budget.
  const company = profile.companyId ? settings.companies.find((c) => c.id === profile.companyId) : undefined
  if (company) {
    const why = companies.overBudget(company, profile.id)
    if (why) throw new Error(translate(settings.language, 'error.cannotWork', { why }))
  }

  // After the guards above and before anything is changed: a refused attachment leaves the thread and the stored files as they were (spec 030 AC-1.3).
  const { message: userMessage, title } = composeUserMessage({ text, ids: options.attachments, threadId, reader: attachments, language: settings.language, untitled: untitledTitle(settings.language), now: Date.now() })
  repairDanglingToolUses(thread.messages)
  thread.messages.push(userMessage)
  if (isUntitled(thread.title)) thread.title = title
  // A routine, a house rule or a company run is not the person opening the conversation (AC-6.7).
  if (countsAsOpened(options)) store.markOpened(thread.id, userMessage.ts)
  store.save(thread.id)
  broadcast({ type: 'message', scope: { threadId }, message: userMessage })
  broadcast({ type: 'thread.updated', summary: summarize(thread) })

  const controller = new AbortController()
  // ponytail: the next call is estimated as the last one's cost; a price-table estimate from the history if a run's calls grow fast.
  let lastCallUsd = 0
  runs.set(threadId, controller)
  const ownRun = !options.unattended && !options.doRun && !company && !thread.companyId
  if (ownRun) personRuns.add(threadId)
  broadcast({ type: 'run.started', threadId })

  const done = runAgent(profile, thread.messages, {
    getSettings: () => (company ? companySettings(company) : settings),
    language: settings.language,
    thread,
    scope: { threadId },
    signal: controller.signal,
    depth: 0,
    approvals,
    mcp: mcpToolPort(mcp),
    mcpConnect: mcpConnectPort(mcp),
    inputs,
    inputChannel: thread.channel,
    host,
    knowledge: company ? vaultFor(company.vault) : knowledge,
    skills: skillsReader(),
    catalog,
    forcedSkill: options.skill,
    emit: broadcast,
    persist: () => store.save(thread.id),
    rememberAlwaysAllow,
    rememberSiteAllow,
    saveRoutines,
    sendTelegram: (text) => telegram.notify(text),
    whatsapp: company ? (company.whatsapp ? companyWhatsApp(company) : null) : settings.whatsapp.enabled ? whatsapp : null,
    company: company ? { company, memberId: profile.id, engine: companies, noAsk: options.noAsk } : null,
    authoring: company ? null : companyAuthoring(),
    home: company ? null : home,
    autoApprove: options.autoApprove,
    unattended: options.unattended,
    // Spec 036 plan §8: every startRun call site is a person's turn (attended) or a routine or house rule the person set up (asked); a company run has a seat and gets no browser.
    runKind: runKindOf({ unattended: options.unattended, asked: options.asked, channel: thread.channel, doRun: options.doRun !== undefined }),
    // A Do run (spec 057): the cap is asked before each model call, and nobody-watching hand-overs end the step.
    beforeCall: options.doRun ? () => recommendations?.beforeCall(threadId, lastCallUsd) ?? true : undefined,
    doNeedsPerson: options.doRun ? () => recommendations?.needsPerson(threadId) ?? false : undefined,
    inboxDir: inboxDir(),
    attachments,
    search: searchHost,
    // Offered to attended runs only; `offersFollowups` decides (spec 035 plan §12 O-7).
    followups: followups ?? null,
    routineJudge,
    // Offered to the owner's own agent only; `calendarToolsAllowed` decides (spec 050 BR-12).
    calendars,
    // The write tools: `googleToolsAllowed` decides who is offered them (spec 053 AC-5.9).
    calendarsWrite: calendarWrite,
    // `musicToolsAllowed` and the login decide who is offered the Spotify tools (spec 046 AC-3.9).
    spotify: spotifyPort,
    media: mediaPort,
    sendTelegramPhoto: (jpeg, caption) => telegram.notifyPhoto(jpeg, caption),
    summarise: (texts) => summariseExternal(summariserDeps(), texts, controller.signal),
    onUsage: company
      ? (usage, provider, model) => companies.recordUsage(company, profile.id, provider, model, usage)
      : options.doRun
        ? (usage, provider, model) => {
            lastCallUsd = costOf(provider, usage, model)
            recommendations?.recordUsage(threadId, lastCallUsd)
          }
        : undefined
  })
    .then(() => broadcast({ type: 'run.finished', threadId }))
    .catch((error: Error) => {
      const cancelled = controller.signal.aborted
      if (!cancelled) console.error('[coordinator] run failed:', error)
      broadcast({ type: 'run.finished', threadId, error: cancelled ? undefined : error.message })
      if (!cancelled) throw error
    })
    .finally(() => {
      runs.delete(threadId)
      personRuns.delete(threadId)
      store.save(thread.id)
      broadcast({ type: 'thread.updated', summary: summarize(thread) })
    })
  // Callers that don't await `done` must not trigger unhandled rejections.
  done.catch(() => {})
  // The person's own message, not a routine, a house rule or a company's conversation: a wake signal for the greeting (spec 033 BR-12).
  if (ownRun) {
    dream?.personMessage(threadId, done)
    // The person's own prompt counts for the allowance when it is sent (spec 035 BR-19, AC-9.4); a routine, house rule or company run never reaches here.
    initiatives?.personPrompt(thread.channel === 'telegram' ? 'telegram' : 'desktop')
  }
  return { done }
}

/** An assistant line appended to a conversation and shown at once. */
function appendMessage(thread: Thread, message: ChatMessage): void {
  thread.messages.push(message)
  store.save(thread.id)
  broadcast({ type: 'message', scope: { threadId: thread.id }, message })
  broadcast({ type: 'thread.updated', summary: summarize(thread) })
}

/** Company tasks that wait on the person, one line each. */
function waitingCompanyTasks(): string[] {
  return settings.companies.flatMap((company) => {
    try {
      return companies.snapshot(company.id).tasks.filter((task) => task.assignee === 'user' && task.status !== 'done').map((task) => `${company.name}: ${task.title}`)
    } catch {
      return []
    }
  })
}

/** The initiative engine (spec 035): channel strategies and collaborators injected, the decisions in shared/initiative. */
function createInitiatives(): InitiativeService {
  const log = (line: string): void => console.warn(line)
  const state = new InitiativeStore(join(dataDir, 'initiative-state.json'), log)
  initiativeStore = state
  // The mail source (spec 035 AC-2.7): a header list every 3 hours when its own switch is on; the heartbeat reads what it holds.
  const mail = new MailSource({
    settings: () => settings,
    now: () => new Date(),
    focus: () => 'unknown',
    view: () => personalView(settings),
    online: async () => (await host.request({ action: 'net.online' })).ok,
    list: (account, since) => mailHeadersSince(account, since, realMailGateway),
    store: state,
    log
  })
  return new InitiativeService({
    mail,
    store: state,
    settings: () => settings,
    now: () => new Date(),
    // Windows Focus cannot be read (plan §12 O-2, owner confirmed the default): the clock alone decides.
    focus: () => 'unknown',
    activity: () => desktopActivity,
    log,
    audit,
    runActive: () => personRuns.size > 0,
    choice: () => {
      const row = pickDreamModel((provider) => hasKey(settings, provider, process.env), ECONOMY_MODELS)
      return row ? { provider: row.provider, model: row.model } : null
    },
    broadcast: (status) => broadcast({ type: 'initiative.status', status }),
    // The heartbeat: a pass over the snapshot with no tools; its spend joins the follow-up judgments' (spec 035 Q21).
    heartbeat: {
      spentToday: () => followups?.spentToday() ?? 0,
      run: (signal) =>
        heartbeatPass(
          {
            settings: () => settings,
            now: () => new Date(),
            judge: () => {
              const row = pickDreamModel((provider) => hasKey(settings, provider, process.env), ECONOMY_MODELS)
              return row ? { provider: getProvider(row.provider, settings), row } : null
            },
            online: async () => (await host.request({ action: 'net.online' })).ok,
            snapshot: (heartbeatSnapshot = () =>
              gatherSnapshot({
                now: () => new Date(),
                reminders: () => todaysAgenda(settings.routines, routines.snapshot(), new Date()).reminders,
                routines: () => todaysAgenda(settings.routines, routines.snapshot(), new Date()).routines,
                approvals: () => approvals.pending().map((approval) => approval.toolName),
                companyTasks: waitingCompanyTasks,
                threads: () => store.list().map(({ title, updatedAt }) => ({ title, updatedAt })),
                memories: async () => (await knowledge?.memories()) ?? [],
                mailHeaders: () => mail.headers(),
                calendarEvents: settings.calendars.source ? calendarFeedsOf.snapshotEvents : undefined,
                scheduled: () => scheduledItems(settings.routines, routines.snapshot(), new Date()),
                contacts: () => {
                  const config = settings.initiatives
                  if (!config.sources.contacts) return []
                  const today = dayKey(new Date())
                  const told = (initiativeStore?.state.sent ?? []).filter((e) => e.source === 'contacts' && e.day === today).map((e) => e.category)
                  return renderContactsSnapshot(contacts().snapshot(told))
                }
              })),
            spentToday: () => followups?.spentToday() ?? 0,
            recordSpend: (usd) => followups?.recordSpend(usd),
            audit,
            onFinished: (outcome) => void recommendations?.onHeartbeat(outcome)
          },
          signal
        )
    },
    // The greeting without a dream goes through the dream's own delivery (spec 035 AC-6.1).
    dream: { canFallback: () => dream?.canFallback() ?? false, fallbackWake: (text, telegramAfter) => dream?.fallbackWake(text, telegramAfter) ?? Promise.resolve(false) },
    calendarLine: calendarFeedsOf.greetingLine,
    greetingItems: () => {
      const agenda = todaysAgenda(settings.routines, routines.snapshot(), new Date())
      return { reminders: agenda.reminders, routines: agenda.routines, approvals: approvals.pending().length, companyTasks: waitingCompanyTasks() }
    },
    answered: (threadId, id, answer) => {
      try {
        const message = threadId ? store.get(threadId).messages.find((m) => m.initiative?.id === id) : undefined
        if (!threadId || !message?.initiative) return
        message.initiative.answered = answer
        store.save(threadId)
      } catch {
        // The conversation was deleted: nothing to mark.
      }
    },
    channels: [
      desktopChannel({
        store: state,
        language: () => settings.language,
        now: () => new Date(),
        greetingThread: () => dream?.todayThread(),
        createThread: (title) => {
          const thread = store.create(settings.defaultAgentId, settings.defaultWorkspace)
          thread.title = title
          store.save(thread.id)
          broadcast({ type: 'thread.updated', summary: summarize(thread) })
          return thread.id
        },
        append: (threadId, message) => {
          if (!store.list().some((t) => t.id === threadId)) return false
          appendMessage(store.get(threadId), message)
          return true
        },
        notify: (title, body, threadId) => toParent({ type: 'notify', title, body, threadId })
      }),
      telegramChannel({
        available: () => settings.telegram.enabled && settings.telegram.chatId !== null && telegram.currentStatus().state === 'online',
        notify: (initiative) => telegram.notifyInitiative(initiative),
        appendLine: (text) => appendMessage(channelConversation('telegram'), { role: 'assistant', content: [{ type: 'text', text }], ts: Date.now(), automatic: true })
      }),
      // The owner's own self chat on a WhatsApp number, only while it is online (spec 043 AC-9.8).
      whatsappChannel({
        available: () => (settings.whatsapp.enabled && whatsapp.currentStatus().state === 'online') || [...companyChannels.values()].some((channel) => channel.currentStatus().state === 'online'),
        send: async (space, text) => {
          const channel = space.startsWith('whatsapp:company:') ? companyChannels.get(space.slice('whatsapp:company:'.length)) : whatsapp
          if (!channel || !(await channel.notifyOwner(text))) throw new Error()
        },
        appendLine: (space, text) => {
          const companyId = space.startsWith('whatsapp:company:') ? space.slice('whatsapp:company:'.length) : null
          // A company's conversation belongs to its own head agent; only the personal one gets the line here.
          if (!companyId) appendMessage(channelConversation('whatsapp'), { role: 'assistant', content: [{ type: 'text', text }], ts: Date.now(), automatic: true })
        }
      }),
      // A content-free push, only with remote access and the History scope on (spec 035 Q13).
      phoneChannel({ available: () => settings.remote.enabled && settings.remote.scopes.history, notify: async () => remote?.notifyInitiative() })
    ]
  })
}

/** The follow-ups (spec 035 group 8): readers, the judging model and the way to tell the person are injected; every decision is in shared/followup. */
function createFollowups(): FollowupService {
  const log = (line: string): void => console.warn(line)
  return new FollowupService({
    store: new FollowupStore(join(dataDir, 'followups.json'), log),
    settings: () => settings,
    now: () => new Date(),
    readers: productionReaders({ settings: () => settings, search: searchHost, mail: { mailRepliesSince: (account, to, since) => mailRepliesSince(account, to, since, realMailGateway), mailBody: (account, uid) => mailBody(account, uid, realMailGateway) } }),
    mail: () => personalView(settings),
    // The heartbeat's model, the dream's economy row (plan §9 item 3); no key, no judgment.
    judge: () => {
      const row = pickDreamModel((provider) => hasKey(settings, provider, process.env), ECONOMY_MODELS)
      return row ? { provider: getProvider(row.provider, settings), row } : null
    },
    // The result goes through the engine's one policy (spec 035 AC-8.15).
    tell: async (record, outcome) => void (await initiatives?.offer(followupResult(record, outcome, settings.language, new Date(), crypto.randomUUID()))),
    audit,
    log,
    id: () => crypto.randomUUID(),
    broadcast: (items) => broadcast({ type: 'followup.list', items }),
    // `asked` and `urgent` are the model's claims: they are believed only when the person's last message in that conversation plainly asks (AC-10.5).
    lastUserText: (threadId) => {
      try {
        const texts = store
          .get(threadId)
          .messages.filter((m) => m.role === 'user' && m.content.some((block) => block.type === 'text'))
          .map((m) => m.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n'))
        // The Do run's first message is a model's card text, never the person's request (spec 057 AC-6.13).
        return lastPersonText(texts, recommendations?.isDoThread(threadId) ?? false)
      } catch {
        return undefined
      }
    },
    // What Alma starts on its own shares the day's pool with notable messages (AC-9.4).
    allowance: { read: () => initiatives?.allowance() ?? { used: 0, limit: 0 }, use: () => initiatives?.useAllowance() }
  })
}

/** The recommended tasks (spec 057): collaborators injected; every decision is in shared/recommendation. */
function createRecommendations(): RecommendationService {
  const log = (line: string): void => console.warn(line)
  const store_ = new RecommendationStore(join(dataDir, 'recommendations.json'), log)
  recommendationStore = store_
  const economyRow = () => pickDreamModel((provider) => hasKey(settings, provider, process.env), ECONOMY_MODELS)
  const judge = () => {
    const row = economyRow()
    return row ? { provider: getProvider(row.provider, settings), row } : null
  }
  // Aborted when the master switch is turned off, so a pass under way stops spending (spec 057 AC-1.6).
  let passAbort = new AbortController()
  stopRecommendationPass = () => {
    passAbort.abort()
    passAbort = new AbortController()
  }
  const online = async (): Promise<boolean> => (await host.request({ action: 'net.online' })).ok
  const note = (text: string): ChatMessage => ({ role: 'assistant', content: [{ type: 'text', text }], ts: Date.now() })
  return new RecommendationService({
    store: store_,
    recommendations: () => settings.recommendations,
    settings: () => settings,
    now: () => new Date(),
    id: () => crypto.randomUUID(),
    // ponytail: a fixed 20,000-character prompt estimate; the real size once the sources are read.
    economy: () => {
      const row = economyRow()
      return row ? { estimateUsd: estimateCallUsd(row, 20_000, RECOMMENDATION_OUTPUT_TOKENS) } : null
    },
    online,
    input: (origin, dream) => recommendationInput(origin, dream),
    pass: (input, night) =>
      recommendationPass(
        {
          settings: () => settings,
          now: () => new Date(),
          judge,
          online,
          spentToday: () => followups?.spentToday() ?? 0,
          recordSpend: (usd) => followups?.recordSpend(usd),
          readNote: async (path) => (await knowledge?.read(path).catch(() => null))?.content ?? null,
          audit
        },
        input,
        passAbort.signal,
        night
      ),
    scheduled: () => scheduledItems(settings.routines, routines.snapshot(), new Date()),
    spentToday: () => followups?.spentToday() ?? 0,
    // 035's per-category records and sent log (AC-5.3, AC-3.2).
    feedback: {
      get: () => initiativeStore?.state.categories ?? {},
      set: (next) => initiativeStore?.update((s) => ({ ...s, categories: next }))
    },
    sent: { add: (entry) => initiativeStore?.update((s) => ({ ...s, sent: [...s.sent, entry] })) },
    broadcast: (view) => broadcast({ type: 'recommendation.panel', view }),
    audit,
    log,
    mainHasKey: () => {
      const agent = settings.agents.find((a) => a.id === settings.defaultAgentId) ?? settings.agents[0]
      return agent ? hasKey(settings, agent.provider, process.env) : false
    },
    threadTitle: (title) => translate(settings.language, 'recommendation.thread.title', { title }),
    createThread: (title) => {
      const thread = store.create(settings.defaultAgentId, settings.defaultWorkspace)
      thread.title = title
      store.save(thread.id)
      broadcast({ type: 'thread.updated', summary: summarize(thread) })
      return thread.id
    },
    startRun: (threadId, text, options) => startRun(threadId, text, options),
    openConversation: (threadId) => toParent({ type: 'landing', threadId }),
    abort: (threadId) => runs.get(threadId)?.abort(),
    lastAssistantText: (threadId) => (store.list().some((t) => t.id === threadId) ? lastAnswer(threadId) : ''),
    appendLine: (threadId, text) => appendMessage(store.get(threadId), note(text)),
    needsPersonText: () => translate(settings.language, 'recommendation.needsPerson'),
    notifyDone: (title, threadId) => toParent({ type: 'notify', title, body: translate(settings.language, 'recommendation.state.ready'), threadId })
  })
}

/** What a recommendation pass reads, gathered only when the pass is due and only the sources that are on (spec 057 AC-1.1, AC-2.4). */
async function recommendationInput(origin: 'heartbeat' | 'dream', dream?: { startedAt: number; cursorsBefore: Record<string, number> }): Promise<RecommendationInput> {
  const config = settings.recommendations
  const now = Date.now()
  const snapshot = (await heartbeatSnapshot?.()) ?? { reminders: [], routines: [], approvals: [], companyTasks: [], recentThreads: [], memory: '' }
  const slices =
    origin === 'dream' && dream && canRead(config, 'conversations')
      ? dreamableThreads(store.list().map(({ id }) => store.get(id)), settings.agents).flatMap((thread) => unreadSlice(thread, dream.cursorsBefore[thread.id], dream.startedAt) ?? [])
      : []
  const notes = knowledge && canRead(config, 'notes') ? (await knowledge.tree()).filter((e) => e.kind === 'file' && /\.md$/i.test(e.path)).map((e) => ({ path: e.path, modifiedAt: e.mtime })) : []
  const mail = canRead(config, 'mail')
    ? (await Promise.all(usable(personalView(settings)).accounts.map((account) => mailRecent(account, MAX_MAIL, MAIL_BODY_CHARS, realMailGateway).then((found) => found.map((m) => ({ ...m, account: account.label }))).catch(() => []))))
        .flat()
        .sort((a, b) => b.date - a.date)
        .slice(0, 20)
    : []
  return { origin, settings: config, snapshot, slices, notes, mail, journalFolders: [DREAM_DIRS.es, DREAM_DIRS.en], now }
}

/** The nightly dream's service (spec 033): every collaborator injected, the decisions in shared/dream. */
function createDream(): DreamService {
  const say = (thread: Thread, text: string): void => {
    const message: ChatMessage = { role: 'assistant', content: [{ type: 'text', text }], ts: Date.now() }
    thread.messages.push(message)
    store.save(thread.id)
    broadcast({ type: 'message', scope: { threadId: thread.id }, message })
    broadcast({ type: 'thread.updated', summary: summarize(thread) })
  }
  return new DreamService({
    file: join(dataDir, 'dream-state.json'),
    now: () => new Date(),
    settings: () => settings,
    knowledge: () => knowledge,
    hasKey: (provider) => hasKey(settings, provider, process.env),
    provider: (row) => getProvider(row.provider, settings),
    online: async () => (await host.request({ action: 'net.online' })).ok,
    threads: () => store.list().map(({ id }) => store.get(id)),
    audit,
    log: (line) => console.warn(line),
    broadcast: (status) => broadcast({ type: 'dream.status', status }),
    notify: (title, body, threadId) => toParent({ type: 'notify', title, body, threadId, always: true }),
    createThread: (agentId, title, text) => {
      const thread = store.create(agentId, settings.defaultWorkspace)
      thread.title = title
      say(thread, text)
      return thread.id
    },
    greetingText: (threadId) => (store.list().some((t) => t.id === threadId) ? lastAnswer(threadId) : undefined),
    telegram: { notify: (text) => telegram.notify(text), append: (text) => say(channelConversation('telegram'), text) },
    push: { notifyGreeting: async () => remote?.notifyGreeting() },
    landing: (threadId) => toParent({ type: 'landing', threadId }),
    devices: async () => (await loadRemoteDevices()).map((device) => device.id),
    // Spec 035: the engine is the greeting's second author when the dream wrote none, and adds what it folded.
    onNoGreeting: (telegramAfter) => initiatives?.onNoGreeting(telegramAfter),
    greetingExtras: () => initiatives?.greetingExtras() ?? null,
    // What the dream found worth interrupting for goes to the engine, after its commit point (spec 035 AC-9.2).
    notable: (items) => initiativeSources?.dreamNotable(items),
    appendLine: (threadId, text) => say(store.get(threadId), text),
    // Spec 057 AC-2.2: a recommendation pass may follow a dream that applied.
    onFinished: (info) => void recommendations?.onDream(info)
  })
}

/** Applied locally right away (the next tool call sees it), then persisted by main, which pushes settings back. */
function saveRoutines(routines: Routine[]): void {
  patchSettings({ routines })
}

// Sent by main in `init`: only it knows the Documents folder (spec 029).
let defaultVaultPath = ''

/** What `create_company` / `edit_company` use, fresh for each run (`calls` counts that run's creations). */
function companyAuthoring(): CompanyAuthoringHost {
  return { defaultVaultPath, folderHasFiles, initVault: (path) => initVault(path, settings.language), save: (update) => patchSettings(update(settings)), calls: { create: 0 } }
}

function patchSettings(patch: Partial<Omit<Settings, 'providers'>>): void {
  settings = { ...settings, ...patch }
  toParent({ type: 'settings.patch', patch })
}

function rememberSiteAllow(entry: { host: string; kind: 'submit' | 'upload' }): void {
  settings = { ...settings, browser: withSiteAllow(settings.browser, entry) }
  toParent({ type: 'browser.siteAllow', host: entry.host, kind: entry.kind })
}

function rememberAlwaysAllow(toolName: string): void {
  if (!settings.alwaysAllowTools.includes(toolName)) {
    settings = { ...settings, alwaysAllowTools: [...settings.alwaysAllowTools, toolName] }
    toParent({ type: 'alwaysAllow', toolName })
  }
}

/** Where a reminder reaches the user: the desktop and, if connected, Telegram. */
function deliverReminder(routine: Routine): void {
  toParent({ type: 'notify', ...reminderNotice(settings.language, routine.prompt), always: true })
  void telegram.notify(`⏰ ${routine.prompt}`).catch((error: Error) => console.error('[telegram] reminder:', error.message))
}

function lastAnswer(threadId: string): string {
  const last = [...store.get(threadId).messages].reverse().find((m) => m.role === 'assistant')
  return last?.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n').trim() ?? ''
}

/** The conversation a chat channel talks to (`fresh` starts another), answered by the agent chosen for it. */
function channelConversation(channel: 'telegram' | 'whatsapp', fresh = false): Thread {
  const { threadId, agentId } = settings[channel]
  const existing = !fresh && threadId ? store.list().find((t) => t.id === threadId) : undefined
  const agent = settings.agents.some((a) => a.id === agentId) ? agentId : settings.defaultAgentId
  if (existing) {
    // The agent chosen in settings answers, even in a conversation started with another one.
    const thread = store.get(existing.id)
    if (thread.agentId !== agent) {
      thread.agentId = agent
      store.save(thread.id)
    }
    return thread
  }
  const thread = store.create(agent, settings.defaultWorkspace, channel)
  patchSettings({ [channel]: { ...settings[channel], threadId: thread.id } })
  broadcast({ type: 'thread.updated', summary: summarize(thread) })
  return thread
}

// Spec 043: one service for every number and the bot. The channels exist before the data folder is known, so it is made on first use.
let contactsService: ContactsService | undefined
let contactsSource: ContactsSource | undefined

function contacts(): ContactsService {
  if (!contactsService) {
    const log = (line: string): void => console.warn(line)
    contactsSource = new ContactsSource({
      settings: () => settings,
      now: () => Date.now(),
      id: () => crypto.randomUUID(),
      offer: (candidate) => initiatives?.offer(candidate) ?? Promise.resolve(),
      notify: (title, body) => toParent({ type: 'notify', title, body })
    })
    contactsService = new ContactsService({
      settings: () => settings,
      store: new ContactsStore(join(dataDir, 'contacts-state.json'), log),
      now: () => Date.now(),
      // The codes that bind a chat or invite a person come from here: never a predictable generator.
      random: secureRandom,
      id: () => crypto.randomUUID(),
      audit,
      log,
      broadcast,
      onInbox: (space, unread) => contactsSource?.inbox(space, unread),
      onFlood: (space, sender) => contactsSource?.flood(space, sender),
      space: (space) => settings.contacts.spaces[space] ?? emptySpaceSettings(),
      ownerName: () => settings.contacts.ownerName,
      companyIds: () => settings.companies.map((c) => c.id),
      deleteThread: (id) => {
        try {
          store.delete(id)
        } catch {
          // already gone
        }
      },
      contactTurn: (args) => contactTurn(args),
      addContact: (space, contact) => changeContactSpace(space, (current) => addContactRule(current, { name: contact.name, raw: contact.handle }, channelOf(space), () => contact.id)),
      blockHandle: (space, handle) => changeContactSpace(space, (current) => ({ ok: true, space: { ...current, contacts: current.contacts.filter((c) => c.handle !== handle), blocked: current.blocked.includes(handle) ? current.blocked : [...current.blocked, handle] } })),
      onRequest: (request) => {
        contactsSource?.request(request.space, request.name, request.id)
        void telegram.notifyRequest(request.id, `${translate(settings.language, 'chan.contact.ownerRequest', { name: request.name, summary: request.summary })}\n(${translate(settings.language, 'contacts.request.byContact')})`).catch(() => {})
      },
      runOwnerRequest: (request) => runOwnerRequest(request),
      sendToContact: (space, handle, text) => (space === 'telegram' ? telegram.sendToContact(handle, text) : space === 'whatsapp:personal' ? whatsapp.sendToContact(handle, text) : (companyChannels.get(space.slice('whatsapp:company:'.length))?.sendToContact(handle, text) ?? Promise.resolve('dropped' as const)))
    })
    setInterval(() => contactsService?.tick(), 30_000).unref()
  }
  return contactsService
}

/** The summariser's model call: the cheapest configured model, no tools (spec 043 AC-5.5). */
function summariserDeps(): SummariserDeps {
  return {
    stream: async (system, prompt, signal) => {
      const base = settings.agents.find((a) => a.id === settings.defaultAgentId) ?? settings.agents[0]
      const row = pickDreamModel((provider) => hasKey(settings, provider, process.env), ECONOMY_MODELS)
      const choice = row ? { provider: row.provider, model: row.model } : { provider: base.provider, model: base.model }
      if (!hasKey(settings, choice.provider, process.env)) throw new Error()
      return getProvider(choice.provider, settings).streamTurn({
        model: choice.model, effort: 'low', system, tools: [], maxOutputTokens: 600, signal,
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }], ts: Date.now() }],
        onText: () => {}, onThinking: () => {}, onToolStart: () => {}
      })
    }
  }
}

/** Edits one number's list through the settings, which validate it again (spec 043 AC-2.3). */
function changeContactSpace(space: SpaceKey, change: (current: SpaceSettings) => { ok: true; space: SpaceSettings } | { ok: false }): boolean {
  const current = settings.contacts.spaces[space]
  if (!current) return false
  const next = change(current)
  if (!next.ok) return false
  patchSettings({ contacts: { ...settings.contacts, spaces: { ...settings.contacts.spaces, [space]: next.space } } })
  return true
}

/** One turn of a trusted contact (spec 043 AC-3.1): its own thread, the three tools, the cheapest model unless the owner chose one. */
const contactTurn = makeContactTurn({
  settings: () => settings,
  hasKey: (provider) => hasKey(settings, provider, process.env),
  cheapest: () => {
    const row = pickDreamModel((provider) => hasKey(settings, provider, process.env), ECONOMY_MODELS)
    return row ? { provider: row.provider, model: row.model } : null
  },
  companies: { overBudget: (company, member) => companies.overBudget(company, member), recordSpendUsd: (company, member, usd) => companies.recordSpendUsd(company, member, usd) },
  thread: (space, contact, company) => {
    const base = settings.agents.find((a) => a.id === settings.defaultAgentId) ?? settings.agents[0]
    const id = contacts().contactThread(
      space,
      contact.handle,
      (known) => store.list().some((t) => t.id === known),
      () => {
        const thread = store.create(base.id, company?.vault ?? settings.defaultWorkspace, channelOf(space))
        thread.title = contact.name
        thread.contact = { space }
        if (company) thread.companyId = company.id
        store.save(thread.id)
        broadcast({ type: 'thread.updated', summary: summarize(thread) })
        return thread.id
      }
    )
    return store.get(id)
  },
  run: ({ profile, thread, toolset, onUsage }) =>
    runAgent(profile, thread.messages, {
      getSettings: () => settings, language: settings.language, thread, scope: { threadId: thread.id }, signal: new AbortController().signal, depth: 0, approvals, mcp: mcpToolPort(mcp), host, knowledge: null,
      emit: broadcast, persist: () => store.save(thread.id), rememberAlwaysAllow, saveRoutines, sendTelegram: async () => false, whatsapp: null, unattended: true, ownerTurn: false, toolset, onUsage
    }),
  save: (threadId) => store.save(threadId),
  random: secureRandom,
  now: () => Date.now()
})

/** The owner allowed a contact's request (spec 043 AC-3.6, AC-8.5). */
const runOwnerRequest = makeOwnerRequestRun({
  settings: () => settings,
  head: (company) => companies.head(company),
  createThread: (agentId, workspace, title, companyId) => {
    const thread = store.create(agentId, workspace)
    thread.title = title
    if (companyId) thread.companyId = companyId
    store.save(thread.id)
    return thread.id
  },
  start: (threadId, prompt) => startRun(threadId, prompt, { asked: true }).done,
  lastAnswer,
  random: secureRandom,
  selfChat: (space) => {
    const id = companyIdOf(space)
    const channel = id ? companyChannels.get(id) : undefined
    return channel ? (text) => channel.notifyOwner(text) : null
  }
})

/** What the channels may call; the service is made when the first message arrives. */
const contactsPort = (): ContactsPort => ({ inbound: (space, message) => contacts().inbound(space, message), redeemBind: (code) => contacts().redeemBind(code), redeemInvite: (space, code, from) => contacts().redeemInvite(space, code, from), pendingRequestIds: () => contacts().pendingRequestIds(), answerRequest: (id, answer) => contacts().answerRequest(id, answer) })

const telegram = new TelegramChannel({
  settings: () => settings,
  token: () => settings.providers.telegram.apiKey || process.env.TELEGRAM_BOT_TOKEN || '',
  patch: (patch) => patchSettings({ telegram: { ...settings.telegram, ...patch } }),
  conversation: (fresh) => channelConversation('telegram', fresh),
  ask: (threadId, text) => startRun(threadId, text).done,
  lastAnswer,
  transcribe: (audio, mime) => voice.transcribeFile(audio, mime),
  saveImage: saveInboxImage,
  onEvent: quiet.onEvent(onEvent),
  initiativeFeedback: (id, answer) => initiatives?.feedback(id, answer, 'telegram') ?? false,
  respondApproval: quiet.respondApproval((approvalId, decision) => approvals.respond(approvalId, decision, 'telegram')),
  onStatus: (status) => broadcast({ type: 'telegram.status', status }),
  contacts: contactsPort(),
  answerRequest: (id, answer) => contacts().answerRequest(id, answer),
  inputs,
  home: {
    enabled: () => settings.home.enabled,
    snapshot: () => (home.hub.ready ? home.hub.snapshot() : null),
    status: () => home.engine.status().state,
    control: (entityId, service, data) => home.hub.control(entityId, service, data),
    cameraPhoto: (entityId) => home.hub.cameraSnapshot(entityId)
  }
})

// Created on init (devices and pairing state live under <dataDir>/remote).
let remote: RemoteChannel | null = null
let remoteState: RemoteStateStore | null = null
let tailscaleController: TailscaleController | null = null
let tailscaleMonitor: TailscaleMonitor | null = null
// The relay (spec 027): its own state and credentials, apart from the channel, which only knows Tailscale's.
let relayController: RelayController | null = null
let relayStore: RelayStore | null = null
// The load itself is kept, not its result, so two first calls at once share one load.
let relayStoreLoad: Promise<RelayStore> | null = null
let packaged = false
// The transport the channel is running with; a change of the setting restarts it (spec 027 AC-1.10).
let activeTransport: 'tailscale' | 'relay' = 'tailscale'
const phoneTestWaiters = new Map<string, (ok: boolean) => void>()

const relayDomain = (): string => effectiveRelayDomain({ build: RELAY_DOMAIN, override: process.env.ALMA_RELAY_DOMAIN, packaged })
/** The relay is the transport only when it is selected and this build offers it (a packaged app with the placeholder domain does not, AC-6.7). */
const relaySelected = (): boolean => chooseTransport({ transport: settings.remote.transport, available: relayAvailable({ domain: relayDomain(), packaged }) }) === 'relay'
/** The channel's status with the relay's state laid over it (PD-11), and the tab told when this build has no relay to offer. */
const remoteStatusNow = (channel: RemoteStatus): RemoteStatus => ({
  ...overlayRelayStatus(channel, relayController?.current() ?? null),
  ...(relayAvailable({ domain: relayDomain(), packaged }) ? {} : { relayHidden: true })
})

/**
 * The official shell of this build, announced to phones over the relay: the version and root hash the PWA build wrote
 * (scripts/shell-manifest.mts) next to the app this process serves. A build that did not write one (development) has none.
 */
function officialShell(): { version: number; rootHash: string } | null {
  try {
    // The bundle is CJS: the coordinator runs from out/main, the PWA builds into out/remote.
    return readShellManifest(JSON.parse(readFileSync(join(__dirname, '..', 'remote', 'shell-manifest.json'), 'utf8')))
  } catch {
    return null
  }
}

function relayStoreNow(): Promise<RelayStore> {
  const sealBox = {
    seal: async (text: string) => (await host.request({ action: 'secret.seal', text })).message,
    open: async (text: string) => (await host.request({ action: 'secret.open', text })).message
  }
  relayStoreLoad ??= RelayStore.load({
    dir: join(dataDir, 'remote'),
    sealBox,
    random: (length) => crypto.getRandomValues(new Uint8Array(length)),
    domain: relayDomain,
    // A file that could not be read means a new routing id will be made, and a change that could not be saved is lost on restart: both are worth an entry.
    onProblem: (problem) => audit({ action: `remote.relay.${problem}`, actor: 'system', outcome: 'error' })
  }).then(
    (loaded) => (relayStore = loaded),
    (error: unknown) => {
      relayStoreLoad = null
      throw error
    }
  )
  return relayStoreLoad
}

async function relayTransport(deviceStore: DeviceStore, relays: RelayStore): Promise<RemoteTransport> {
  // The runtime's own WebSocket client: the relay path adds no dependency.
  const WebSocketClient = (globalThis as { WebSocket?: unknown }).WebSocket
  if (typeof WebSocketClient !== 'function') throw new TransportStartError('listener', 'no WebSocket client')
  if (!remoteState) throw new TransportStartError('listener', 'remote state not ready')
  const key = remoteState.state.pcKey
  const routingId = await relays.ensureRoutingId()
  // The pairing QR and the passkeys name the PC by this host while the relay is the transport.
  await remoteState.update({ hostName: `${routingId}.${relayDomain()}` })
  return new RelayTransport({
    routingId,
    relayDomain: relayDomain(),
    identity: { publicKey: key.public, sign: (data) => signEs256(key.private, data) },
    // Null for a revoked or idle-expired device, which the handshake cannot tell from an unknown one.
    deviceKey: (id) => {
      const device = deviceStore.devices().find((known) => known.id === id)
      return device && expiredDevices([device], Date.now()).length === 0 ? device.publicKey : null
    },
    webSocket: WebSocketClient as WebSocketCtor,
    random: (length) => crypto.getRandomValues(new Uint8Array(length)),
    now: Date.now,
    schedule: (fn, ms) => {
      const handle = setTimeout(fn, ms)
      return () => clearTimeout(handle)
    },
    jitter: Math.random,
    onState: (state) => relayController?.report(state),
    onHandshakeFailed: () => relayController?.handshakeFailed(),
    shell: officialShell
  })
}

/** Back on Tailscale: the host name the relay left in the state must not read as a PC rename. */
async function leaveRelayHost(dnsName: string): Promise<void> {
  const recorded = remoteState?.state.hostName
  if (recorded?.endsWith(`.${relayDomain()}`)) await remoteState?.update({ hostName: dnsName })
}

/** The relay check's second step: the connection the controller already has, settled one way or the other. */
async function settledRelayState() {
  for (let waited = 0; waited < 10_000; waited += 200) {
    const state = relayController?.current()
    if (state && (state.state === 'online' || state.state === 'error')) return state
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return relayController?.current() ?? { state: 'off' as const }
}

/** The relay check's last step: a paired phone answering a test message (026 AC-2.5), if there is one. */
async function pingRelayPhone(): Promise<'none' | 'answered' | 'silent'> {
  const target = [...(remote?.currentDevices() ?? [])].filter((device) => !device.dormant).sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0))[0]
  if (!target) return 'none'
  const answered = new Promise<boolean>((resolve) => phoneTestWaiters.set(target.id, resolve))
  if (!remote?.testDevice(target.id)) {
    phoneTestWaiters.delete(target.id)
    return 'none'
  }
  const timer = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), REMOTE_LIMITS.testWaitMs).unref())
  const ok = await Promise.race([answered, timer])
  phoneTestWaiters.delete(target.id)
  return ok ? 'answered' : 'silent'
}

/** Reads the device records fresh from disk (T28/T35): works even when the channel is off. */
async function loadRemoteDevices(): Promise<DeviceRecord[]> {
  const sealBox = {
    seal: async (text: string) => (await host.request({ action: 'secret.seal', text })).message,
    open: async (text: string) => (await host.request({ action: 'secret.open', text })).message
  }
  return (await DeviceStore.load({ dir: join(dataDir, 'remote'), now: Date.now, sealBox })).devices()
}

/** The single shared remote thread; its id lives in state.json, never in settings (AC-1.5). */
function remoteConversation(fresh = false): Thread {
  const threadId = remoteState?.state.threadId
  const existing = !fresh && threadId ? store.list().find((t) => t.id === threadId) : undefined
  const agent = settings.agents.some((a) => a.id === settings.remote.agentId) ? settings.remote.agentId : settings.defaultAgentId
  if (existing) {
    const thread = store.get(existing.id)
    if (thread.agentId !== agent) {
      thread.agentId = agent
      store.save(thread.id)
    }
    return thread
  }
  const thread = store.create(agent, settings.defaultWorkspace, 'remote')
  void remoteState?.update({ threadId: thread.id })
  broadcast({ type: 'thread.updated', summary: summarize(thread) })
  return thread
}

function createRemote(): Promise<RemoteChannel> {
  const dir = join(dataDir, 'remote')
  const sealBox = {
    seal: async (text: string) => (await host.request({ action: 'secret.seal', text })).message,
    open: async (text: string) => (await host.request({ action: 'secret.open', text })).message
  }
  return (async () => {
    const deviceStore = await DeviceStore.load({ dir, now: Date.now, sealBox })
    remoteState = await RemoteStateStore.load({ dir, sealBox })
    relayController = new RelayController({
      record: (entry) => audit(entry),
      notify: () => toParent({ type: 'notify', title: translate(settings.language, 'remote.notice.relayDown.title'), body: translate(settings.language, 'remote.notice.relayDown') }),
      onChange: () => broadcast({ type: 'remote.status', status: remoteStatusNow(remote?.currentStatus() ?? { state: 'off' }) })
    })
    const relays = await relayStoreNow()
    activeTransport = relaySelected() ? 'relay' : 'tailscale'
    relayController.select(relaySelected())
    relayController.setRenamed(relays.renamed())
    const tails = new TailscaleController({
      exec: execTailscale,
      openExternal: async (target) => (await host.request({ action: 'remote.open', target })).ok,
      online: async () => (await host.request({ action: 'net.online' })).ok,
      pickPort: pickFreePort,
      store: remoteState,
      now: Date.now,
      confirm: async (kind, params) => (await host.request({ action: 'remote.confirm', kind, params })).ok
    })
    tailscaleController = tails
    const channel = new RemoteChannel({
      settings: () => settings,
      now: Date.now,
      random: (length: number) => crypto.getRandomValues(new Uint8Array(length)),
      store: deviceStore,
      state: remoteState,
      transport: async () => {
        if (relaySelected()) return relayTransport(deviceStore, relays)
        if (!tailscaleController) throw new TransportStartError('tailscaleDown', 'tailscale not ready')
        const dnsName = await tailscaleController.dnsName()
        if (!dnsName) throw new TransportStartError('tailscaleDown', 'tailscale not connected')
        await leaveRelayHost(dnsName)
        // The bundle is CJS: the coordinator runs from out/main, the PWA builds into out/remote.
        return new TailscaleTransport({ port: await tailscaleController.ensurePort(), assetsDir: join(__dirname, '..', 'remote'), dnsName })
      },
      host: {
        confirm: async (kind, params) => (await host.request({ action: 'remote.confirm', kind, params })).ok
      },
      onStatus: (status) => broadcast({ type: 'remote.status', status: remoteStatusNow(status) }),
      onPairing: (pairing) => broadcast({ type: 'remote.pairing', pairing }),
      onDevices: (devices) => {
        broadcast({ type: 'remote.devices', devices })
        toParent({ type: 'remote.devices', names: devices.map((device) => device.name) })
      },
      conversation: (fresh) => remoteConversation(fresh),
      ask: (threadId, text, attachmentIds) => startRun(threadId, text, { attachments: attachmentIds }).done,
      cancel: (threadId) => runs.get(threadId)?.abort(),
      pendingApprovals: () => approvals.pending(),
      respondApproval: (approvalId, decision) => approvals.respond(approvalId, decision, 'phone'),
      onEvent,
      direct: {
        home,
        toolContext: () => ({
          workspace: settings.defaultWorkspace,
          signal: new AbortController().signal,
          settings,
          host,
          home,
          language: settings.language
        }),
        authorize: (request) => authorize({ ...request, broker: approvals, rememberAlwaysAllow })
      },
      // The active vault of this moment, never a company's (BR-22); its folder can vanish after it was opened.
      vault: () => {
        const base = knowledge
        if (!base) return null
        return {
          state: () => (existsSync(base.root) ? 'ready' : 'none'),
          tree: () => base.tree(),
          readText: (path) => base.read(path),
          readBytes: (path, maxBytes) => base.readBytes(path, maxBytes)
        }
      },
      // `store.get` throws on a missing id, so the lookup checks the list first (T36).
      threads: {
        list: () => store.list(),
        get: (id) => (store.list().some((summary) => summary.id === id) ? store.get(id) : undefined),
        isRunning: (id) => runs.has(id),
        markOpened: (id, at) => store.markOpened(id, at)
      },
      files: new PhoneFiles({
        store: attachments,
        threads: { get: (id) => (store.list().some((summary) => summary.id === id) ? store.get(id) : undefined) },
        settings: () => settings,
        env: () => process.env
      }),
      // Expiry timers of pending uploads never keep the process alive.
      timers: {
        set: (fn, ms) => setTimeout(fn, ms).unref(),
        clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>)
      },
      record: (entry) => audit(entry),
      onTestResult: (testedDeviceId, ok) => {
        phoneTestWaiters.get(testedDeviceId)?.(ok)
        broadcast({ type: 'remote.tested', deviceId: testedDeviceId, ok })
      },
      // The only outbound call remote access makes (AC-9.1): approval pushes with an empty body, and the greeting's encrypted fixed code (spec 033 D-1).
      post: async (url, headers, body) => ({ ok: (await fetch(url, { method: 'POST', headers, body })).ok }),
      landing: (deviceId) => dream?.phoneLanding(deviceId) ?? null
    })
    const monitor = new TailscaleMonitor({
      read: () => tails.probe(),
      now: Date.now,
      store: remoteState,
      channel,
      notify: () => toParent({ type: 'notify', title: translate(settings.language, 'remote.notice.down.title'), body: translate(settings.language, 'remote.notice.down') })
    })
    tailscaleMonitor = monitor
    if (settings.remote.enabled && !relaySelected()) monitor.start()
    return channel
  })()
}

// Created on init (it keeps its session in the data folder).
let whatsapp: WhatsAppChannel

function createWhatsApp(): WhatsAppChannel {
  return new WhatsAppChannel({
    settings: () => settings,
    dataDir,
    patch: (patch) => patchSettings({ whatsapp: { ...settings.whatsapp, ...patch } }),
    conversation: (fresh) => channelConversation('whatsapp', fresh),
    ask: (threadId, text) => startRun(threadId, text).done,
    lastAnswer,
    transcribe: (audio, mime) => voice.transcribeFile(audio, mime),
    onEvent: quiet.onEvent(onEvent),
    respondApproval: quiet.respondApproval((approvalId, decision) => approvals.respond(approvalId, decision, 'whatsapp')),
    onStatus: (status) => broadcast({ type: 'whatsapp.status', status }),
    space: 'whatsapp:personal',
    contacts: contactsPort(),
    inputs
  })
}

let companies: CompanyEngine
let simulations: SimulationRunner

// Created on init (it keeps its plan and rules in the data folder).
let home: HomeService

const inboxDir = (): string => join(dataDir, 'inbox')
/** The skills folder lives next to the threads; only main writes it (spec 056 P-3). */
const skillsReader = () => createSkillsReader(join(dataDir, 'skills'), () => settings.skills)

// Created on init: the files people attach to a message (spec 030), indexed under inbox/attachments.
let attachments: AttachmentStore
// Web search (spec 044): the rests live for the whole session, the spend counter on disk next to the other data.
let searchSpend: SearchSpendStore
const searchState = new SearchState()
const searchHost: SearchHost = {
  state: searchState,
  spend: { read: (month) => searchSpend.read(month), add: (month, usd) => searchSpend.add(month, usd) },
  keyRejected: (provider) => toParent({ type: 'notify', ...searchKeyNotice(settings.language, provider), always: true })
}
// The page's requests about them (store, remove, preview, open, readers, threads.open); created on init next to the store.
let attachmentService: AttachmentService

/** Saves a picture the user sent (chat, Telegram) where look_at_image can read it. */
function saveInboxImage(bytes: Buffer, name: string): string {
  mkdirSync(inboxDir(), { recursive: true })
  const path = join(inboxDir(), `${Date.now().toString(36)}-${inboxFileName(name)}`)
  writeFileSync(path, bytes)
  return path
}

/** Where a home notice reaches the user: the desktop and, if connected, Telegram (with the picture when there is one). */
function notifyHome(title: string, body: string, photo?: Buffer): void {
  toParent({ type: 'notify', title, body, always: true })
  const sent = photo ? telegram.notifyPhoto(photo, `${title}
${body}`) : telegram.notify(`${title}
${body}`)
  void sent.catch((error: Error) => console.error('[telegram] home:', error.message))
  initiativeSources?.houseNotice({ title, body })
}

/** A rule that needs judgment fired: an agent works on it in a conversation of its own. */
function launchHomeRule(rule: JudgmentRule, change: StateChange, thingName: string): void {
  const agentId = settings.agents.some((a) => a.id === settings.home.agentId) ? settings.home.agentId : settings.defaultAgentId
  const thread = store.create(agentId, settings.defaultWorkspace)
  const at = formatDateTime(settings.language, new Date(), 'dayTime')
  thread.title = houseThreadTitle(settings.language, rule.name, at)
  store.save(thread.id)
  broadcast({ type: 'thread.updated', summary: summarize(thread) })
  const prompt = houseRulePrompt({ rule: rule.name, thing: thingName, entityId: change.entityId, from: change.from, to: change.to, at: formatDateTime('en', new Date(), 'dayTime'), instructions: rule.prompt })
  // The user approved this rule's instructions when it was made, so the camera it asks for doesn't ask again.
  startRun(thread.id, prompt, { autoApprove: ['camera_look'], unattended: true, asked: true }).done.catch((error: Error) => toParent({ type: 'notify', ...ruleFailedNotice(settings.language, rule.name, error.message), threadId: thread.id }))
}

function createHome(): HomeService {
  return new HomeService({
    dataDir,
    settings: () => settings,
    host,
    emit: broadcast,
    launchRule: launchHomeRule,
    notify: notifyHome,
    readVault: async (path) => (await activeVault().read(path)).content,
    look: (pictures, question) => look(settings, pictures, question)
  })
}

/** Spec 076: the idea simulations of Companies; their spend is their own, apart from the company's month (BR-6). */
function createSimulations(): SimulationRunner {
  const companyVault = (company: Company): KnowledgeBase => {
    const base = vaultFor(company.vault)
    if (!base) throw new Error(translate(settings.language, 'error.companyNoVault'))
    return base
  }
  return new SimulationRunner({
    dir: join(dataDir, 'companies'),
    rows: () => ECONOMY_MODELS.filter((row) => hasKey(settings, row.provider, process.env)),
    complete: async (row, system, prompt, maxOutputTokens) => {
      let text = ''
      const turn = await getProvider(row.provider, settings).streamTurn({
        model: row.model,
        effort: 'low',
        maxOutputTokens,
        system,
        tools: [],
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }], ts: Date.now() }],
        signal: new AbortController().signal,
        onText: (delta) => (text += delta),
        onThinking: () => {},
        onToolStart: () => {}
      })
      const final = turn.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('')
      return { text: final || text, usage: turn.usage }
    },
    readNote: async (company, path) => (await companyVault(company).read(path)).content,
    listNotes: async (company) =>
      (await companyVault(company).tree())
        .filter((e) => e.kind === 'file' && e.path.toLowerCase().endsWith('.md'))
        .map((e) => e.path)
        .sort(compareText(settings.language)),
    writeNote: async (company, path, content) => {
      await companyVault(company).write(path, content)
    },
    noteExists: (company, path) => {
      const base = vaultFor(company.vault)
      return !!base && existsSync(join(base.root, ...path.split('/')))
    },
    language: () => settings.language,
    emit: (simulation) => broadcast({ type: 'company.simulation', companyId: simulation.companyId, simulation }),
    now: () => new Date()
  })
}

function createCompanies(): CompanyEngine {
  return new CompanyEngine({
    settings: () => settings,
    store: new CompanyStore(dataDir),
    runMember: (company, memberId, title, prompt, options) => {
      const thread = store.create(memberId, company.vault, 'company')
      thread.title = title
      store.save(thread.id)
      broadcast({ type: 'thread.updated', summary: summarize(thread) })
      const { done } = startRun(thread.id, prompt, { ...options, unattended: true })
      return { threadId: thread.id, done: done.then(() => lastAnswer(thread.id)) }
    },
    complete: async (profile, system, prompt) => {
      const provider = getProvider(profile.provider, settings)
      let text = ''
      const turn = await provider.streamTurn({
        model: profile.model,
        effort: 'low',
        system,
        tools: [],
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }], ts: Date.now() }],
        signal: new AbortController().signal,
        onText: (delta) => (text += delta),
        onThinking: () => {},
        onToolStart: () => {}
      })
      const final = turn.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('')
      return { text: final || text, usage: turn.usage }
    },
    writeNote: async (company, path, content) => {
      const base = vaultFor(company.vault)
      if (!base) throw new Error(translate(settings.language, 'error.companyNoVault'))
      await base.write(path, content)
    },
    noteExists: (company, path) => {
      const base = vaultFor(company.vault)
      return !!base && existsSync(join(base.root, ...path.split('/')))
    },
    notify: (title, body) => {
      toParent({ type: 'notify', title, body, always: true })
      void telegram.notify(`${title}\n${body}`).catch(() => {})
    },
    emit: broadcast
  })
}

// Each company with its own WhatsApp number gets its own linked session.
const companyChannels = new Map<string, WhatsAppChannel>()

function companyWhatsApp(company: Company): WhatsAppChannel {
  let channel = companyChannels.get(company.id)
  if (!channel) {
    channel = new WhatsAppChannel({
      settings: () => settings,
      dataDir,
      authDir: join(dataDir, `whatsapp-auth-${company.id}`),
      config: () => {
        const current = settings.companies.find((c) => c.id === company.id)
        return { enabled: !!current?.whatsapp, threadId: current ? (companyThreads.get(current.id) ?? null) : null }
      },
      patch: (patch) => {
        if (patch.threadId !== undefined) companyThreads.set(company.id, patch.threadId)
      },
      conversation: (fresh = false) => {
        const current = settings.companies.find((c) => c.id === company.id) ?? company
        const existing = !fresh && companyThreads.get(current.id)
        if (existing && store.list().some((t) => t.id === existing)) return store.get(existing)
        const thread = store.create(companies.head(current) ?? settings.defaultAgentId, current.vault, 'whatsapp')
        thread.title = `${current.name} · WhatsApp`
        // Marks it as the company's whoever answers it: with no head the main agent does, and the dream must still skip it (033 AC-3.4).
        thread.companyId = current.id
        store.save(thread.id)
        companyThreads.set(current.id, thread.id)
        broadcast({ type: 'thread.updated', summary: summarize(thread) })
        return thread
      },
      ask: (threadId, text) => startRun(threadId, text).done,
      lastAnswer,
      transcribe: (audio, mime) => voice.transcribeFile(audio, mime),
      onEvent: quiet.onEvent(onEvent),
      respondApproval: quiet.respondApproval((approvalId, decision) => approvals.respond(approvalId, decision, 'whatsapp')),
      onStatus: (status) => broadcast({ type: 'company.whatsapp', companyId: company.id, status }),
      space: `whatsapp:company:${company.id}`,
      contacts: contactsPort()
    })
    companyChannels.set(company.id, channel)
  }
  return channel
}
const companyThreads = new Map<string, string | null>()

function syncCompanyChannels(): void {
  for (const company of settings.companies) if (company.whatsapp || companyChannels.has(company.id)) void companyWhatsApp(company).sync()
}

const VOICE_SESSION_MS = 60 * 60_000

// Created on init (it needs the data folder).
let voice: VoiceAssistant

function createVoice(): VoiceAssistant {
  return new VoiceAssistant({
    settings: () => settings,
    dataDir,
    conversation: () => {
      const { threadId, agentId } = settings.voice
      const agent = settings.agents.some((a) => a.id === agentId) ? agentId : settings.defaultAgentId
      const recent = threadId ? store.list().find((t) => t.id === threadId && Date.now() - t.updatedAt < VOICE_SESSION_MS) : undefined
      if (recent) {
        const thread = store.get(recent.id)
        if (thread.agentId !== agent) thread.agentId = agent
        return thread
      }
      const thread = store.create(agent, settings.defaultWorkspace, 'voice')
      patchSettings({ voice: { ...settings.voice, threadId: thread.id } })
      broadcast({ type: 'thread.updated', summary: summarize(thread) })
      return thread
    },
    ask: (threadId, text) => startRun(threadId, text).done,
    stop: (threadId) => runs.get(threadId)?.abort(),
    lastAnswer,
    conversationEnded: (threadId) => conversationEnded(store.get(threadId).messages),
    onEvent: quiet.onEvent(onEvent),
    respondApproval: quiet.respondApproval((approvalId, decision) => approvals.respond(approvalId, decision, 'voice')),
    emit: broadcast
  })
}

function launchRoutine(routine: Routine): { threadId?: string; done: Promise<void> } {
  if (routine.action === 'reminder') {
    deliverReminder(routine)
    return { done: Promise.resolve() }
  }
  const agentId = settings.agents.some((a) => a.id === routine.agentId) ? routine.agentId : settings.defaultAgentId
  const thread = store.create(agentId, routine.workspace || settings.defaultWorkspace)
  const when = formatDateTime(settings.language, new Date(), 'dayTime')
  thread.title = routineThreadTitle(settings.language, routine.name, when)
  store.save(thread.id)
  const { done } = startRun(thread.id, routine.prompt, { unattended: true, asked: true })
  const finished = done.then(
    () => {
      toParent({ type: 'notify', ...routineNotice(settings.language, routine.name, { ok: true, threadTitle: thread.title }), threadId: thread.id })
      // What it found, or the conversation's title when it said nothing; the notice above is unchanged (plan §12 O-9).
      initiativeSources?.routineFinished({ routineId: routine.id, name: routine.name, threadId: thread.id, body: lastAnswer(thread.id).slice(0, 600) || thread.title })
    },
    (error: Error) => toParent({ type: 'notify', ...routineNotice(settings.language, routine.name, { ok: false, message: error.message }), threadId: thread.id })
  )
  return { threadId: thread.id, done: finished }
}

/** Deletes conversations nobody has touched in the configured number of days (0 = keep them), except running ones. */
function applyRetention(): void {
  const days = settings.privacy.threadRetentionDays
  if (!(days > 0) || !store) return
  const cutoff = Date.now() - days * 86_400_000
  const expired = store.list().filter((thread) => thread.updatedAt < cutoff && !runs.has(thread.id))
  for (const thread of expired) store.delete(thread.id)
  if (expired.length) audit({ action: 'privacy.retention', actor: 'system', outcome: 'ok', detail: { threads: expired.length, days } })
}

/** Deletes the attachment files of conversations not opened for 30 days (spec 030), except running ones. */
function sweepAttachments(): void {
  attachments.sweep(
    (threadId) => {
      try {
        return store.get(threadId).lastOpenedAt
      } catch {
        return undefined
      }
    },
    new Set(runs.keys()),
    // a deleted conversation's leftovers (its erase was blocked, plan G7) are swept at once, never kept waiting
    (threadId) => {
      try {
        store.get(threadId)
        return true
      } catch {
        return false
      }
    }
  )
}

async function handle(request: CoordinatorRequest): Promise<unknown> {
  if (request.method.startsWith('home.')) return home.handle(request)
  switch (request.method) {
    case 'threads.list':
      return store.list()
    case 'threads.get':
      return store.get(request.threadId)
    case 'threads.create': {
      const thread = store.create(request.agentId, request.workspace)
      broadcast({ type: 'thread.updated', summary: summarize(thread) })
      return thread
    }
    case 'threads.update': {
      const thread = store.get(request.threadId)
      if (request.title !== undefined) thread.title = request.title.trim() || untitledTitle(settings.language)
      if (request.agentId !== undefined) thread.agentId = request.agentId
      if (request.workspace !== undefined) thread.workspace = request.workspace
      if (request.model !== undefined) {
        if (request.model) thread.model = request.model
        else delete thread.model
      }
      store.save(thread.id)
      broadcast({ type: 'thread.updated', summary: summarize(thread) })
      return summarize(thread)
    }
    case 'threads.delete':
      runs.get(request.threadId)?.abort()
      store.delete(request.threadId)
      return null
    case 'chat.send':
      startRun(request.threadId, request.text, { attachments: request.attachments, skill: request.skill })
      return null
    case 'attachments.store':
    case 'attachments.remove':
    case 'attachments.preview':
    case 'attachments.open':
    case 'attachments.readers':
    case 'threads.open':
      return attachmentService.handle(request)
    case 'chat.stop':
      runs.get(request.threadId)?.abort()
      return null
    case 'runs.active':
      return [...runs.keys()]
    case 'skills.list':
      return skillsReader().list()
    case 'prompt.preview':
      return previewPrompt(settings, { agentId: request.agentId, channel: request.channel }, skillsReader())
    case 'approval.respond':
      approvals.respond(request.approvalId, request.decision, 'desktop')
      return null
    case 'approval.pending':
      return approvals.pending()
    case 'remote.activity': {
      // The channel owns these when it runs (T35); the request reads them fresh so the
      // tab is always current, even right after a restart.
      return readRemoteActivity({ dataDir, devices: await loadRemoteDevices() })
    }
    case 'remote.pair.start':
      return (await remote?.pairStart()) ?? { ok: false as const, reason: 'off' as const }
    case 'remote.pair.approve':
      if (!remote) throw new Error(translate(settings.language, 'error.noRemote'))
      return remote.pairApprove(request.name).then(async (approved) => {
        // A phone paired through the relay: remember the domain it paired under (spec 027 AC-4.8).
        // A failed save is reported by the store itself (an audit entry) and never undoes the pairing.
        if (approved.ok && relaySelected()) await (await relayStoreNow()).recordPairing()
        return approved
      })
    case 'remote.pair.reject':
      await remote?.pairReject()
      return null
    case 'remote.pair.cancel':
      remote?.pairCancel()
      return null
    case 'remote.revoke':
      await remote?.revokeDevice(request.deviceId)
      return null
    case 'remote.revokeAll': {
      const revoked = (await remote?.revokeAll()) ?? { ok: false as const }
      // Revoking the phones is how the person acts on a renamed relay: the next pairing is the new baseline.
      if (revoked.ok && relayStore?.renamed()) {
        await relayStore.acknowledgeRename()
        relayController?.setRenamed(false)
      }
      return revoked
    }
    case 'remote.test':
      return remote?.testDevice(request.deviceId) ?? null
    case 'remote.status':
      return remoteStatusNow(remote?.currentStatus() ?? { state: 'off' as const })
    case 'remote.relayTest':
      return runRelayTest({ internet: async () => (await host.request({ action: 'net.online' })).ok, connect: settledRelayState, phone: pingRelayPhone })
    case 'remote.detect': {
      if (!tailscaleController || relaySelected()) return undefined
      const current = remote?.currentStatus() ?? { state: 'off' as const }
      const found = await tailscaleController.detect({
        listenerUp: current.state === 'online',
        listenerDetail: current.detail,
        channelFailure: current.state === 'error' ? current.failure : undefined
      })
      if (found.failure) return { tailscale: found.tailscale, status: { state: 'error' as const, ...found.failure } }
      return { tailscale: found.tailscale, status: current }
    }
    case 'remote.serve':
      if (!tailscaleController || relaySelected()) return { ok: false as const, failure: 'tailscaleDown' as const }
      return tailscaleController.serve()
    case 'remote.pickPort':
      if (!tailscaleController || relaySelected()) return { ok: false as const, failure: 'tailscaleDown' as const }
      return tailscaleController.pickPort()
    case 'remote.devices':
      return remote?.currentDevices() ?? []
    case 'remote.open':
      // Main chooses the URL from the fixed id and confirms the download (T16).
      if (request.target === 'tailscale-download' && tailscaleController) return tailscaleController.download()
      await host.request({ action: 'remote.open', target: request.target })
      return null
    case 'calendar.list':
      return calendars.list()
    case 'calendar.add':
      return calendars.add({ address: request.address, label: request.label })
    case 'calendar.update':
      return calendars.update(request.id, { label: request.label, color: request.color, enabled: request.enabled })
    case 'calendar.replaceAddress':
      return calendars.replaceAddress(request.id, request.address)
    case 'calendar.remove': {
      const removed = settings.calendars.list.find((entry) => entry.id === request.id)
      await calendars.remove(request.id)
      await googleAccounts.afterRemove(removed)
      return null
    }
    // The window's payloads are checked here; a malformed one gets the error its reply type already has.
    case 'calendar.google.saveClient': {
      const input = SaveClientRequestSchema.safeParse(request)
      return input.success ? googleAccounts.saveClient(input.data.clientId, input.data.clientSecret) : { ok: false, error: 'malformed-id' }
    }
    case 'calendar.google.connect':
    case 'calendar.google.reconnect': {
      const input = ConnectRequestSchema.safeParse(request)
      return input.success ? googleAccounts.connect(input.data.access, request.method === 'calendar.google.reconnect' ? input.data.account : undefined) : { ok: false, error: 'error' }
    }
    case 'calendar.google.choose': {
      const input = ChooseRequestSchema.safeParse(request)
      return input.success ? googleAccounts.choose(input.data.account, input.data.picks) : { ok: false, error: 'error' }
    }
    case 'calendar.google.refreshList': {
      const input = AccountRequestSchema.safeParse(request)
      return input.success ? googleAccounts.refreshList(input.data.account) : { ok: false, error: 'unknown' }
    }
    case 'calendar.google.disconnect': {
      const input = AccountRequestSchema.safeParse(request)
      return input.success ? googleAccounts.disconnect(input.data.account) : { ok: false }
    }
    case 'calendar.google.cancel':
      googleAuth.cancel()
      return null
    case 'ollama.status':
    case 'ollama.install':
    case 'ollama.update':
    case 'ollama.cancel':
    case 'ollama.start':
    case 'ollama.stop':
    case 'ollama.test':
    case 'ollama.models':
    case 'ollama.pull':
    case 'ollama.pullCancel':
    case 'ollama.remove':
    case 'ollama.setDefault':
    case 'ollama.uninstall':
      return handleOllamaRequest(ollama, request)
    case 'spotify.status':
      return spotifyService.status()
    case 'spotify.saveClient': {
      const input = SpotifySaveClientRequestSchema.safeParse(request)
      return input.success ? spotifyService.saveClientId(input.data.clientId) : { ok: false, error: 'malformed-id' }
    }
    case 'spotify.connect':
      return spotifyService.connect()
    case 'spotify.cancel':
      spotifyService.cancel()
      return null
    case 'spotify.disconnect':
      await spotifyService.disconnect()
      return null
    case 'media.status':
      return mediaPort.sessions(AbortSignal.timeout(MEDIA_TIMEOUT_MS + 1000)).then(toMediaStatus, () => ({ failed: true }))
    case 'calendar.setSource':
      patchSettings({ calendars: { ...settings.calendars, source: request.on } })
      if (!request.on) calendars.dispose()
      audit({ action: 'calendar.source', actor: 'user', outcome: 'ok', detail: { on: request.on } })
      return null
    case 'mcp.status':
      return mcp.statuses()
    case 'mcp.reconnect':
      await mcp.sync(settings.mcpServers, true)
      return mcp.statuses()
    // The only places a login can start: the window's own requests (spec 051 BR-3, AC-3.17).
    case 'mcp.login':
      // Not awaited: a login waits up to five minutes for the browser; the row follows the status stream.
      void mcp.login(request.name).catch(() => {})
      return mcp.statuses()
    case 'mcp.logout':
      await mcp.logout(request.name)
      return mcp.statuses()
    case 'mcp.cancelLogin':
      mcp.cancelLogin(request.name)
      return mcp.statuses()
    case 'models.list':
      // Never starts the server: a stopped one answers with an error that says so (AC-4.6)
      if (request.provider === 'ollama') return (await ollama.models(AbortSignal.timeout(15_000))).map((m) => m.name).sort()
      return (await getProvider(request.provider, settings).listModels()).sort()
    case 'images.models':
      return listImageModels(settings, request.provider)
    case 'files.image':
      return imageDataUrl(resolveInWorkspace(store.get(request.threadId).workspace, request.path))
    case 'routines.state':
      return routines.snapshot()
    case 'dream.status':
      return dream?.status() ?? null
    case 'initiative.status':
      return initiatives?.status() ?? null
    case 'recommendation.list':
      return recommendations?.view() ?? null
    case 'recommendation.do':
      return (await recommendations?.do(request.id)) ?? null
    case 'recommendation.stop':
      return recommendations?.stop(request.id) ?? false
    case 'recommendation.answer':
      recommendations?.answer(request.id, request.answer)
      return null
    case 'recommendation.markDone':
      recommendations?.markDone(request.id)
      return null
    case 'recommendation.open':
      recommendations?.setOpenThread(request.threadId)
      return null
    case 'initiative.feedback':
      initiatives?.feedback(request.id, request.answer)
      return null
    case 'initiative.reenable':
      initiatives?.reenable(request.category)
      return null
    case 'initiative.typing':
      initiatives?.typing()
      return null
    case 'followup.list':
      return followups?.list() ?? []
    case 'followup.cancel':
      return followups?.cancel(request.id) ?? false
    case 'search.test':
      return testSearchKey(request.provider, settings.providers[request.provider].apiKey, searchState, settings.language, AbortSignal.timeout(30_000))
    case 'routines.runNow': {
      const routine = settings.routines.find((r) => r.id === request.routineId)
      if (!routine) throw new Error(translate(settings.language, 'error.routineMissing'))
      // Testing a reminder must not use it up: a one-off would count as already fired.
      if (routine.action === 'reminder') {
        deliverReminder(routine)
        return null
      }
      const threadId = routines.run(routine)
      if (threadId) broadcast({ type: 'thread.updated', summary: summarize(store.get(threadId)) })
      return threadId ?? null
    }
    case 'vault.tree':
      return knowledge ? knowledge.tree() : []
    case 'vault.read':
      return activeVault().read(request.path)
    case 'vault.write':
      return activeVault().write(request.path, request.content)
    case 'vault.create':
      return activeVault().create(request.path, request.entry)
    case 'vault.rename':
      return activeVault().rename(request.from, request.to)
    case 'vault.delete':
      return activeVault().delete(request.path)
    case 'vault.search':
      return activeVault().search(request.query, request.limit)
    case 'vault.init':
      await initVault(request.path, settings.language)
      return null
    case 'knowledge.status':
      return knowledge?.status() ?? null
    case 'knowledge.overview':
      return knowledge ? knowledge.overview() : { memories: [], notes: [] }
    case 'knowledge.forget':
      return activeVault().forget(request.text)
    case 'onboarding.writeProfile':
      return writeProfile()
    case 'telegram.status':
      return telegram.currentStatus()
    case 'contacts.inbox':
      return contacts().inbox()
    case 'contacts.inbox.clear':
      contacts().clearInbox()
      return null
    case 'contacts.bindCode':
      return contacts().makeBindCode()
    case 'contacts.invite':
      return contacts().makeInvite(request.name.trim().slice(0, 60))
    case 'contacts.inbox.promote':
      return contacts().fromInbox(request.id, 'promote')
    case 'contacts.inbox.block':
      return contacts().fromInbox(request.id, 'block')
    case 'contacts.requests':
      return contacts().requests()
    case 'contacts.request.answer':
      return contacts().answerRequest(request.id, request.answer)
    case 'whatsapp.status':
      return whatsapp.currentStatus()
    case 'whatsapp.logout':
      await whatsapp.logout()
      return null
    case 'email.test':
      return testAccount(personalView(settings), request.accountId, settings.language, realMailGateway)
    case 'company.snapshot':
      return companies.snapshot(request.companyId)
    case 'company.task.create':
      return companies.createTask(companies.company(request.companyId), { title: request.title, description: request.description, assignee: request.assignee, createdBy: 'user' })
    case 'company.task.comment':
      companies.comment(companies.company(request.companyId), request.taskId, 'user', request.text)
      return null
    case 'company.task.review':
      return companies.review(companies.company(request.companyId), request.taskId, 'user', request.approve, request.comment)
    case 'company.task.move':
      companies.move(companies.company(request.companyId), request.taskId, request.status, 'user')
      return null
    case 'company.task.delete':
      companies.remove(companies.company(request.companyId), request.taskId)
      return null
    case 'company.task.clear':
      return companies.clearColumn(companies.company(request.companyId), request.status)
    case 'company.meeting.create': {
      const { companyId, topic, agenda, participants, chair, at, prepHours } = request
      return companies.createMeeting(companies.company(companyId), { topic, agenda, participants, chair, at, prepHours, createdBy: 'user' })
    }
    case 'company.meeting.start':
      companies.startNow(companies.company(request.companyId), request.meetingId)
      return null
    case 'company.meeting.say':
      companies.say(companies.company(request.companyId), request.meetingId, request.text)
      return null
    case 'company.meeting.end':
      companies.end(companies.company(request.companyId), request.meetingId)
      return null
    case 'company.meeting.cancel':
      companies.cancel(companies.company(request.companyId), request.meetingId)
      return null
    case 'company.simulation.list':
      return simulations.list(request.companyId)
    case 'company.simulation.models':
      return simulations.models().map((row) => ({ provider: row.provider, model: row.model }))
    case 'company.simulation.propose': {
      const proposals = parseProposals(await companies.proposeIdeas(companies.company(request.companyId)))
      if (!proposals) throw new Error(translate(settings.language, 'error.simulationProposals'))
      return proposals
    }
    case 'company.simulation.notes':
      return simulations.notes(companies.company(request.companyId))
    case 'company.simulation.start':
      return simulations.start(companies.company(request.companyId), { idea: request.idea, notes: request.notes, settings: request.settings, model: request.model })
    case 'company.simulation.fact':
      simulations.addFact(request.companyId, request.simulationId, request.text)
      return null
    case 'company.simulation.stop':
      simulations.stop(request.companyId, request.simulationId)
      return null
    case 'company.simulation.delete':
      simulations.delete(request.companyId, request.simulationId)
      return null
    case 'company.simulation.meeting': {
      const company = companies.company(request.companyId)
      return companies.simulationMeeting(company, simulations.get(request.companyId, request.simulationId)).id
    }
    case 'company.whatsapp.status':
      return companyChannels.get(request.companyId)?.currentStatus() ?? { state: 'off' }
    case 'company.whatsapp.logout':
      await companyChannels.get(request.companyId)?.logout()
      return null
    case 'privacy.export': {
      // The dream journal and the memory file of the active vault (spec 033 BR-23); the rest of the vault is the person's.
      const kb = knowledge
      const vaultFiles = kb ? [kb.journalFolder(), kb.memoryFile()].map((path) => join(kb.root, ...path.split('/'))) : []
      const folder = exportPersonalData(dataDir, request.targetDir, new Date(), vaultFiles)
      // The device list (AC-9.5): names and dates, never key material. Read fresh from
      // disk so the export is complete even when remote access is off.
      writeFileSync(join(folder, 'remote-devices.json'), `${JSON.stringify(deviceExportList(await loadRemoteDevices()), null, 2)}\n`)
      // Which transport is selected and whether the relay is on; never an id or a key (spec 027 AC-8.3).
      writeFileSync(join(folder, 'remote-transport.json'), `${JSON.stringify(transportExport(settings.remote), null, 2)}\n`)
      // The calendar registry, never an address (spec 050 AC-6.9).
      writeFileSync(join(folder, 'calendars.json'), `${JSON.stringify(calendarExport(settings.calendars), null, 2)}\n`)
      audit({ action: 'privacy.export', actor: 'user', outcome: 'ok' })
      return folder
    }
    case 'privacy.erase': {
      const threads = store.list()
      for (const thread of threads) {
        runs.get(thread.id)?.abort()
        store.delete(thread.id)
      }
      erasePersonalFiles(inboxDir())
      presence?.clear()
      dream?.clear()
      initiatives?.clear()
      contacts().clear()
      unattendedApprovals?.clear()
      followups?.clear()
      recommendationStore?.clear()
      if (recommendations) broadcast({ type: 'recommendation.panel', view: recommendations.view() })
      await voice.forgetProfile()
      // The browser's saved logins, its persistent session and the «Always allow» list go too (spec 037 AC-4.8).
      await host.request({ action: 'browser.session.erase' }).catch(() => ({ ok: false, message: '' }))
      // Every device revoked as in AC-6.2 (AC-9.4): the person already confirmed, so
      // no second ask. Counts only in the entry, like the thread count.
      const erased = await remote?.erase()
      // The PC leaves the relay and forgets its routing id; the relay keeps nothing, so it is told nothing (spec 027 AC-8.2).
      await eraseRelay({ store: await relayStoreNow(), disconnect: () => remote?.stop() })
      relayController?.setRenamed(false)
      void remote?.sync()
      audit({ action: 'privacy.erase', actor: 'user', outcome: 'ok', detail: { threads: threads.length, devices: erased?.devices ?? 0 } })
      return null
    }
    case 'voice.status':
      return voice.currentStatus()
    case 'voice.trigger':
      voice.trigger()
      return null
    case 'voice.cancel':
      voice.cancel()
      return null
    case 'voice.played':
      voice.played()
      return null
    case 'voice.enroll':
      return voice.enroll(request.samples)
    case 'voice.profile':
      return voice.profileInfo()
    case 'voice.forgetProfile':
      await voice.forgetProfile()
      return null
    case 'voice.testSpeaker':
      return voice.testSpeaker(request.sample)
    case 'voice.say':
      await voice.say(request.text)
      return null
    case 'voice.elevenVoices':
      return voice.elevenVoices()
  }
}

function attachClient(port: MessagePortMain): void {
  clients.add(port)
  port.on('message', (event) => {
    const data = event.data as RequestEnvelope | AudioEnvelope
    if (data?.kind === 'audio') return voice.audio(data.pcm)
    const request = data as RequestEnvelope
    if (request?.kind !== 'request') return
    handle(request)
      .then((result) => port.postMessage({ kind: 'response', reqId: request.reqId, ok: true, result }))
      .catch((error: Error) => port.postMessage({ kind: 'response', reqId: request.reqId, ok: false, error: shownError(error, settings.language) }))
  })
  port.on('close', () => clients.delete(port))
  port.start()
}

process.parentPort.on('message', (event) => {
  const message = event.data as ParentToCoordinator
  switch (message.type) {
    case 'init':
      settings = message.settings
      dataDir = message.dataDir
      catalog = message.catalog
      packaged = message.packaged
      defaultVaultPath = message.defaultVaultPath
      initAudit(dataDir, 'coordinator')
      ollama = new OllamaServer(
        createOllamaDeps({
          dataDir,
          settings: () => settings,
          patchSettings: (patch) => patchSettings(patch),
          host,
          emit: (event) => broadcast(event),
          secrets: () => Object.values(settings.providers).flatMap((p) => ('apiKey' in p && typeof p.apiKey === 'string' ? [p.apiKey] : []))
        })
      )
      ollama.reconcile()
      useLocalServer(ollama)
      // The tools are offered only while a login is stored (spec 046 AC-3.9); the service keeps it current after this.
      void spotifyAuth.account().then((account) => void (spotifyConnected = !!account)).catch(() => {})
      protectFolder(join(dataDir, 'skills'))
      searchSpend = new SearchSpendStore(join(dataDir, 'search-spend.json'))
      attachments = new AttachmentStore(inboxDir(), { opened: (id, at) => store.markOpened(id, at), log: attachmentLog(audit) })
      store = new ThreadStore(message.dataDir, () => settings.language, (id) => attachments.deleteForThread(id))
      attachmentService = new AttachmentService({ store: attachments, threads: store, settings: () => settings, host })
      routines = new RoutineRunner(
        message.dataDir,
        () => settings.routines,
        launchRoutine,
        (state) => broadcast({ type: 'routines.state', state }),
        () => settings.language
      )
      routines.start()
      dream = createDream()
      dream.start()
      {
        const landing = dream.desktopLanding()
        if (landing) toParent({ type: 'landing', threadId: landing })
      }
      initiatives = createInitiatives()
      initiativeSources = new InitiativeSources({ offer: (candidate) => initiatives?.offer(candidate) ?? Promise.resolve(), settings: () => settings, now: () => new Date(), id: () => crypto.randomUUID() })
      // Deferred lines wait for the person to be free (spec 035 AC-3.4).
      setInterval(() => void initiatives?.tick(), 30_000).unref()
      if (initiativeStore) {
        unattendedApprovals = new UnattendedApprovals({
          onEvent: quiet.onEvent(onEvent),
          // A run no person started in that conversation; the Telegram conversation keeps 004's behaviour (AC-5.3).
          isUnattended: (threadId) => (runs.has(threadId) && !personRuns.has(threadId) && threadId !== settings.telegram.threadId && !recommendations?.isDoThread(threadId)) || (recommendations?.isUnattended(threadId) ?? false),
          enabled: () => (settings.initiatives.enabled && settings.initiatives.sources.approvals) || (recommendations?.hasRunning() ?? false),
          broker: approvals,
          telegram: {
            available: () => settings.telegram.enabled && settings.telegram.chatId !== null && telegram.currentStatus().state === 'online',
            send: (approval) => telegram.sendApproval(approval),
            expire: (chatId, messageId) => telegram.expireMessage(chatId, messageId)
          },
          store: initiativeStore,
          offer: (candidate) => initiatives?.offer(candidate) ?? Promise.resolve(),
          language: () => settings.language,
          now: () => Date.now(),
          id: () => crypto.randomUUID(),
          log: (line) => console.warn(line)
        })
        unattendedApprovals.watch()
        // On boot and every minute (spec 035 AC-5.2, AC-5.4).
        void unattendedApprovals.sweep()
        setInterval(() => void unattendedApprovals?.sweep(), 60_000).unref()
      }
      followups = createFollowups()
      recommendations = createRecommendations()
      // A Do run cannot have survived the restart (spec 057 AC-6.9).
      recommendations.sweepStart()
      // Due checks run one at a time; a check never rejects (spec 035 AC-8.4).
      setInterval(() => void followups?.check(), 30_000).unref()
      presence = new PresenceService({
        file: join(dataDir, 'presence.json'),
        now: () => new Date(),
        thresholdMs: presenceThreshold(packaged, process.env),
        consumers: () => [...(dream ? [dream] : []), ...(initiatives ? [initiatives] : [])],
        log: (line) => console.warn(line)
      })
      presence.consumersChanged()
      applyRetention()
      setInterval(applyRetention, 12 * 3_600_000).unref()
      scheduleSweep(sweepAttachments)
      void mcp.sync(settings.mcpServers)
      void syncVault()
      void telegram.sync()
      voice = createVoice()
      voice.sync()
      whatsapp = createWhatsApp()
      void whatsapp.sync()
      companies = createCompanies()
      simulations = createSimulations()
      companies.start()
      syncCompanyChannels()
      home = createHome()
      home.start()
      void createRemote()
        .then((channel) => {
          remote = channel
          return remote.sync()
        })
        .catch((error: Error) => console.error(`[remote] boot failed: ${error.message}`))
      break
    case 'settings':
      settings = message.settings
      if (!settings.recommendations.enabled) stopRecommendationPass?.()
      // The panel says "off" from these settings, so it is told again when they change.
      if (recommendations) broadcast({ type: 'recommendation.panel', view: recommendations.view() })
      dream?.settingsChanged()
      presence?.consumersChanged()
      applyRetention()
      void mcp.sync(settings.mcpServers)
      void syncVault()
      void telegram.sync()
      voice.sync()
      void whatsapp.sync()
      syncCompanyChannels()
      void home.sync()
      {
        // With the relay selected Tailscale is left alone (spec 027 AC-1.10), except to take down the Serve entry it left behind.
        const change = planTransportChange({ transport: settings.remote.transport, available: relayAvailable({ domain: relayDomain(), packaged }), enabled: settings.remote.enabled, active: activeTransport })
        relayController?.select(change.use === 'relay')
        if (change.monitor) tailscaleMonitor?.start()
        else {
          tailscaleMonitor?.stop()
          if (change.unserve) void tailscaleController?.unserve()
        }
        if (change.restart) {
          // A new transport means stopping the old one first: the channel keeps the one it started with.
          activeTransport = change.use
          void Promise.resolve(remote?.stop()).then(() => remote?.sync())
        } else void remote?.sync()
      }
      break
    case 'voice.trigger':
      voice.trigger()
      break
    case 'run.stop':
      runs.get(message.threadId)?.abort()
      break
    case 'activity':
      // Ignored (and forgotten) while the master switch is off: nothing is read for an engine that is not running.
      desktopActivity = settings?.initiatives.enabled ? { locked: message.locked === true, idleSec: Number(message.idleSec), at: Date.now() } : undefined
      break
    case 'presence':
      // Sleep interrupts a running dream; the resume is a catch-up moment (spec 033 AC-4.4, AC-2.2).
      if (presence?.receive(message.event) === 'resume') {
        dream?.resumed().catch((error: unknown) => console.error(`[dream] the resume check failed: ${error instanceof Error ? error.name : 'error'}`))
        // One overdue check per follow-up, not one per missed interval (spec 035 AC-8.11).
        void followups?.resumed()
      }
      break
    case 'landing.used':
      dream?.landingUsed(message.threadId)
      break
    case 'input.answered':
      inputs.answerFromDesktop(message.requestId, message.outcome)
      break
    case 'home.secret':
      home?.flowSecrets.put(message.requestId, message.value)
      break
    case 'home.connect':
      void home
        .handle({ method: 'home.connectExternal', url: message.url, token: message.token })
        .then(() => true, () => false)
        .then((ok) => toParent({ type: 'home.connected', reqId: message.reqId, ok }))
      break
    case 'client':
      attachClient(event.ports[0])
      break
    case 'host.result':
      hostWaiters.get(message.reqId)?.({ ok: message.ok, message: message.message })
      hostWaiters.delete(message.reqId)
      break
  }
})

const shutdown = (): void => {
  routines?.stop()
  for (const controller of runs.values()) controller.abort()
  store?.flushAll()
  void Promise.all([
    mcp.closeAll(),
    knowledge?.close(),
    embedder?.close(),
    telegram.stop(),
    voice?.close(),
    home?.stop(),
    ollama?.shutdown(),
    tailscaleController?.unserve(),
    remote?.stop()
  ]).finally(() => process.exit(0))
}
process.on('SIGTERM', shutdown)
process.on('exit', () => store?.flushAll())
