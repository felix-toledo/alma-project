// Types shared by the main process, the coordinator utility process and the renderer.
import type { InboxView, OwnerRequestView } from './contacts/view'
import type { InputKind, InputLabel, InputOutcome } from './input/request'
import type { Language } from './i18n/language'
import type { SimModel, SimSettings, Simulation } from './simulation'
import type { OnboardingSettings } from './onboarding/settings'
import type { MailAccount, PublicMailAccount } from './mail/accounts'
export type { Language }
import type { MessageKey } from './i18n/messages'
import type { ChangeView, SettingsChangeInput } from './settings-change'
import type { UiPrefsPatch } from './settings-registry'
import type { CatalogEntry } from './mcp-catalog'
import type { CompanyProposalView } from './companyAuthoring'
import type { MessageAttachment } from './attach/compose'
import type { RefusalReason } from './attach/rules'
import type { PresenceEvent } from './presence'
import type { ChatSettings } from './chat/toolActivity'
import type { BrowserActionRequest, BrowserHostRequest, BrowserRun } from './browser/host'
import type { BrowserSettings } from './browser/settings'
import type { BrowserSubmitView } from './browser/submit'
import type { CalendarSettings } from './calendar/settings'
import type { SpotifySettings } from './spotify/settings'
import type { OllamaSettings } from './ollama/settings'
import type { PullEvent } from './ollama/progress'
import type { OllamaStatus } from './ollama/status'
import type { OllamaConfirmRequest, OllamaRequest } from './ollama/types'
import type { CalendarColor } from './calendar/types'
import type { CalendarCardView } from './calendar/google/card'
import type { GoogleAccess } from './calendar/google/types'
import type { DreamSettings, DreamStatusView } from './dream/settings'
import type { FailureKind, KeyedProvider } from './search/rules'
import type { SearchSettings } from './search/settings'
import type { GlobalInstructions } from './instructions'
import type { SkillChange, SkillView } from './skills'
import type { FollowupView } from './followup/tool'
import type { Answer as InitiativeAnswer } from './initiative/feedback'
import type { InitiativeSettings } from './initiative/settings'
import type { DoActCard } from './recommendation/browser'
import type { PanelView } from './recommendation/panel'
import type { RecommendationAnswer } from './recommendation/answer'
import type { RecommendationSettings } from './recommendation/settings'
import type { ContactsSettings } from './contacts/settings'
import type { InitiativeStatusView } from './initiative/status'
import type { FlowStep,HomeEngineStatus, HomePlan, HomeSettings, HomeSnapshot, JudgmentRule, CameraWatch, HomeAutomation } from './home'

export type ProviderId = 'anthropic' | 'xai' | 'deepseek' | 'vercel' | 'meta' | 'ollama'

/** The providers that are a cloud service: they need a key, and every list that is not an agent's own choice takes this type (spec 061 AC-4.9). */
export type CloudProviderId = Exclude<ProviderId, 'ollama'>

/** The four approval modes of the approval-mode switcher. */
export type ApprovalMode = 'needs-approval' | 'auto-review' | 'always-allow' | 'blocked'

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface AgentProfile {
  id: string
  name: string
  /** Tells the user and other agents when to use this agent (shown to the delegating agent). */
  description: string
  systemPrompt: string
  provider: ProviderId
  model: string
  effort: Effort
  /** Built-in tool names this agent may use. */
  tools: string[]
  allowMcp: boolean
  /** Whether this agent may delegate work to other agents with `delegate_task`. */
  canDelegate: boolean
  /** Set for agents that work in a company: they only see its vault, its accounts and their part of the org chart. */
  companyId?: string
  /** Tools this agent runs without asking, whatever the approval mode. Publishing always asks. */
  autoApproveTools?: string[]
  /** Spec 056: the skills this agent may use; undefined = every enabled skill. Names stay even when the skill is gone. */
  skills?: string[]
}

export type ImageProviderId = 'xai' | 'openai' | 'meta'

/** The provider and model that look at pictures (spec 038); '' = not set, an empty model = "the newest that can see". */
export interface VisionChoice {
  provider: CloudProviderId | ''
  model: string
}

export type RoutineSchedule =
  | { kind: 'daily'; time: string; /** 0 = Sunday … 6 = Saturday; empty = every day */ days: number[] }
  | { kind: 'interval'; minutes: number }
  /** Fires once at this moment (epoch ms); if the app was closed then, as soon as it opens. */
  | { kind: 'once'; at: number }

/** A task an agent runs on its own on a schedule, or a plain reminder. */
export interface Routine {
  id: string
  name: string
  agentId: string
  workspace: string
  /** For a task: what the agent is told to do. For a reminder: the message shown to the user. */
  prompt: string
  schedule: RoutineSchedule
  enabled: boolean
  createdAt: number
  /** 'reminder' only notifies (no agent, no tokens). Missing = 'task' (routines saved before reminders existed). */
  action?: 'task' | 'reminder'
}

export interface RoutineState {
  lastRunAt?: number
  lastThreadId?: string
  running?: boolean
}

export type McpServerConfig = (
  | {
      type: 'stdio'
      command: string
      args?: string[]
      env?: Record<string, string>
      cwd?: string
      enabled: boolean
    }
  | {
      type: 'http'
      url: string
      headers?: Record<string, string>
      /** The person's own OAuth app, for services that refuse dynamic registration (spec 051 AC-6.1). The secret is sealed on disk. */
      clientId?: string
      clientSecret?: string
      enabled: boolean
    }
) & {
  /** Only expose these tool names to agents; empty or missing = all. Large servers (hundreds of tools) need this. */
  tools?: string[]
}

/** What the chat card shows of an MCP server an agent proposes (spec 052): names and addresses, never a value. */
export interface McpServerView {
  name: string
  kind: 'stdio' | 'http'
  commandLine?: string
  url?: string
  headerNames: string[]
  envKeys: string[]
  tools: string[]
  npx?: { pkg: string; version: string }
  replaces?: McpServerView
  /** The proposal is the bundled catalog's own entry (spec 056 AC-5.11). */
  fromCatalog?: true
  keptValueNames: string[]
  removedValueNames: string[]
}

export interface ProviderSecrets {
  anthropic: { apiKey: string }
  xai: { apiKey: string; baseUrl: string }
  deepseek: { apiKey: string }
  /** Vercel AI Gateway: one key, models from many labs (`anthropic/claude-sonnet-4.5`, `openai/gpt-5`…). */
  vercel: { apiKey: string }
  /** Meta Model API: Muse Spark/Wonder (text), Muse Image (images) and Muse Voice Transcribe (speech to text) with a single key. */
  meta: { apiKey: string }
  /** Only used for image generation (and optionally speech-to-text). */
  openai: { apiKey: string }
  /** The Telegram bot token from @BotFather (stored encrypted like the API keys). */
  telegram: { apiKey: string }
  /** Text-to-speech voices for the voice assistant. */
  elevenlabs: { apiKey: string }
  /** Web search keys (spec 044), tried in this order before the keyless engines. Sealed like the others; the renderer only learns that one exists. */
  tavily: { apiKey: string }
  brave: { apiKey: string }
}

export type WakeWord = 'hola_alma'
export type TtsEngine = 'kokoro' | 'windows' | 'elevenlabs'

export interface VoiceSettings {
  enabled: boolean
  /** Always-on listening for this phrase; 'off' = only the hotkey. */
  wakeWord: WakeWord | 'off'
  wakeThreshold: number
  /** Electron accelerator, e.g. "Control+Alt+Space"; empty = none. */
  hotkey: string
  /** MediaDeviceInfo.deviceId; empty = the system default microphone. */
  micDeviceId: string
  /** Only answer the enrolled voice when woken by the wake word (the hotkey always works). */
  verifySpeaker: boolean
  speakerThreshold: number
  stt: 'local' | 'openai' | 'meta'
  sttModel: 'whisper-base' | 'whisper-small'
  tts: TtsEngine
  kokoroVoice: string
  /** SpeechSynthesisVoice.name; empty = the first Spanish voice. */
  windowsVoice: string
  elevenVoiceId: string
  elevenModel: 'eleven_multilingual_v2' | 'eleven_flash_v2_5'
  /** Milliseconds between the transcript and sending it to the model, during which it can still be cancelled; 0 = none. */
  sendDelayMs: number
  agentId: string
  /** The conversation voice requests go to; a new one starts after an hour of silence. */
  threadId: string | null
}

export type VoiceState = 'off' | 'loading' | 'listening' | 'recording' | 'transcribing' | 'thinking' | 'speaking' | 'error'

export interface VoiceStatus {
  state: VoiceState
  /** What the user said / what Alma answers, for the on-screen overlay. */
  transcript?: string
  answer?: string
  /** Model download or error details. */
  detail?: string
  /** Recording a follow-up in an ongoing conversation (no chime: the user is already talking with Alma). */
  followUp?: boolean
}

/** Audio for the renderer to play: PCM from Kokoro, encoded bytes from ElevenLabs, or text for the OS voices. */
export type VoicePlayback =
  | { kind: 'pcm'; samples: Float32Array; sampleRate: number }
  | { kind: 'encoded'; data: ArrayBuffer; mime: string }
  | { kind: 'system'; text: string; voice: string; /** The language of the text: the window picks a system voice that speaks it. */ language?: Language }

export interface TelegramSettings {
  enabled: boolean
  /** Telegram usernames (without @) allowed to talk to the bot until a chat is bound. */
  allowedUsers: string[]
  /** Agent that answers Telegram messages. */
  agentId: string
  /** The private chat bound on first contact; only it can talk to the bot afterwards. */
  chatId: number | null
  /** The owner's numeric Telegram id, stored with `chatId` at bind; set by the coordinator only, never by the window (spec 043 AC-1.2). */
  ownerUserId: number | null
  /** The Alma conversation Telegram messages go to; /nuevo starts another. */
  threadId: string | null
}

/** A company's mailbox over IMAP (read) and SMTP (send); its password lives in companySecrets. The person's own accounts are in shared/mail. */
export interface EmailSettings {
  address: string
  imapHost: string
  imapPort: number
  smtpHost: string
  smtpPort: number
}

export interface WhatsAppSettings {
  enabled: boolean
  /** Agent that answers the user's "Mensajes para mí" chat. */
  agentId: string
  /** The Alma conversation WhatsApp messages go to; /nuevo starts another. */
  threadId: string | null
}

/** What a paired phone may do: chat, answer approvals, control the house, see camera stills (spec 026), read notes and conversations (spec 028). */
export type RemoteScope = 'chat' | 'approve' | 'home' | 'cameras' | 'vault' | 'history'

/** Remote access from the person's own phone over Tailscale (spec 026). Off by default; scopes are global. */
export interface RemoteSettings {
  enabled: boolean
  /** How phones reach the PC: Tailscale (the default) or Alma's relay (spec 027). The test transport is not a setting (AC-3.7). */
  transport: 'tailscale' | 'relay'
  scopes: Record<RemoteScope, boolean>
  /** The locks-and-alarms sub-switch under home automation. */
  sensitive: boolean
  /** The continue-conversations sub-switch under History (spec 028 BR-18); off at every turn-on. */
  continueHistory: boolean
  /** The send-files sub-switch under Chat (spec 031 BR-2); off at every turn-on and whenever Chat is off. */
  sendFiles: boolean
  /** Camera entity ids the phone may see (allow-list, persists across turn-ons). */
  cameras: string[]
  /** Vault-relative folders the Notes scope never reaches (spec 028 BR-14); kept across turn-ons. */
  vaultExcluded: string[]
  /** Agent that answers the remote thread. */
  agentId: string
}

/** Why the remote channel is not serving (spec 026 AC-2.4): exactly one cause, never generic. */
export type RemoteFailure = 'noInternet' | 'tailscaleDown' | 'httpsOff' | 'listener' | 'phoneSilent' | 'portTaken' | 'serveBusy'

/** Why the relay is not serving (spec 027 BR-30): the closed list; a phone's failed handshake is an audited failure, never one of these. */
export type RelayFailure = 'relayUnreachable' | 'relayRefused' | 'relayFull' | 'relayVersion' | 'relayGone'

/** Why the relay check failed (spec 027 AC-7.3): exactly one. */
export type RelayTestCause = 'noInternet' | RelayFailure | 'phoneSilent'
export type RelayTestResult = { ok: true } | { ok: false; cause: RelayTestCause }

/** What the Remote access tab shows about the channel. */
export interface RemoteStatus {
  state: 'off' | 'connecting' | 'online' | 'error'
  address?: string
  failure?: RemoteFailure
  /** The relay's own cause (spec 027), kept apart from `failure` so the channel's typed cause table does not change. */
  relayFailure?: RelayFailure
  /** The relay address changed since phones paired through it (spec 027 AC-4.8). */
  relayRenamed?: boolean
  /** This build offers no relay (a packaged app whose relay domain is still the placeholder, spec 027 AC-6.7): the tab does not show the choice. */
  relayHidden?: boolean
  detail?: string
  keyExpiresInDays?: number
  renamed?: boolean
}

/** The slice of Tailscale state the PC wizard needs (T36; adapted from the T29 detection). */
export interface WizardTailscale {
  state: 'missing' | 'disconnected' | 'connected'
  https: boolean
  serving: boolean
}

/** Starting a pairing from the window (T15/T38): the reasons the tab can show. */
export type PairStartResult = { ok: true } | { ok: false; reason: 'off' | 'busy' | 'locked' | 'limit' | 'no-host' }
/** Approving a pairing from the window (T15/T38). */
export type PairApproveResult =
  | { ok: true; deviceId: string }
  | { ok: false; reason: 'invalid' | 'denied' | 'mismatch' | 'locked' | 'expired' | 'limit' }

/** One row of the remote activity list (T27): newest first, names resolved. */
export interface ActivityEntry {
  ts: string
  /** The device name, or its id when deleted (AC-7.6); empty when no device took part. */
  device: string
  action: string
  outcome: string
}

/** The wizard connection test (T30): Tailscale presence plus the channel status. */
export interface RemoteDetect {
  tailscale: WizardTailscale
  status: RemoteStatus
}

/** One row of the paired-device list (plan 3); dormancy is global, mapped per row. */
export interface DeviceView {
  id: string
  name: string
  pairedAt: number
  lastSeen: number | null
  dormant: boolean
}

export type { ApprovalView } from './remote/api'

/** What the pairing wizard shows (plan 3); null clears it. */
export interface PairingView {
  stage: 'offer' | 'request' | 'locked'
  qrDataUrl?: string
  expiresAt?: number
  code?: string
  lockedUntil?: number
}

export interface WhatsAppStatus {
  state: 'off' | 'connecting' | 'qr' | 'online' | 'error'
  /** QR to scan from WhatsApp → Dispositivos vinculados, as a data URL. */
  qr?: string
  /** The linked phone number once online. */
  number?: string
  error?: string
}

/** Spec 056: the skills bookkeeping. On/off lives here, never in SKILL.md; absent = off. */
export interface SkillsSettings {
  enabled: Record<string, boolean>
  starters: Record<string, { installedHash: string } | { deleted: true }>
  seeded: boolean
  /** Names saved through an import, so the tab can show their origin. */
  imported?: string[]
}

export interface Settings {
  /** The app language, always resolved: what the person chose, or else the system language (spec 025). */
  language: Language
  home: HomeSettings
  providers: ProviderSecrets
  defaultAgentId: string
  agents: AgentProfile[]
  approvalMode: ApprovalMode
  autoReview: { provider: CloudProviderId; model: string; instructions: string }
  /** Tool names that skip approval ("Siempre permitir"). */
  alwaysAllowTools: string[]
  mcpServers: Record<string, McpServerConfig>
  defaultWorkspace: string
  /** Empty model = pick the newest image model the account lists. */
  images: { provider: ImageProviderId; model: string; vision: VisionChoice }
  /** Test mode fills in the post but never clicks "Compartir". */
  instagram: { testMode: boolean }
  routines: Routine[]
  background: { runInTray: boolean; launchAtLogin: boolean }
  /** Conversations untouched for this many days are deleted; 0 keeps them. */
  privacy: { threadRetentionDays: number }
  /** Providers the person was already told receive attached content (spec 030 AC-3.1). */
  attachments: { noticeAcknowledged: CloudProviderId[] }
  /** What the chat draws of the tools Alma uses (spec 040). */
  chat: ChatSettings
  /** The nightly dream (spec 033): on by default (owner), with a nightly cost cap in USD. */
  dream: DreamSettings
  /** Alma's own browser (spec 036): the switch (on by default), the person's blocked sites and the always-allowed ones. */
  browser: BrowserSettings
  /** Web search (spec 044): provider-native search switch and its monthly cap. */
  search: SearchSettings
  /** Alma's initiatives (spec 035): off by default, with sources, channels, quiet hours and caps. */
  initiatives: InitiativeSettings
  /** Recommended tasks (spec 057): off by default; only the person edits it, never a chat. */
  recommendations: RecommendationSettings
  /** The calendar registry (spec 050): no address in it, those are sealed in the credential store. */
  calendars: CalendarSettings
  /** The person's own Spotify app (spec 046): only the client id; tokens are sealed in the credential store. Only the coordinator writes it. */
  spotify: SpotifySettings
  /** The local model server (spec 061): whether it is installed and the chosen default model. Only the coordinator writes it. */
  ollama: OllamaSettings
  /** Trusted contacts per number (spec 043); a chat never edits it. */
  contacts: ContactsSettings
  /** First-run onboarding progress (spec 042): screen ids and non-secret answers only. */
  onboarding: OnboardingSettings
  /** Vault folders the user opened (absolute paths). */
  vaults: string[]
  /** The vault every conversation draws knowledge from; empty = none. */
  activeVault: string
  telegram: TelegramSettings
  voice: VoiceSettings
  whatsapp: WhatsAppSettings
  remote: RemoteSettings
  /** The person's two global instruction fields (spec 056). */
  instructions: GlobalInstructions
  skills: SkillsSettings
  /** Which saved servers came from the bundled MCP catalog (spec 056 P-9). */
  catalog: { active: Record<string, { server: string }> }
  companies: Company[]
  /** Company mailbox passwords by company id, encrypted at rest like the API keys; never sent to the window. */
  companySecrets: Record<string, string>
  /** The person's mail accounts, oldest first (spec 049); a company's own mailbox is not one of them. */
  mailAccounts: MailAccount[]
  /** Id of the default account; empty only when there is none. */
  mailDefaultId: string
  /** Account passwords by account id, opened in memory and sealed on disk; never sent to the window. */
  mailSecrets: Record<string, string>
  /** One-time migration marker: the old single mailbox moved into the list (spec 049 BR-8). */
  mailMigrated?: boolean
  /** One-time migration marker: saved agents got the Office tools. */
  officeToolsAdded?: boolean
  /** The default Multimedia agent was added once to a settings file saved before it existed. */
  multimediaAdded?: boolean
  /** One-time migration marker: the default agents, auto-review and images moved to Meta (spec 024). */
  metaDefaultApplied?: boolean
  /** One-time migration marker: `home.visionProvider`/`visionModel` were copied into `images.vision` (spec 038). */
  visionMigrated?: boolean
}

// ---------------------------------------------------------------------------
// Companies: teams of agents running a business, each with its own vault and accounts

/** A position in the org chart. Its agent is the AgentProfile with the same id (companyId set). */
export interface CompanyMember {
  id: string
  /** The position: "Community manager", "Analista de datos". */
  title: string
  /** Member id of the boss; null = reports to the user (the board). */
  reportsTo: string | null
  /** Dotted lines: peers it may ask for help (ask_colleague), besides its boss and its reports. */
  collaborates: string[]
  /** Monthly cap in USD for this agent; 0 = only the company's cap applies. */
  budgetUsd: number
}

export interface Company {
  id: string
  name: string
  /** What the company does and for whom: every member reads it. */
  mission: string
  /** Current goals, one per line. */
  goals: string
  /** The company's own vault (absolute folder); documents agents make are saved there too. */
  vault: string
  color: string
  /** Monthly cap in USD for the whole company; 0 = no cap. */
  budgetUsd: number
  members: CompanyMember[]
  /** Its own mailbox; empty address = use the user's. The password is stored encrypted (companySecrets). */
  email: EmailSettings
  /** Its own WhatsApp number, linked by QR (answered by the top of the org chart). */
  whatsapp: boolean
  createdAt: number
  /** Spec 079: a rehearsal. Members carry on with marked example data and nothing leaves Alma. */
  testMode?: boolean
}

export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done' | 'blocked'

/** Who wrote or did something in a company: a member id, the user (the board), or the system. */
export type CompanyActor = string | 'user' | 'system'

export interface TaskComment {
  author: CompanyActor
  text: string
  at: number
}

export interface CompanyTask {
  id: string
  companyId: string
  title: string
  description: string
  /** Member id, or 'user' when it's waiting on the user. */
  assignee: string
  createdBy: CompanyActor
  status: TaskStatus
  createdAt: number
  updatedAt: number
  due?: string
  /** What the assignee delivered. */
  result?: string
  comments: TaskComment[]
  /** Times it came back from review. */
  revisions: number
  /** The conversation where the assignee worked on it. */
  threadId?: string
  /** A meeting that produced it. */
  meetingId?: string
  /** Spec 079: born while the company was in test mode. */
  test?: true
}

export interface MeetingTurn {
  speaker: CompanyActor
  text: string
  at: number
}

export interface Meeting {
  id: string
  companyId: string
  topic: string
  agenda: string[]
  participants: string[]
  /** Runs the meeting: opens, gives the floor, closes and writes the minutes. */
  chair: string
  /** Scheduled start (epoch ms). */
  at: number
  /** Hours before the start when each participant prepares (one run each, with tools). */
  prepHours: number
  status: 'scheduled' | 'preparing' | 'live' | 'done' | 'cancelled'
  /** What each participant prepared to say. */
  prep: Record<string, string>
  transcript: MeetingTurn[]
  /** Vault path of the minutes. */
  minutesPath?: string
  decisions?: string[]
  createdBy: CompanyActor
  /** Spec 076 US-6: the simulation this meeting discusses and its idea; the minutes add the adjusted idea. */
  simulationId?: string
  simulationIdea?: string
  revisedIdea?: string
}

export interface CompanyActivity {
  at: number
  actor: CompanyActor
  text: string
  taskId?: string
  meetingId?: string
}

/** Spend this month (estimated from token usage). */
export interface CompanySpend {
  month: string
  totalUsd: number
  byMember: Record<string, number>
}

export interface CompanySnapshot {
  tasks: CompanyTask[]
  meetings: Meeting[]
  activity: CompanyActivity[]
  spend: CompanySpend
  /** Members working right now (a task, a meeting prep, a chat). */
  working: string[]
}

/** Settings as the renderer sees them: API keys are never sent back, only whether one is stored. */
export interface PublicSettings extends Omit<Settings, 'providers' | 'companySecrets' | 'mailAccounts' | 'mailSecrets'> {
  /** The mail accounts with whether each has a password, never the password (spec 049 AC-7.2). */
  mailAccounts: PublicMailAccount[]
  /** Which companies have a mailbox password stored. */
  companyPasswords: Record<string, boolean>
  providers: {
    anthropic: { hasKey: boolean; fromEnv: boolean }
    xai: { hasKey: boolean; fromEnv: boolean; baseUrl: string }
    deepseek: { hasKey: boolean; fromEnv: boolean }
    vercel: { hasKey: boolean; fromEnv: boolean }
    meta: { hasKey: boolean; fromEnv: boolean }
    openai: { hasKey: boolean; fromEnv: boolean }
    telegram: { hasKey: boolean; fromEnv: boolean }
    elevenlabs: { hasKey: boolean; fromEnv: boolean }
    tavily: { hasKey: boolean; fromEnv: boolean }
    brave: { hasKey: boolean; fromEnv: boolean }
  }
}

export interface TelegramStatus {
  state: 'off' | 'connecting' | 'online' | 'error'
  /** The bot's @username once connected. */
  username?: string
  error?: string
}

export type SecretProviderId = keyof ProviderSecrets

/** What "Probar" shows: a pass, or why not (`kind` is missing when no key is saved). */
export interface SearchTestResult {
  ok: boolean
  kind?: FailureKind
}

export interface InstagramStatus {
  connected: boolean
}

/** Everything the "Reglas" panel shows: HA automations plus Alma's own rules and camera watches. */
export interface HomeRulesView {
  automations: HomeAutomation[]
  judgment: JudgmentRule[]
  watches: CameraWatch[]
}

// ---------------------------------------------------------------------------
// Conversation model (provider-neutral)

/** Text Alma wrote for a tool result or error: a dictionary key, so a card can show it in the language of the moment. */
export interface ToolText {
  key: MessageKey
  params?: Record<string, string | number>
}

export type Block =
  | { type: 'text'; text: string }
  /** A picture for the model (vision): base64 data without the data: prefix. */
  | { type: 'image'; mediaType: string; data: string }
  | { type: 'thinking'; thinking: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  /** `content` is what the model read (English); `i18n` is the same text as a key for display, absent in older threads. */
  | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean; i18n?: ToolText }

export interface Usage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: Block[]
  ts: number
  /** Provider and model that produced an assistant message. */
  provider?: ProviderId
  model?: string
  /**
   * Provider-native assistant content, replayed unchanged on the next request to the same provider.
   * Claude needs its thinking blocks (with signatures) back exactly as returned.
   */
  raw?: unknown
  usage?: Usage
  /** Set when the model stopped for a reason the user should see (refusal, truncation). */
  notice?: string
  /** What the person attached to this user message (spec 030 BR-21); the store holds the files. */
  attachments?: MessageAttachment[]
  /** Set when Alma wrote this on its own initiative (spec 035): the footer shows why and the three answers. `why` is the reason, in the language it was written. */
  initiative?: { id: string; category: string; why: string; notable?: boolean; answered?: InitiativeAnswer }
  /** Set on a line the initiative engine wrote on its own: later turns read it as data, not as Alma's own words (spec 035 plan §12). */
  automatic?: boolean
}

export type ToolStatus = 'pending-approval' | 'reviewing' | 'running' | 'done' | 'denied' | 'error'

export interface ToolState {
  status: ToolStatus
  /** Why it was approved, flagged or denied (auto-review verdict, approval mode, user). */
  note?: string
}

export interface SubagentRun {
  id: string
  agentId: string
  agentName: string
  title: string
  task: string
  status: 'running' | 'done' | 'error' | 'cancelled'
  startedAt: number
  endedAt?: number
  messages: ChatMessage[]
}

/** Where a channel thread happens besides the app; shown as an icon in the sidebar. */
export type ThreadChannel = 'telegram' | 'voice' | 'whatsapp' | 'company' | 'remote'

export interface Thread {
  id: string
  title: string
  agentId: string
  /** Who answers in this conversation, over the agent's own provider and model. */
  model?: ModelChoice
  workspace: string
  /** 'company': a task, review or meeting prep an agent of a company worked on by itself. */
  channel?: ThreadChannel
  /** The company a conversation belongs to when its agent alone does not say so (a company's WhatsApp chat). */
  companyId?: string
  /** A trusted contact's own conversation (spec 043): the dream skips it and the owner's agents never read it. */
  contact?: { space: string }
  createdAt: number
  updatedAt: number
  /** When the conversation was last opened (spec 030 BR-16); the attachment sweep counts 30 days from here. Never moves `updatedAt`. */
  lastOpenedAt?: number
  messages: ChatMessage[]
  /** Keyed by the `delegate_task` tool_use id that started the run. */
  subagents: Record<string, SubagentRun>
  toolStates: Record<string, ToolState>
}

export interface ModelChoice {
  provider: ProviderId
  model: string
}

export type ThreadSummary = Pick<Thread, 'id' | 'title' | 'agentId' | 'model' | 'workspace' | 'updatedAt' | 'channel'>

export type McpLoginReason = 'cancelled' | 'denied' | 'timed-out' | 'expired' | 'registration-rejected' | 'browser-failed' | 'port-busy'

export interface McpLoginView {
  /** A login is waiting for the browser (spec 051 AC-3.2). */
  waiting: boolean
  /** Why the last attempt ended; drives the plain message. */
  reason?: McpLoginReason
  /** "Log in again" instead of "Log in" (AC-5.2). */
  hadLogin: boolean
  /** Credentials are stored: shows "Log out". */
  loggedIn: boolean
  /** The service refused registration: opens the advanced fold (AC-6.2). */
  needsOwnApp: boolean
  /** The fixed own-app address, set when a client id exists or `needsOwnApp` (AC-6.3). */
  redirectUrl?: string
}

export interface McpServerStatus {
  name: string
  state: 'disabled' | 'connecting' | 'connected' | 'error' | 'needs-login'
  error?: string
  tools: { name: string; description?: string }[]
  /** Only for http servers. */
  login?: McpLoginView
}

// ---------------------------------------------------------------------------
// Vault and knowledge

/** A file or folder in the vault. Paths are vault-relative with forward slashes. */
export interface VaultEntry {
  path: string
  kind: 'file' | 'folder'
  size: number
  mtime: number
}

export interface SearchHit {
  path: string
  /** Heading path of the matching chunk, e.g. "Proyecto › Ideas". */
  heading: string
  snippet: string
  line: number
  /** Fused rank score (RRF); only comparable within one search. */
  score: number
  /** Cosine similarity, when the semantic index took part. */
  similarity?: number
}

export type EmbedderState = 'idle' | 'downloading' | 'loading' | 'ready' | 'error'

export interface KnowledgeStatus {
  vault: string
  scanning: boolean
  files: number
  chunks: number
  /** Chunks still waiting for an embedding. */
  pending: number
  model: { state: EmbedderState; progress?: number; error?: string }
}

export interface KnowledgeOverview {
  /** One line each, from the memory file. */
  memories: string[]
  /** The vault path of the memory file (`Alma/Recuerdos.md` or `Alma/Memories.md`). */
  memoryFile: string
  /** Notes Alma wrote in its knowledge folder, newest first. */
  notes: { path: string; title: string; mtime: number }[]
}

export interface PendingApproval {
  approvalId: string
  threadId: string
  subagentId?: string
  toolUseId: string
  toolName: string
  input: unknown
  /** Auto-review flagged this call as potentially dangerous. */
  flagged: boolean
  reason?: string
  /** The reason in the person's language, when it arrives after the card (a translation of the reviewer's English). */
  reasonShown?: string
  /** False for actions that must be approved every time, like publishing. */
  allowAlways: boolean
  /** Alma has read web pages in this run (spec 036 AC-5.6): the card carries a reminder. */
  webRead?: boolean
  /** What will be published, so the user approves the actual post. */
  preview?: {
    imageDataUrl?: string
    caption?: string
    note?: string
    /** What a company the person is asked to approve would contain (spec 029). */
    company?: CompanyProposalView
    /** The MCP server `connect_mcp` would save, and the entry it replaces (spec 052). */
    mcpServer?: McpServerView
    /** The skill `create_skill`, `edit_skill` or `delete_skill` would write, in full, and the one it replaces (spec 056 AC-3.1). */
    skill?: SkillView
    /** A `run_command` whose text names a skill folder: the card says which skill it comes from (spec 056 BR-23). */
    commandFromSkill?: { name: string }
    /** What `update_settings` would change, old to new, and whether it is a change that always asks (spec 041). */
    settings?: SettingsPreview
    /** What a browser submission or upload would send, every value masked when secret-like (spec 037 AC-2.2). */
    browserSubmit?: BrowserSubmitView
    /** What one acting call of a Do run would do: the site, the page, the control and, for typing, the value (spec 057 AC-6.17). */
    browserAct?: DoActCard
    /** The calendar write the card asks about (spec 053 AC-5.1, AC-5.4). */
    calendar?: CalendarCardView
  }
  /** Spec 037 AC-2.9: the card offers «Always allow» for this site and kind (desktop only). */
  siteAllow?: { host: string; kind: 'submit' | 'upload' }
}

/** The card of a settings change (spec 041 AC-2.1): never a secret; `secretSlots` are the password fields to show. */
export interface SettingsPreview {
  changes: ChangeView[]
  /** The change gives agents more power: it always asks and "Always allow" is not offered. */
  sensitive: boolean
  /** The card says "Always allow" covers ordinary changes only. */
  alwaysNote: boolean
  secretSlots: string[]
}

// ---------------------------------------------------------------------------
// Renderer ⇄ coordinator protocol (over a MessagePort)

export type CoordinatorRequest =
  | { method: 'threads.list' }
  | { method: 'threads.get'; threadId: string }
  | { method: 'threads.create'; agentId: string; workspace: string }
  | { method: 'threads.update'; threadId: string; title?: string; agentId?: string; workspace?: string; /** null = back to the agent's own model */ model?: ModelChoice | null }
  | { method: 'threads.delete'; threadId: string }
  /** `attachments`: ids from `attachments.store` (spec 030); the message may have no text when it has some. */
  /** `skill`: the name the window resolved from a leading `/name` (spec 056 AC-2.5); the text stays as typed and the coordinator checks the skill again. */
  | { method: 'chat.send'; threadId: string; text: string; attachments?: string[]; skill?: string }
  | { method: 'chat.stop'; threadId: string }
  | { method: 'approval.respond'; approvalId: string; decision: 'allow' | 'deny' | 'always' }
  | { method: 'approval.pending' }
  /** Recent remote-trail entries for the tab (newest first; T27, shown in T38). */
  | { method: 'remote.activity' }
  | { method: 'remote.pair.start' }
  | { method: 'remote.pair.approve'; name: string }
  | { method: 'remote.pair.reject' }
  | { method: 'remote.pair.cancel' }
  | { method: 'remote.revoke'; deviceId: string }
  | { method: 'remote.revokeAll' }
  | { method: 'remote.test'; deviceId: string }
  | { method: 'remote.status' }
  /** The relay connection check of the wizard (spec 027 AC-7.3): one cause when it fails. */
  | { method: 'remote.relayTest' }
  | { method: 'remote.devices' }
  | { method: 'remote.detect' }
  | { method: 'remote.serve' }
  | { method: 'remote.pickPort' }
  | { method: 'remote.open'; target: 'tailscale-download' | 'tailscale-terms' }
  | { method: 'mcp.status' }
  /** Copies the conversations and what Alma remembers of the person into a new folder inside `targetDir`; returns its path. */
  | { method: 'privacy.export'; targetDir: string }
  /** Deletes every conversation, the received files and the voice print. Not the vault, nor keys or channels. */
  | { method: 'privacy.erase' }
  | { method: 'mcp.reconnect' }
  /** Calendars (spec 050). The address travels from the window once, when typed, and never comes back. */
  | { method: 'calendar.list' }
  | { method: 'calendar.add'; address: string; label?: string }
  | { method: 'calendar.update'; id: string; label?: string; color?: CalendarColor; enabled?: boolean }
  | { method: 'calendar.replaceAddress'; id: string; address: string }
  | { method: 'calendar.remove'; id: string }
  | { method: 'calendar.setSource'; on: boolean }
  /** Google accounts (spec 053). The client secret travels from the window once, when pasted, and never comes back. */
  | { method: 'calendar.google.saveClient'; clientId: string; clientSecret: string }
  | { method: 'calendar.google.connect'; access: GoogleAccess }
  | { method: 'calendar.google.choose'; account: string; picks: { remoteId: string; label?: string }[] }
  | { method: 'calendar.google.refreshList'; account: string }
  | { method: 'calendar.google.disconnect'; account: string }
  | { method: 'calendar.google.reconnect'; account: string; access?: GoogleAccess }
  | { method: 'calendar.google.cancel' }
  /** The Spotify account (spec 046). The client id is not a secret; tokens never travel to the window. */
  | OllamaRequest
  | { method: 'spotify.status' }
  | { method: 'spotify.saveClient'; clientId: string }
  | { method: 'spotify.connect' }
  | { method: 'spotify.cancel' }
  | { method: 'spotify.disconnect' }
  /** The Step 1 line of the Music tab: which apps have a Windows media session (spec 046). */
  | { method: 'media.status' }
  /** Starts a login in the system browser; the only way one starts (spec 051 BR-3). */
  | { method: 'mcp.login'; name: string }
  | { method: 'mcp.logout'; name: string }
  | { method: 'mcp.cancelLogin'; name: string }
  | { method: 'models.list'; provider: ProviderId }
  | { method: 'runs.active' }
  /** "What Alma is told" (spec 056 AC-1.7): the assembled prompt of an agent and channel, read-only; answers { sections }. */
  | { method: 'skills.list' }
  | { method: 'prompt.preview'; agentId: string; channel?: ThreadChannel }
  | { method: 'images.models'; provider?: ImageProviderId }
  /** A workspace image as a data URL, for previews (confined to the thread's workspace). */
  | { method: 'files.image'; threadId: string; path: string }
  | { method: 'routines.state' }
  | { method: 'routines.runNow'; routineId: string }
  // Vault (paths are relative to the active vault)
  | { method: 'vault.tree' }
  | { method: 'vault.read'; path: string }
  | { method: 'vault.write'; path: string; content: string }
  // Not `kind`: that name belongs to the envelope (RequestEnvelope.kind = 'request') and would overwrite it.
  | { method: 'vault.create'; path: string; entry: 'file' | 'folder' }
  | { method: 'vault.rename'; from: string; to: string }
  | { method: 'vault.delete'; path: string }
  | { method: 'vault.search'; query: string; limit?: number }
  /** Creates the folder (if needed) with a welcome note, so it can be added as a vault. */
  | { method: 'vault.init'; path: string }
  | { method: 'knowledge.status' }
  | { method: 'knowledge.overview' }
  | { method: 'knowledge.forget'; text: string }
  /** Writes the name and purpose of the onboarding as memory lines; answers { written, failed } (spec 042). */
  | { method: 'onboarding.writeProfile' }
  | { method: 'telegram.status' }
  // Spec 043: the external inbox and the one-time code that re-binds Telegram
  | { method: 'contacts.inbox' }
  | { method: 'contacts.inbox.clear' }
  | { method: 'contacts.bindCode' }
  | { method: 'contacts.invite'; name: string }                                      // → { code, expiresAt } shown once
  | { method: 'contacts.inbox.promote'; id: string }
  | { method: 'contacts.inbox.block'; id: string }
  | { method: 'contacts.requests' }                                                  // → OwnerRequestView[]
  | { method: 'contacts.request.answer'; id: string; answer: 'allow' | 'refuse' | 'send' | 'discard' }
  | { method: 'whatsapp.status' }
  /** Unlinks this device from WhatsApp (a new QR appears). */
  | { method: 'whatsapp.logout' }
  /** Logs in to IMAP and SMTP with the saved settings, without reading or sending anything. */
  | { method: 'email.test'; accountId: string }
  | { method: 'company.snapshot'; companyId: string }
  | { method: 'company.task.create'; companyId: string; title: string; description: string; assignee: string }
  | { method: 'company.task.comment'; companyId: string; taskId: string; text: string }
  /** The user's answer to a task waiting on them (review): approve, or send it back with a comment. */
  | { method: 'company.task.review'; companyId: string; taskId: string; approve: boolean; comment?: string }
  | { method: 'company.task.move'; companyId: string; taskId: string; status: TaskStatus }
  | { method: 'company.task.delete'; companyId: string; taskId: string }
  | { method: 'company.task.clear'; companyId: string; status: TaskStatus }
  | { method: 'company.meeting.create'; companyId: string; topic: string; agenda: string[]; participants: string[]; chair: string; at: number; prepHours: number }
  /** Starts now (preparing first if nobody prepared yet). */
  | { method: 'company.meeting.start'; companyId: string; meetingId: string }
  | { method: 'company.meeting.say'; companyId: string; meetingId: string; text: string }
  | { method: 'company.meeting.end'; companyId: string; meetingId: string }
  | { method: 'company.meeting.cancel'; companyId: string; meetingId: string }
  | { method: 'company.simulation.list'; companyId: string }
  | { method: 'company.simulation.models' }
  | { method: 'company.simulation.notes'; companyId: string }
  | { method: 'company.simulation.propose'; companyId: string }
  | { method: 'company.simulation.start'; companyId: string; idea: string; notes: string[]; settings: Partial<SimSettings>; model?: SimModel }
  | { method: 'company.simulation.fact'; companyId: string; simulationId: string; text: string }
  | { method: 'company.simulation.stop'; companyId: string; simulationId: string }
  | { method: 'company.simulation.delete'; companyId: string; simulationId: string }
  | { method: 'company.simulation.meeting'; companyId: string; simulationId: string }
  | { method: 'company.whatsapp.status'; companyId: string }
  | { method: 'company.whatsapp.logout'; companyId: string }
  | { method: 'voice.status' }
  /** Hotkey or button: start listening now, skipping the wake word. Pressed while speaking: stop. */
  | { method: 'voice.trigger' }
  /** Throws away what is being recorded or pending, stops Alma and ends the conversation. */
  | { method: 'voice.cancel' }
  /** The renderer finished playing what Alma said (or the user cut it off). */
  | { method: 'voice.played' }
  /** Mono 16 kHz Int16 PCM recordings of the user reading, to learn their voice. */
  | { method: 'voice.enroll'; samples: ArrayBuffer[] }
  | { method: 'voice.profile' }
  | { method: 'voice.forgetProfile' }
  /** Similarity of a recording to the enrolled voice (0–1), to tune the threshold. */
  | { method: 'voice.testSpeaker'; sample: ArrayBuffer }
  | { method: 'voice.say'; text: string }
  | { method: 'voice.elevenVoices' }
  // Home automation (Casa)
  | { method: 'home.status' }
  | { method: 'home.install' }
  | { method: 'home.start' }
  | { method: 'home.stop' }
  | { method: 'home.uninstall' }
  /** Connects to a Home Assistant the user already has (the token is stored encrypted). */
  | { method: 'home.connectExternal'; url: string; token: string }
  /** Home Assistant's own address and login, for the "avanzado" button (managed mode only). */
  | { method: 'home.advanced' }
  | { method: 'home.snapshot' }
  /** The user toggles or sets a device from the window: `service` is an HA service like light/turn_on. */
  | { method: 'home.control'; entityId: string; service: string; data?: Record<string, unknown> }
  | { method: 'home.thing.update'; id: string; name?: string; areaId?: string | null }
  | { method: 'home.thing.remove'; id: string }
  /** Whether a device's address can be changed (ONVIF in the managed house) and the address stored now (spec 072). */
  | { method: 'home.thing.address.info'; id: string }
  /** Changes only an ONVIF device's address; restarts the managed house for about a minute (spec 072 BR-7). */
  | { method: 'home.thing.address'; id: string; address: string }
  /** Spec 080: where every ONVIF camera is now; nothing is written. */
  | { method: 'home.cameras.find' }
  /** Spec 080: moves the cameras the person chose to update, in one restart of the house. */
  | { method: 'home.cameras.move'; cameras: { deviceId: string; address: string }[] }
  | { method: 'home.integrations' }
  | { method: 'home.entries' }
  | { method: 'home.flow.start'; domain: string }
  /** Without data or menu it asks where the flow stands (external steps). */
  | { method: 'home.flow.step'; flowId: string; data?: Record<string, unknown>; menu?: string }
  | { method: 'home.flow.abort'; flowId: string }
  | { method: 'home.entry.remove'; entryId: string }
  | { method: 'home.plan.get' }
  | { method: 'home.plan.set'; plan: HomePlan }
  /** Builds the rooms of a floor from an Excalidraw drawing in the vault. */
  | { method: 'home.plan.fromDrawing'; path: string; floorId?: string }
  | { method: 'home.camera.snapshot'; entityId: string }
  | { method: 'home.rules' }
  | { method: 'home.rule.toggle'; kind: 'ha' | 'judgment'; id: string; enabled: boolean }
  | { method: 'home.rule.delete'; kind: 'ha' | 'judgment' | 'watch'; id: string }
  // Chat attachments (spec 030). The coordinator re-checks type and size on the bytes it gets.
  /** Stores one file for the conversation; answers a `StoreResult`. */
  | { method: 'attachments.store'; threadId: string; name: string; size: number; base64: string }
  /** The chip's X: deletes the stored file and its record at once. */
  | { method: 'attachments.remove'; id: string }
  /** Bytes for a thumbnail (raster pictures only); answers a `PreviewResult`. */
  | { method: 'attachments.preview'; id: string }
  /** Opens a stored file with the system app (only types on the open list). */
  | { method: 'attachments.open'; id: string }
  /** Providers that would read the attachment of this conversation (`images`: a picture is attached); answers `ProviderId[]`. */
  | { method: 'attachments.readers'; threadId: string; images: boolean }
  /** The conversation was selected in the window: its attachment clock restarts. */
  | { method: 'threads.open'; threadId: string }
  /** The status line under the dream switch (spec 033 AC-1.5); answers a `DreamStatusView`. */
  | { method: 'dream.status' }
  /** Alma's initiatives (spec 035): the settings card's status, the three answers, turning a silenced topic back on and the composer's typing signal (no text). */
  | { method: 'initiative.status' }
  | { method: 'initiative.feedback'; id: string; answer: InitiativeAnswer }
  | { method: 'initiative.reenable'; category: string }
  | { method: 'initiative.typing' }
  /** Recommended tasks (spec 057): the panel's list (answers a `PanelView`), the person's presses, and the conversation the window shows (null: none). */
  | { method: 'recommendation.list' }
  | { method: 'recommendation.do'; id: string }
  | { method: 'recommendation.stop'; id: string }
  | { method: 'recommendation.answer'; id: string; answer: Exclude<RecommendationAnswer, 'do'> }
  | { method: 'recommendation.markDone'; id: string }
  | { method: 'recommendation.open'; threadId: string | null }
  /** Spec 035 AC-8.9: the follow-ups Alma is keeping, and cancelling one; `followup.list` answers a `FollowupView[]`. */
  | { method: 'followup.list' }
  | { method: 'followup.cancel'; id: string }
  /** Tries the saved web search key with one query (spec 044 AC-3.4); answers a `SearchTestResult`. The renderer never sends a key. */
  | { method: 'search.test'; provider: KeyedProvider }

export type StoreResult = { ok: true; attachment: MessageAttachment } | { ok: false; reason: RefusalReason }
export type PreviewResult = { state: 'removed' | 'unknown' } | { state: 'present'; mediaType?: string; base64?: string }

export type RequestEnvelope = { kind: 'request'; reqId: number } & CoordinatorRequest
/** Microphone stream from the renderer: 80 ms of mono 16 kHz Int16 PCM, fire-and-forget (no response). */
export type AudioEnvelope = { kind: 'audio'; pcm: ArrayBuffer }
export type ResponseEnvelope =
  | { kind: 'response'; reqId: number; ok: true; result: unknown }
  | { kind: 'response'; reqId: number; ok: false; error: string }

/** Where a live event belongs: the main thread conversation or one subagent run. */
export interface EventScope {
  threadId: string
  subagentId?: string
}

export type LiveEvent =
  /** Something in a company changed (tasks, meetings, activity, spend): the window reloads its snapshot. */
  | { type: 'company.changed'; companyId: string }
  /** A simulation changed (spec 076): the tab replaces it whole. */
  | { type: 'company.simulation'; companyId: string; simulation: Simulation }
  | { type: 'company.whatsapp'; companyId: string; status: WhatsAppStatus }
  | { type: 'run.started'; threadId: string }
  | { type: 'run.finished'; threadId: string; error?: string }
  | { type: 'stream.text'; scope: EventScope; text: string }
  | { type: 'stream.thinking'; scope: EventScope; text: string }
  | { type: 'stream.tool'; scope: EventScope; id: string; name: string }
  | { type: 'message'; scope: EventScope; message: ChatMessage }
  | { type: 'tool.state'; threadId: string; toolUseId: string; state: ToolState }
  | { type: 'subagent.started'; threadId: string; run: SubagentRun }
  | { type: 'subagent.finished'; threadId: string; subagentId: string; status: SubagentRun['status'] }
  | { type: 'approval.request'; approval: PendingApproval }
  | { type: 'approval.resolved'; approvalId: string; expired?: boolean }
  | { type: 'approval.reason'; approvalId: string; reasonShown: string }
  | { type: 'thread.updated'; summary: ThreadSummary }
  | { type: 'mcp.status'; servers: McpServerStatus[] }
  /** A Google calendar account needs its sign-in again; sent once per account (spec 053 AC-3.2). */
  | { type: 'calendar.needsReconnect'; address: string }
  | { type: 'routines.state'; state: Record<string, RoutineState> }
  /** Files in the active vault changed (from the editor, a tool, or another app). */
  | { type: 'vault.changed' }
  | { type: 'knowledge.status'; status: KnowledgeStatus | null }
  | { type: 'telegram.status'; status: TelegramStatus }
  | { type: 'contacts.inbox'; view: InboxView }
  | { type: 'contacts.requests'; items: OwnerRequestView[] }
  | { type: 'whatsapp.status'; status: WhatsAppStatus }
  | { type: 'remote.status'; status: RemoteStatus }
  | { type: 'remote.pairing'; pairing: PairingView | null }
  | { type: 'remote.devices'; devices: DeviceView[] }
  | { type: 'remote.tested'; deviceId: string; ok: boolean }
  | { type: 'voice.status'; status: VoiceStatus }
  /** `last`: the end of this utterance; the window answers with voice.played once it has played everything. */
  | { type: 'voice.play'; playback: VoicePlayback; last: boolean }
  /** Stop playing immediately (barge-in). */
  | { type: 'voice.stop' }
  /** The local model server's status and a model download under way (spec 061); `pull: null` = none. */
  | { type: 'ollama.status'; status: OllamaStatus }
  | { type: 'ollama.pull'; pull: PullEvent | null }
  | { type: 'home.engine'; status: HomeEngineStatus }
  | { type: 'home.snapshot'; snapshot: HomeSnapshot }
  | { type: 'home.plan'; plan: HomePlan }
  | { type: 'home.rules'; rules: HomeRulesView }
  /** An agent started adding a device and a step needs the window (QR, external page). */
  | { type: 'home.flow'; step: FlowStep }
  /** The dream's status changed (spec 033 AC-1.5). */
  | { type: 'dream.status'; status: DreamStatusView }
  | { type: 'initiative.status'; status: InitiativeStatusView }
  /** The recommended-tasks panel changed (spec 057). */
  | { type: 'recommendation.panel'; view: PanelView }
  /** The follow-ups changed (spec 035 AC-8.9). */
  | { type: 'followup.list'; items: FollowupView[] }

export type EventEnvelope = { kind: 'event'; event: LiveEvent }
export type CoordinatorMessage = ResponseEnvelope | EventEnvelope

// ---------------------------------------------------------------------------
// Main ⇄ coordinator (utilityProcess parentPort)

export type ParentToCoordinator =
  /** `defaultVaultPath`: the default vault folder under Documents, which only main can resolve (spec 029). */
  | { type: 'init'; dataDir: string; settings: Settings; packaged: boolean; defaultVaultPath: string; catalog: CatalogEntry[] }
  | { type: 'settings'; settings: Settings }
  /** The password typed for a Home Assistant step (spec 056), for the request `home.secret.begin` made; held in memory, taken once. */
  | { type: 'home.secret'; requestId: string; value: string }
  | { type: 'client' }
  /** The person pressed Stop in the browser window (spec 036 AC-2.2): the run is cancelled as the chat's Stop does it. */
  | { type: 'run.stop'; threadId: string }
  | { type: 'host.result'; reqId: number; ok: boolean; message: string }
  /** Connects an external Home Assistant with a token the person typed on a settings card (spec 041 AC-4.3): the same route as the Home settings button. */
  | { type: 'home.connect'; reqId: number; url: string; token: string }
  /** The global voice hotkey was pressed. */
  | { type: 'voice.trigger' }
  /** A presence event seen by main (spec 034); validated with PresenceEventSchema where the coordinator receives it. */
  | { type: 'presence'; event: PresenceEvent }
  /** The idle and lock reading from the once-a-minute poll (spec 035 T58): numbers and a flag, kept in memory only and ignored while initiatives are off. */
  | { type: 'activity'; locked: boolean; idleSec: number }
  /** The window opened on the greeting conversation it was told to land in (spec 033 BR-29). */
  | { type: 'landing.used'; threadId: string }
  /** A request for input was answered or cancelled on the desktop (spec 054). The value never travels here: it went window -> main. */
  | { type: 'input.answered'; requestId: string; outcome: 'given' | 'cancelled' }

/** Things only the main process can do for the coordinator: it owns windows and the browser session. */
export type HostRequest =
  | BrowserHostRequest
  /** The native confirmation before Alma downloads and runs the local model server (spec 061 BR-2); main derives host, file and version itself. */
  | OllamaConfirmRequest
  /** The approval card was the person's gate; main validates again and never trusts the model's patch. Reply message: 'applied', 'invalid:<code>' or 'noWindow' (spec 056 §3.7). */
  | { action: 'skills.apply'; change: SkillChange; origin: { tool: string; threadId: string } }
  | BrowserActionRequest
  | { action: 'instagram.publish'; imagePath: string; caption: string; testMode: boolean }
  /** Rasterizes a composed SVG to a PNG at `outPath` (already checked to be inside the workspace). */
  | { action: 'image.render'; svg: string; width: number; height: number; outPath: string }
  /** Moves a vault file or folder to the system trash (already checked to be inside the active vault). */
  | { action: 'trash'; path: string }
  /** Encrypts / decrypts a secret with the OS keychain (safeStorage), which only main can use. */
  | { action: 'secret.seal'; text: string }
  | { action: 'secret.open'; text: string }
  /** A native confirmation the coordinator needs (spec 026): pair, tailscale serve, revoke all. */
  | { action: 'remote.confirm'; kind: 'pair' | 'serve' | 'revokeAll'; params: Record<string, string> }
  /** Opens one fixed page in the browser (spec 026 AC-2.2); main chooses the URL, never the coordinator. */
  | { action: 'remote.open'; target: 'tailscale-download' | 'tailscale-terms' }
  /** Opens a YouTube search in the default browser (spec 046 BR-12); main opens it only if `url` is exactly the fixed search. */
  | { action: 'youtube.open'; url: string }
  /** Plays the first organic YouTube result in Alma's own browser (spec 046 group 7); the reply `message` is JSON `{ ok, playing, title }` or `{ ok: false, reason }`. `run` is the coordinator's own fact, never the model's. */
  | { action: 'youtube.play'; query: string; run: BrowserRun }
  /** Ends the step of the YouTube flow that runs for this thread, when the run was cancelled after the start; the page is left as it is (AC-7.6). */
  | { action: 'youtube.play.cancel'; threadId: string }
  /** Opens the Spotify app by its constant address (spec 046 AC-5.7): no field, so no model text can reach it. */
  | { action: 'spotify.launch' }
  /** Read-only check of the Spotify app and winget (spec 046 AC-6.1); the reply `message` is JSON `{ install, winget }`. */
  | { action: 'spotify.state' }
  /** Installs Spotify with winget (spec 046 AC-6.3): no field, the package and the flags are constants of the shared rules. The reply `message` is a reason code on a failure. */
  | { action: 'spotify.install' }
  /** Ends the winget process an install started, when the run was cancelled after the start (AC-6.13). */
  | { action: 'spotify.install.cancel' }
  /** The OS network flag, no probe (spec 026 PD-13). */
  | { action: 'net.online' }
  /** Opens a stored attachment with the system app (spec 030 BR-25); main re-checks the store root and the type. */
  | { action: 'attachment.open'; path: string }
  /** OAuth login (spec 051, ADR 0024). The reply `message` is JSON: see `OAuthHostReply`. */
  | { action: 'oauth.listen'; loginId: string; port: 'any' | number }
  | { action: 'oauth.authorize'; loginId: string; url: string; state: string; serverUrl: string; strictState?: boolean }
  | { action: 'oauth.cancel'; loginId: string }
  /** Sealed credential slots; the reply `message` of `credential.get` is the opened JSON text, `ok: false` when there is none. */
  | { action: 'credential.get'; slot: string }
  | { action: 'credential.set'; slot: string; value: string }
  | { action: 'credential.delete'; slot: string }
  | { action: 'credential.deleteWhere'; prefix: string }
  /** `ok` when the sealed store can write to disk; false means values live in memory until Alma closes (spec 050 AC-6.1). */
  | { action: 'credential.persistent' }
  /** A settings change an agent proposed and the person allowed on a card (spec 052). Main validates it again and asks its own native confirmations; the reply `message` is `applied`, `cancelled`, `invalid` or `noWindow`. */
  | { action: 'settings.apply'; patch: { mcpServers: Record<string, McpServerConfig> }; origin: { tool: string; threadId: string } }
  /** The same request for `update_settings` (spec 041): the list of changes, which main validates again against the settings of that moment. The reply `message` is `applied`, `applied:<slots left empty>` (with `;home:connected` or `;home:failed` after a typed Home Assistant token), `cancelled`, `invalid` or `noWindow`. */
  | { action: 'settings.apply'; changes: SettingsChangeInput; origin: { tool: string; threadId: string } }
  /** Interface preferences live in the window (spec 041 AC-5.4); the reply `message` is the previous values as JSON, or `noWindow`. */
  | { action: 'ui.prefs'; patch: UiPrefsPatch }
  /** A secret typed on a channel, handed to the sink the consumer registered in main (spec 054). The reply `ok` says whether the sink accepted it. */
  | { action: 'input.supply'; requestId: string; value: string }
  /** A Home Assistant step needs a password (spec 056): main makes a request id whose sink sends the value back as `home.secret`. */
  | { action: 'home.secret.begin' }

/** The JSON inside the host reply `message` of `oauth.listen` and `oauth.authorize`. */
export type OAuthHostReply =
  | { ok: true; redirectUrl: string }
  | { ok: true; code: string }
  | { ok: false; reason: 'port-busy' | 'denied' | 'timed-out' | 'cancelled' | 'browser-failed' | 'bad-url' | 'bad-state' }

/** A request for input as the desktop card shows it (spec 054). */
export interface InputRequestView {
  requestId: string
  kind: InputKind
  label: InputLabel
  destination: { host: string; slot?: string }
  options?: string[]
  telegramToo: boolean
}

export type CoordinatorToParent =
  | { type: 'input.request'; request: InputRequestView }
  | { type: 'input.closed'; requestId: string; why: InputOutcome | 'answeredElsewhere' }
  /** The user picked "Siempre permitir": main persists it in settings and pushes them back. */
  | { type: 'alwaysAllow'; toolName: string }
  /** The person chose «Always allow on <site>» on a submission or upload card (spec 037 AC-2.9): main adds one entry. */
  | { type: 'browser.siteAllow'; host: string; kind: 'submit' | 'upload' }
  | { type: 'host.request'; reqId: number; request: HostRequest }
  /** The answer to `home.connect`: whether the engine connected; never its error text, which can hold the address. */
  | { type: 'home.connected'; reqId: number; ok: boolean }
  /** Shown as a system notification when the window isn't focused (always, with `always`); clicking opens the thread. */
  | { type: 'notify'; title: string; body: string; threadId?: string; always?: boolean }
  /** The coordinator changed settings (routines from an agent, the bound Telegram chat): main persists and pushes them back. */
  | { type: 'settings.patch'; patch: Partial<Omit<Settings, 'providers' | 'mailAccounts' | 'mailDefaultId' | 'mailSecrets' | 'mailMigrated'>> }
  /** The coordinator owns the device list: main caches the names for the turn-on dialog (spec 026 AC-1.11). */
  | { type: 'remote.devices'; names: string[] }
  /** The next opening of the window lands in this conversation, the morning greeting's (spec 033 BR-29). */
  | { type: 'landing'; threadId: string }
