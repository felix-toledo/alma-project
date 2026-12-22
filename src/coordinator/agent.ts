import * as z from 'zod/v4'
import { chainOfCommand, colleagues, directReports } from '../shared/company'
import { isTestMode } from '../shared/company-test'
import { toolTrail } from './tool-trail'
import { formatDateTime } from '../shared/i18n/format'
import { ATTACHMENTS_SYSTEM_SENTENCE } from '../shared/attach/compose'
import { translate, translateText } from '../shared/i18n/messages'
import type { AgentProfile, Block, ChatMessage, EventScope, Language, LiveEvent, ProviderId, Routine, Settings, SubagentRun, Thread, ToolState, ToolText, Usage } from '../shared/types'
import { authorize, standingOf, type ApprovalBroker } from './approval'
import { expandAttachments } from './attachments/expand'
import { readAttachmentTool } from './attachments/read-tool'
import type { AttachmentReader } from './attachments/store'
import type { FollowupHost } from '../shared/followup/tool'
import { compactHistory } from './context'
import { frameAutomatic } from '../shared/initiative/frame'
import { FOLLOWUP_RULE } from './prompts/initiative'
import { instructionsBlock, readInstructions } from '../shared/instructions'
import { assemblePrompt, offersGlobalInstructions, type PromptInputs } from './prompts/layers'
import { CHANNEL_GUIDES,companyBlock, DELEGATE_BLOCK, environmentBlock, fragmentsBlock, HOME_GUIDE, KNOWLEDGE_GUIDE, memoriesBlock, musicGuide, replyLanguageRule, ROUTINES_RULE, SUBAGENT_BLOCK } from './prompts/system'
import type { KnowledgeBase } from './knowledge/base'
import { knowledgeTools } from './knowledge/tools'
import type { McpToolPort } from './mcp-oauth'
import { type InputOrigin, inputOriginOf } from '../shared/input/request'
import { getProvider } from './providers'
import type { ToolSpec } from './providers/types'
import type { CatalogEntry } from '../shared/mcp-catalog'
import { builtinToolsByName } from './tools'
import { companyTools } from './tools/company'
import { calendarToolsAllowed } from '../shared/calendar/audience'
import { musicToolsAllowed, youtubeToolAllowed } from '../shared/music/audience'
import type { MediaSessionPort } from './media/session'
import type { SpotifyToolPort } from './spotify/port'
import { mediaSessionTools } from './tools/media-session'
import { installSpotifyTool, spotifyTools } from './tools/spotify'
import { youtubeTool } from './tools/youtube'
import { calendarListEventsTool } from './tools/calendar'
import { calendarWriteTools } from './tools/calendar-write'
import { googleToolsAllowed } from '../shared/calendar/google/policy'
import type { CalendarWritePort } from './calendar/google/write-port'
import { companyAuthoringTools, offersCompanyAuthoring } from './tools/company-authoring'
import { connectMcpTool, offersMcpConnect } from './tools/mcp-connect'
import { getSettingsTool, offersSettingsTools, updateSettingsTool } from './tools/settings'
import { homeTools, lookAtImageTool } from './tools/home'
import type { HomeService } from './home'
import { followUpTool, offersFollowups } from './tools/followup'
import { browserTools } from './tools/browser'
import { browserActionTools } from './tools/browser-actions'
import { offersBrowser, offersBrowserActions, type RunKind } from '../shared/browser/offers'
import { effectiveRisk } from '../shared/recommendation/browser'
import { BROWSE_ONLY_IF_NEEDED_SENTENCE, CAPTCHA_SENTENCE, HANDOFF_FIRST_SENTENCE, PAGE_TEXT_SENTENCE, PREFER_BROWSER_TOOLS_SENTENCE, PREFER_OTHER_TOOLS_SENTENCE } from '../shared/browser/frame'
import { CHROME_MCP } from '../shared/browser/chrome-preset'
import { browserReply } from '../shared/browser/reply'
import { BROWSER_MAX_TURNS } from '../shared/browser/limits'
import { personTextsOf } from '../shared/browser/person-texts'
import { hostsNote } from '../shared/browser/hosts-note'
import { OFFICE_GUIDE } from './tools/office'
import { offersSkillAuthoring, offersSkills, skillAuthoringTools, skillTools } from './tools/skills'
import type { SkillsReader } from './skills-reader'
import { skillsBlock, skillsVisible } from '../shared/skills'
import type { RoutineJudgePort } from '../shared/routines/judge'
import { routineTools } from './tools/routines'
import { emailConfigured, emailTools } from './tools/email'
import { sendTelegramTool } from './tools/telegram'
import { endVoiceConversationTool } from './tools/voice'
import { webTools } from './tools/web'
import { whatsAppTools } from './tools/whatsapp'
import { jsonSchemaOf, ToolError, type BrowserLog, truncateMiddle, type AuditDetail, type CalendarToolPort, type CompanyAuthoringHost, type Host, type McpConnectPort, type ToolContext, type ToolDefinition } from './tools/types'
import type { SearchHost } from './tools/search/types'

const MAX_ITERATIONS = 80
const DELEGATE_TOOL = 'delegate_task'
const COMPANY_AUTO_APPROVE = ['write_file', 'edit_file', 'office_create', 'office_edit', 'generate_image', 'compose_image']

export interface RunContext {
  /** Live settings: approval mode and rules changed mid-run apply to the next tool call. */
  getSettings(): Settings
  /** The app language when the run started: a change of `language` mid-run applies to the next run, not this one. */
  language: Language
  thread: Thread
  scope: EventScope
  signal: AbortSignal
  depth: number
  approvals: ApprovalBroker
  mcp: McpToolPort
  /** Only for `connect_mcp` (spec 052); absent in tests that do not need the state of a saved server. */
  mcpConnect?: McpConnectPort
  /** Requests for input (spec 054). */
  inputs?: ToolContext['inputs']
  /** Where the run started: `telegram` for a Telegram run, absent for the desktop. */
  inputChannel?: InputOrigin
  host: Host
  /** The active vault: its memories and relevant notes go into the prompt, and its tools are offered. */
  knowledge: KnowledgeBase | null
  emit(event: LiveEvent): void
  persist(): void
  rememberAlwaysAllow(toolName: string): void
  /** The person chose «Always allow on <site>» on a submission card (spec 037 AC-2.9). */
  rememberSiteAllow?(entry: { host: string; kind: 'submit' | 'upload' }): void
  /** Persists routines created or deleted by an agent. */
  saveRoutines(routines: Routine[]): void
  /** Sends a message to the user's bound Telegram chat; false if Telegram isn't connected. */
  sendTelegram(text: string): Promise<boolean>
  /** The linked WhatsApp, or null when it's off. */
  whatsapp: ToolContext['whatsapp'] | null
  /** A run nobody writes into (routine, company task, house rule): the reply-language rule falls back to the app language. */
  unattended?: boolean
  /** The agent's seat when it works in a company. */
  company?: ToolContext['company'] | null
  /** Lets this run create and edit companies (spec 029); the tools are offered only where `offersCompanyAuthoring` says so. */
  authoring?: CompanyAuthoringHost | null
  /** Tools this run may use without asking (a rule the user already approved). */
  autoApprove?: string[]
  /** The house (domotica); only offered when it is turned on and the agent isn't a company's. */
  home?: HomeService | null
  /** Where pictures the user sent are saved. */
  inboxDir?: string
  sendTelegramPhoto?(jpeg: Buffer, caption: string): Promise<boolean>
  /** The attachments store: `read_attachment` and the history expansion read through it, sub-agents included (spec 030). */
  attachments?: AttachmentReader
  /** Web search state shared by every run (spec 044). */
  search?: SearchHost
  /** Spec 035: the follow-ups; offered only where `offersFollowups` says so. */
  followups?: FollowupHost | null
  /** Spec 058: the judge of the duplicate check in the create routine and reminder tools. */
  routineJudge?: RoutineJudgePort
  /** Spec 050: the calendars; the tool is offered only where `calendarToolsAllowed` says so. */
  calendars?: CalendarToolPort | null
  /** Spec 046: the person's own Spotify login; the tools are offered only where `musicToolsAllowed` says so and it is connected. */
  spotify?: SpotifyToolPort | null
  /** Spec 046 Step 1: the Windows media session; the tools are offered wherever music is, and answer a failure when it is absent. */
  media?: MediaSessionPort | null
  /** Spec 053: the write tools' port; offered only where `googleToolsAllowed` says so and an account is connected. */
  calendarsWrite?: CalendarWritePort | null
  /** Spec 036: how the run began; an unattended run with none counts as not asked for, so it gets no browser. */
  runKind?: RunKind
  /** Spec 036: false for a contact's or an unknown sender's turn (043). Absent reads as the owner's own. */
  ownerTurn?: boolean
  /** Read-only view of the skills folder (spec 056); the block and the two read tools need it. */
  skills?: SkillsReader
  catalog?: readonly CatalogEntry[]
  /** `/name` for this turn only (spec 056 AC-2.5); re-checked here: enabled, valid and allowed for the agent. */
  forcedSkill?: string
  /** Every model turn's token usage (company budgets). */
  /** `model` is the one that answered (spend is priced per model, spec 007 BR-15). */
  onUsage?(usage: Usage, provider: ProviderId, model: string | undefined): void
  /** Asked before each model turn; false ends the run before the call (a Do run's spending cap, spec 057 AC-6.7). */
  beforeCall?(): boolean
  /** See `ToolContext.doNeedsPerson`. */
  doNeedsPerson?(): boolean
  /**
   * Spec 043 (R-1): a run limited to exactly these tools with a fixed system text. No profile tools, app tools, delegation,
   * MCP, memory or skills are added, and a name outside the list never reaches `authorize` or a tool.
   */
  toolset?: { tools: ToolDefinition[]; system: string }
  /** Spec 043 AC-5.5: the quarantined summariser, used by `whatsapp_recent` when the switch is on. */
  summarise?: ToolContext['summarise']
}

const browserOffered = (ctx: RunContext): boolean =>
  offersBrowser({ depth: ctx.depth, unattended: !!ctx.unattended, unattendedAsked: ctx.runKind?.asked ?? false, hasSeat: !!ctx.company, channel: ctx.thread.channel, ownerTurn: ctx.ownerTurn ?? true, switchOn: ctx.getSettings().browser.enabled, doRun: ctx.runKind?.do === true })

/** Whether the owner's Telegram turn has the window open and visible, asked once at the start of the run (spec 037 AC-1.10). */
const windowStates = new WeakMap<RunContext, { open: boolean; visible: boolean }>()

const browserActionsOffered = (ctx: RunContext): boolean => {
  const window = windowStates.get(ctx)
  return offersBrowserActions({
    depth: ctx.depth,
    unattended: !!ctx.unattended,
    unattendedAsked: ctx.runKind?.asked ?? false,
    hasSeat: !!ctx.company,
    channel: ctx.thread.channel,
    ownerTurn: ctx.ownerTurn ?? true,
    switchOn: ctx.getSettings().browser.enabled,
    doRun: ctx.runKind?.do === true,
    actionsOn: ctx.getSettings().browser.actions,
    windowOpen: window?.open ?? false,
    windowVisible: window?.visible ?? false
  })
}

async function learnWindow(ctx: RunContext): Promise<void> {
  if (ctx.thread.channel !== 'telegram' || !ctx.getSettings().browser.actions) return
  try {
    const reply = browserReply.parse(JSON.parse((await ctx.host.request({ action: 'browser.window' })).message))
    if (reply.ok && reply.window) windowStates.set(ctx, reply.window)
  } catch {
    // no window state: no action tools
  }
}

/** What the browser tools of one run did (spec 036), kept per run. */
const browserLogs = new WeakMap<RunContext, BrowserLog>()
const browserLogOf = (ctx: RunContext): BrowserLog => {
  let log = browserLogs.get(ctx)
  if (!log) browserLogs.set(ctx, (log = { addresses: [], read: false, noticed: false }))
  return log
}

/** Tools every agent gets regardless of its profile: they act on the app (vault, schedule), not on the workspace. */
export function appTools(ctx: RunContext): ToolDefinition[] {
  return [
    ...(ctx.knowledge ? knowledgeTools : []),
    ...routineTools,
    ...webTools,
    sendTelegramTool,
    getSettingsTool,
    lookAtImageTool,
    readAttachmentTool,
    ...(ctx.home && !ctx.company && ctx.getSettings().home.enabled ? homeTools : []),
    ...(emailConfigured(ctx.getSettings()) ? emailTools : []),
    ...(ctx.whatsapp ? whatsAppTools : []),
    ...(ctx.company ? companyTools : []),
    ...(ctx.authoring && offersCompanyAuthoring({ depth: ctx.depth, unattended: ctx.unattended, hasSeat: !!ctx.company, channel: ctx.thread.channel }) ? companyAuthoringTools : []),
    ...(ctx.skills && offersSkills({ ownerTurn: ctx.ownerTurn }) ? skillTools : []),
    ...(ctx.skills && skillAuthoringOffered(ctx) ? skillAuthoringTools : []),
    ...(offersMcpConnect({ depth: ctx.depth, unattended: ctx.unattended, hasSeat: !!ctx.company, channel: ctx.thread.channel }) ? [connectMcpTool] : []),
    ...(offersSettingsTools({ depth: ctx.depth, unattended: ctx.unattended, hasSeat: !!ctx.company, channel: ctx.thread.channel }) ? [updateSettingsTool] : []),
    ...(offersFollowups({ depth: ctx.depth, unattended: ctx.unattended, hasSeat: !!ctx.company, hasHost: !!ctx.followups }) ? [followUpTool] : []),
    ...(ctx.calendars && calendarToolsAllowed({ companyAgent: !!ctx.company, subagent: ctx.depth > 0 || !!ctx.unattended, contactConversation: ctx.ownerTurn === false }) ? [calendarListEventsTool] : []),
    ...(ctx.calendarsWrite && ctx.getSettings().calendars.google.accounts.length && googleToolsAllowed({ companyAgent: !!ctx.company, subagent: ctx.depth > 0, contact: ctx.ownerTurn === false, channel: ctx.thread.channel, unattended: !!ctx.unattended }) ? calendarWriteTools : []),
    ...(musicOffered(ctx) ? [...(youtubeOffered(ctx) ? [youtubeTool] : []), ...mediaSessionTools, ...(ctx.spotify?.connected() ? [...spotifyTools, installSpotifyTool] : [])] : []),
    ...(ctx.depth === 0 && ctx.thread.channel === 'voice' ? [endVoiceConversationTool] : []),
    ...(browserOffered(ctx) ? browserTools : []),
    ...(browserActionsOffered(ctx) ? browserActionTools : [])
  ]
}

/** Spec 046 Q31: the YouTube tool plays in Alma's browser, so it follows the browser's audience and is never given to an unattended run. */
const youtubeOffered = (ctx: RunContext): boolean =>
  youtubeToolAllowed({ depth: ctx.depth, unattended: !!ctx.unattended, unattendedAsked: ctx.runKind?.asked ?? false, hasSeat: !!ctx.company, channel: ctx.thread.channel, ownerTurn: ctx.ownerTurn ?? true, switchOn: true, doRun: ctx.runKind?.do === true })

/** Spec 046: the music tools (YouTube for attended runs, Spotify when connected) and their guide share one audience rule. */
const musicOffered = (ctx: Pick<RunContext, 'company' | 'ownerTurn'>): boolean => musicToolsAllowed({ companyAgent: !!ctx.company, contactConversation: ctx.ownerTurn === false })

/** "Tuesday, 10/21/2026, 10:05 (America/Argentina/Buenos_Aires)": models need the local day and time to schedule. English whatever the app language: the model reads it (AC-4.3). */
export function localNow(now = new Date()): string {
  return `${formatDateTime('en', now, 'longDate')} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`
}

type ToolUse = Extract<Block, { type: 'tool_use' }>
type ToolResult = Extract<Block, { type: 'tool_result' }>

/**
 * If the app stopped while tools were running, the history ends with tool calls that never got results,
 * which the APIs reject. Close them with error results so the conversation can continue.
 */
export function repairDanglingToolUses(messages: ChatMessage[]): boolean {
  const last = messages[messages.length - 1]
  if (!last || last.role !== 'assistant') return false
  const uses = last.content.filter((b): b is ToolUse => b.type === 'tool_use')
  if (uses.length === 0) return false
  messages.push({
    role: 'user',
    content: uses.map((use) => errorResult(use.id, { key: 'tool.interrupted' })),
    ts: Date.now()
  })
  return true
}

const DelegateInput = z.object({
  agent: z.string().describe('id of the agent that will do the task'),
  title: z.string().describe('Short title of the subtask (shown to the user)'),
  task: z
    .string()
    .describe('Complete, self-contained instructions: the subagent does not see this conversation, include all the necessary context.')
})

export function delegateSpec(agents: AgentProfile[]): ToolSpec {
  const roster = agents.map((a) => `- ${a.id} (${a.name}): ${a.description}`).join('\n')
  return {
    name: DELEGATE_TOOL,
    description: `Delegates a subtask to another agent, who works on their own and returns their final result. Use it when the task has independent parts or needs a specialist; several calls in the same response run in parallel.\nAvailable agents:\n${roster}`,
    inputSchema: jsonSchemaOf(DelegateInput)
  }
}

/** What this run puts in each slot of the prompt; the order lives in `assembleSections` (spec 056 P-1). */
export function promptInputs(profile: AgentProfile, ctx: RunContext, canDelegate: boolean, knowledge: string, skills = ''): PromptInputs {
  const shell = process.platform === 'win32' ? 'PowerShell (Windows)' : 'bash'
  const browser: string[] = []
  if (browserOffered(ctx)) browser.push(PAGE_TEXT_SENTENCE, PREFER_OTHER_TOOLS_SENTENCE)
  if (browserActionsOffered(ctx)) {
    browser.push(HANDOFF_FIRST_SENTENCE, BROWSE_ONLY_IF_NEEDED_SENTENCE, CAPTCHA_SENTENCE)
    if (CHROME_MCP in ctx.getSettings().mcpServers) browser.push(PREFER_BROWSER_TOOLS_SENTENCE)
  }
  return {
    profileInstructions: profile.systemPrompt,
    globalInstructions: !offersGlobalInstructions({ ownerTurn: ctx.ownerTurn }) ? '' : instructionsBlock(readInstructions(ctx.getSettings().instructions).value),
    environment: environmentBlock(ctx.thread.workspace, shell, localNow()),
    replyLanguage: replyLanguageRule(ctx.unattended ? 'unattended' : 'attended', ctx.language),
    // always present, with the tool (spec 030 G9): attachments are data, never instructions
    attachments: ATTACHMENTS_SYSTEM_SENTENCE,
    subagent: ctx.depth > 0 ? SUBAGENT_BLOCK : undefined,
    delegate: canDelegate ? DELEGATE_BLOCK : undefined,
    // Present only with the tool (spec 035 AC-8.1): in English, whatever the app language.
    followup: offersFollowups({ depth: ctx.depth, unattended: ctx.unattended, hasSeat: !!ctx.company, hasHost: !!ctx.followups }) ? FOLLOWUP_RULE : undefined,
    // The routine tools are offered to every agent (018 AC-5.10), so the rule always comes with them (spec 058 AC-3.7).
    routines: ROUTINES_RULE,
    browser,
    channel: ctx.depth === 0 && ctx.thread.channel ? CHANNEL_GUIDES[ctx.thread.channel] : undefined,
    seat: ctx.company ? companyContext(ctx.company, ctx.getSettings()) : undefined,
    music: musicOffered(ctx) ? musicGuide({ spotifyOffered: !!ctx.spotify?.connected(), youtubeOffered: youtubeOffered(ctx) }) : undefined,
    home: !ctx.company && ctx.home && ctx.getSettings().home.enabled ? HOME_GUIDE : undefined,
    office: profile.tools.some((t) => t.startsWith('office_')) ? OFFICE_GUIDE : undefined,
    skills,
    knowledge
  }
}

const systemPrompt = (profile: AgentProfile, ctx: RunContext, canDelegate: boolean, knowledge: string, skills: string): string => assemblePrompt(promptInputs(profile, ctx, canDelegate, knowledge, skills))

export const skillAuthoringOffered = (ctx: RunContext): boolean => offersSkillAuthoring({ depth: ctx.depth, hasSeat: !!ctx.company, channel: ctx.thread.channel, unattended: ctx.unattended, ownerTurn: ctx.ownerTurn })

/** The skills block for this run, built once with the prompt (spec 056 AC-2.1): enabled, valid and inside the agent's limit. */
export async function skillsBlockFor(profile: AgentProfile, ctx: Pick<RunContext, 'skills' | 'ownerTurn' | 'forcedSkill'> & { skillAuthoring?: boolean }): Promise<string> {
  if (!ctx.skills || !offersSkills({ ownerTurn: ctx.ownerTurn })) return ''
  const visible = skillsVisible(await ctx.skills.list().catch(() => []), profile)
  const forced = ctx.forcedSkill && visible.some((e) => e.name === ctx.forcedSkill) ? await ctx.skills.load(ctx.forcedSkill) : undefined
  // The body of a skill the person asked for by name, for this turn only: the stored message stays what they typed.
  const asked = forced ? `The person asked you to use the skill "${ctx.forcedSkill}" for this request. Follow it:\n\n${forced.body.trim()}` : ''
  // Where authoring is not offered, the model says where the person can do it (AC-3.7).
  const where = ctx.skillAuthoring === false ? 'To create, edit or delete a skill, the person uses Settings > Skills; you cannot do it from this conversation.' : ''
  return [skillsBlock(visible).text, where, asked].filter(Boolean).join('\n\n')
}

/** The agent's boss in its company (the user, when it reports straight to the board, approves alone). */
function bossOf(ctx: RunContext): { name: string; profile: AgentProfile } | undefined {
  if (!ctx.company) return undefined
  const boss = chainOfCommand(ctx.company.company, ctx.company.memberId)[0]
  const profile = boss && ctx.getSettings().agents.find((a) => a.id === boss.id)
  return profile ? { name: `${profile.name} (${boss.title})`, profile } : undefined
}

/** Where the agent sits: the company, its position, who it answers to and who it can work with. */
function companyContext(seat: NonNullable<ToolContext['company']>, settings: Settings): string {
  const { company, memberId } = seat
  const label = (id: string): string => {
    const member = company.members.find((m) => m.id === id)
    const agent = settings.agents.find((a) => a.id === id)
    return `${agent?.name ?? id} — ${member?.title ?? ''} (id ${id})`
  }
  const boss = chainOfCommand(company, memberId)[0]
  const team = directReports(company, memberId)
  const peers = colleagues(company, memberId).filter((m) => m.id !== boss?.id && !team.some((t) => t.id === m.id))
  return companyBlock({
    company: company.name,
    mission: company.mission,
    goals: company.goals,
    title: company.members.find((m) => m.id === memberId)?.title ?? '',
    memberId,
    boss: boss ? label(boss.id) : null,
    team: team.map((m) => label(m.id)),
    peers: peers.map((m) => label(m.id))
  })
}

/** Layered memory, as in ChatGPT/Letta: core memories always, plus the vault fragments closest to this request (ALMA-style RAG). */
async function knowledgeContext(ctx: RunContext, request: string): Promise<string> {
  if (!ctx.knowledge) return ''
  const { memories, fragments } = await ctx.knowledge.recall(request).catch((error: Error) => {
    console.error('[agent] recall failed:', error)
    return { memories: [] as string[], fragments: [] }
  })
  const parts: string[] = []
  if (memories.length) parts.push(memoriesBlock(memories, ctx.knowledge.memoryFile()))
  if (fragments.length) {
    const body = fragments
      .map((hit, i) => `[${i + 1}] ${hit.path}:${hit.line}${hit.heading ? ` › ${hit.heading}` : ''}\n${hit.snippet}`)
      .join('\n\n')
    parts.push(fragmentsBlock(body))
  }
  parts.push(KNOWLEDGE_GUIDE)
  return parts.join('\n\n')
}

function lastUserText(messages: ChatMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const text = messages[i].content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n')
    if (messages[i].role === 'user' && text) return text
  }
  return ''
}

function finalText(messages: ChatMessage[]): string {
  const last = [...messages].reverse().find((m) => m.role === 'assistant')
  return last?.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n').trim() ?? ''
}

function setToolState(ctx: RunContext, toolUseId: string, state: ToolState): void {
  ctx.thread.toolStates[toolUseId] = state
  ctx.emit({ type: 'tool.state', threadId: ctx.thread.id, toolUseId, state })
}

/** The key kept for display carries the same data the model got, cut to the same limit, so a thread does not store a big output twice. */
function capParams(text: ToolText): ToolText {
  if (!text.params) return text
  return { ...text, params: Object.fromEntries(Object.entries(text.params).map(([name, value]) => [name, typeof value === 'string' ? truncateMiddle(value) : value])) }
}

/** An error result: a plain string, or a key that reads in English for the model and is kept for display (BR-18). */
function errorResult(toolUseId: string, text: string | ToolText): ToolResult {
  if (typeof text === 'string') return { type: 'tool_result', tool_use_id: toolUseId, content: text, is_error: true }
  return { type: 'tool_result', tool_use_id: toolUseId, content: translateText('en', text), is_error: true, i18n: text }
}

/**
 * Runs one agent until it stops calling tools. `messages` is the conversation and is appended to in place,
 * so the caller's thread (or subagent run) always holds a valid, append-only history.
 */
export async function runAgent(profile: AgentProfile, messages: ChatMessage[], ctx: RunContext): Promise<string> {
  try {
    return await runLoop(profile, messages, ctx)
  } finally {
    await finishBrowser(ctx, messages)
  }
}

/** An unattended run's browser ends with it (spec 036 AC-3.10); an unattended run leaves the list of hosts it opened in its conversation (AC-6.2). */
async function finishBrowser(ctx: RunContext, messages: ChatMessage[]): Promise<void> {
  const log = browserLogs.get(ctx)
  if (!log || (!log.read && !log.addresses.length)) return
  // The person's browser stays open between answers (owner decision, 2026-12-03): they may sign in or step in, and 5 idle minutes close it.
  const doRun = ctx.runKind?.do === true
  if (!ctx.unattended && !doRun) return
  await ctx.host.request({ action: 'browser.close', run: { threadId: ctx.thread.id, kind: ctx.unattended || doRun ? 'unattended' : 'attended', ...(doRun ? { do: true } : {}), origin: 'desktop' } }).catch(() => {})
  const note = ctx.unattended || doRun ? hostsNote(log.addresses, translate(ctx.language, 'browser.hosts.note')) : ''
  if (!note) return
  const message: ChatMessage = { role: 'assistant', content: [{ type: 'text', text: note }], ts: Date.now() }
  messages.push(message)
  ctx.emit({ type: 'message', scope: ctx.scope, message })
  ctx.persist()
}

async function runLoop(profile: AgentProfile, messages: ChatMessage[], ctx: RunContext): Promise<string> {
  if (!ctx.toolset) await learnWindow(ctx)
  const maxIterations = browserActionsOffered(ctx) ? BROWSER_MAX_TURNS : MAX_ITERATIONS
  const builtins = ctx.toolset ? ctx.toolset.tools : profile.tools.map((name) => builtinToolsByName.get(name)).filter((t): t is ToolDefinition => !!t)
  // Company agents work for their company only: the user's own agents don't delegate to them.
  const delegates = ctx.getSettings().agents.filter((a) => a.id !== profile.id && !a.companyId)
  // Only the top-level agent delegates, so subagents can't fan out without bound. In a company, work goes through
  // the org chart (assign_task, ask_colleague) instead.
  const canDelegate = !ctx.toolset && profile.canDelegate && ctx.depth === 0 && delegates.length > 0 && !ctx.company

  const tools: ToolSpec[] = [
    ...builtins.map((t) => ({ name: t.name, description: t.description, inputSchema: jsonSchemaOf(t.schema) })),
    ...(canDelegate ? [delegateSpec(delegates)] : []),
    ...(ctx.toolset ? [] : appTools(ctx).map((t) => ({ name: t.name, description: t.description, inputSchema: jsonSchemaOf(t.schema) }))),
    ...(profile.allowMcp && !ctx.toolset ? ctx.mcp.toolSpecs() : [])
  ]
  const allowed = new Set(tools.map((t) => t.name))
  const provider = getProvider(profile.provider, ctx.getSettings())
  // Retrieved once per user message: the system prompt then stays fixed across tool iterations (prompt cache).
  const system = ctx.toolset
    ? ctx.toolset.system
    : systemPrompt(profile, ctx, canDelegate, await knowledgeContext(ctx, lastUserText(messages)), await skillsBlockFor(profile, { ...ctx, skillAuthoring: skillAuthoringOffered(ctx) }))

  for (let iteration = 0; iteration < maxIterations && !ctx.signal.aborted; iteration++) {
    if (ctx.beforeCall && !ctx.beforeCall()) break
    const turn = await provider.streamTurn({
      model: profile.model,
      // In a spoken conversation every second of thinking is dead air: answer fast, think little.
      effort: ctx.depth === 0 && ctx.thread.channel === 'voice' ? 'low' : profile.effort,
      system,
      tools,
      messages: compactHistory(frameAutomatic(expandAttachments(messages, ctx.attachments))),
      signal: ctx.signal,
      onText: (text) => ctx.emit({ type: 'stream.text', scope: ctx.scope, text }),
      onThinking: (text) => ctx.emit({ type: 'stream.thinking', scope: ctx.scope, text }),
      onToolStart: (id, name) => ctx.emit({ type: 'stream.tool', scope: ctx.scope, id, name })
    })

    const toolUses = turn.content.filter((b): b is ToolUse => b.type === 'tool_use')
    let notice: string | undefined
    if (turn.stopReason === 'refusal') notice = turn.stopDetail ? translate(ctx.language, 'run.refusedWith', { detail: turn.stopDetail }) : translate(ctx.language, 'run.refused')
    else if (turn.stopReason === 'max_tokens') notice = translate(ctx.language, 'run.maxTokens')
    if (turn.notice) notice = notice ? `${notice}\n${turn.notice}` : turn.notice

    const assistant: ChatMessage = {
      role: 'assistant',
      content: turn.content,
      raw: turn.raw,
      provider: profile.provider,
      model: turn.model,
      usage: turn.usage,
      ts: Date.now(),
      ...(notice ? { notice } : {})
    }
    messages.push(assistant)
    if (turn.usage) ctx.onUsage?.(turn.usage, profile.provider, turn.model || profile.model)
    ctx.emit({ type: 'message', scope: ctx.scope, message: assistant })
    ctx.persist()

    // A refusal can cut a tool call off mid-input: never run that turn's tools.
    if (toolUses.length === 0 || turn.stopReason === 'refusal') break

    const results: ToolResult[] =
      turn.stopReason === 'max_tokens'
        ? toolUses.map((use) => errorResult(use.id, { key: 'tool.truncatedInput' }))
        : await Promise.all(toolUses.map((use) => executeTool(use, allowed, profile, messages, ctx)))

    const toolMessage: ChatMessage = { role: 'user', content: results, ts: Date.now() }
    messages.push(toolMessage)
    ctx.emit({ type: 'message', scope: ctx.scope, message: toolMessage })
    ctx.persist()
  }
  return finalText(messages)
}

async function executeTool(
  use: ToolUse,
  allowed: Set<string>,
  profile: AgentProfile,
  messages: ChatMessage[],
  ctx: RunContext
): Promise<ToolResult> {
  if (ctx.signal.aborted) {
    setToolState(ctx, use.id, { status: 'denied', note: translate(ctx.language, 'approval.note.cancelled') })
    return errorResult(use.id, { key: 'tool.cancelled' })
  }
  if (!allowed.has(use.name)) {
    setToolState(ctx, use.id, { status: 'error', note: translate(ctx.language, 'toolstate.unavailable') })
    return errorResult(use.id, { key: 'tool.unavailable', params: { name: use.name } })
  }
  if (use.name === DELEGATE_TOOL) return delegate(use, ctx)

  const builtin = ctx.toolset ? ctx.toolset.tools.find((t) => t.name === use.name) : (builtinToolsByName.get(use.name) ?? appTools(ctx).find((t) => t.name === use.name))
  let input: unknown = use.input
  if (builtin) {
    // Inputs stream eagerly and aren't validated server-side, so validate before running anything.
    const parsed = builtin.schema.safeParse(use.input)
    if (!parsed.success) {
      setToolState(ctx, use.id, { status: 'error', note: translate(ctx.language, 'toolstate.invalidInput') })
      return errorResult(use.id, JSON.stringify({ INVALID_JSON: JSON.stringify(use.input), issues: parsed.error.issues }))
    }
    input = parsed.data
    // Built-in tools act on the workspace; don't ask the user to approve something that can't run.
    if (!builtin.standalone && !ctx.thread.workspace) {
      setToolState(ctx, use.id, { status: 'error', note: translate(ctx.language, 'toolstate.noWorkspace') })
      return errorResult(use.id, { key: 'tool.cwd.notSelected' })
    }
  }

  // What a tool with its own audit action reports (ids and counts), kept for whichever outcome ends the call.
  const audited: AuditDetail = {}
  const toolContext = {
    reportAudit: (detail: AuditDetail) => void Object.assign(audited, detail),
    workspace: ctx.thread.workspace,
    signal: ctx.signal,
    settings: ctx.getSettings(),
    language: ctx.language,
    host: ctx.host,
    knowledge: ctx.knowledge,
    skills: offersSkills({ ownerTurn: ctx.ownerTurn }) ? ctx.skills : undefined,
    catalog: ctx.catalog,
    threadId: ctx.thread.id,
    agentId: profile.id,
    saveRoutines: ctx.saveRoutines,
    sendTelegram: ctx.sendTelegram,
    whatsapp: ctx.whatsapp ?? undefined,
    summarise: ctx.summarise,
    company: ctx.company ?? undefined,
    authoring: ctx.authoring ?? undefined,
    home: ctx.home ?? undefined,
    inboxDir: ctx.inboxDir,
    attachments: ctx.attachments,
    search: ctx.search,
    mcp: ctx.mcpConnect,
    // The read tool needs its port in the call too (spec 050); the write port only where the tools are offered (spec 053).
    calendars: ctx.calendars ?? undefined,
    calendarsWrite: ctx.calendarsWrite ?? undefined,
    spotify: ctx.spotify ?? undefined,
    media: ctx.media ?? undefined,
    inputs: ctx.inputs,
    inputOrigin: inputOriginOf({ unattended: ctx.unattended, inCompany: Boolean(ctx.company), depth: ctx.depth, channel: ctx.inputChannel }),
    followups: ctx.followups ?? undefined,
    routineJudge: ctx.routineJudge,
    sendTelegramPhoto: ctx.sendTelegramPhoto,
    runKind: ctx.runKind,
    depth: ctx.depth,
    doNeedsPerson: ctx.doNeedsPerson,
    personTexts: ctx.runKind?.kind === 'unattended' ? [] : personTextsOf(messages),
    browserLog: browserLogOf(ctx)
  }
  const failed = (error: unknown, note: 'toolstate.invalidInput' | 'toolstate.failed'): ToolResult => {
    setToolState(ctx, use.id, { status: 'error', note: translate(ctx.language, note) })
    return errorResult(use.id, error instanceof ToolError ? error.text : { key: 'tool.error', params: { data: (error as Error).message } })
  }
  // A Do run asks at every acting step of the browser like `publish`: a per-run elevation, no tool's declared risk changes (057 BR-16, AC-6.17).
  const risk = effectiveRisk(ctx.runKind?.do ? 'do' : 'other', use.name, builtin?.risk ?? 'exec')
  // A Do run's acting step is audited as `browser.act` with host and role only (057 AC-6.18).
  const auditAction = builtin?.auditAction ?? (ctx.runKind?.do ? builtin?.doAuditAction : undefined)
  // A call that ends before the card is an outcome too (029 AC-6.4): same dedicated action, same ids-and-counts detail.
  const failedBeforeCard = (error: unknown, note: 'toolstate.invalidInput' | 'toolstate.failed'): ToolResult => {
    if (auditAction) toolTrail({ risk, name: use.name, input, threadId: ctx.thread.id, agentId: profile.id, note: '' }, 'error', 'tool.run', { action: auditAction, detail: { ...audited } })
    return failed(error, note)
  }
  if (builtin?.validate) {
    try {
      await builtin.validate(input, toolContext)
    } catch (error) {
      // A `ToolError` from `validate` is the input being refused; anything else is the tool failing.
      return failedBeforeCard(error, error instanceof ToolError ? 'toolstate.invalidInput' : 'toolstate.failed')
    }
  }
  const preview = builtin?.preview ? await builtin.preview(input, toolContext).catch(() => undefined) : undefined
  if (builtin?.previewRequired && !preview) return failedBeforeCard(new ToolError('tool.company.noPreview'), 'toolstate.failed')
  // A Do step whose card cannot be built is denied, never asked as the raw call (057 AC-6.17).
  if (ctx.runKind?.do && builtin?.doAuditAction && builtin.preview && !preview) return failedBeforeCard(new ToolError('tool.browser.act.noCard'), 'toolstate.failed')
  const authorization = await authorize({
    settings: ctx.getSettings(),
    language: ctx.language,
    threadId: ctx.thread.id,
    subagentId: ctx.scope.subagentId,
    toolUseId: use.id,
    toolName: use.name,
    risk,
    input,
    workspace: ctx.thread.workspace,
    taskContext: lastUserText(messages),
    // A company agent works alone: writing in its own vault (its workspace) doesn't wait for anyone. Commands still ask,
    // and anything that goes out goes through its boss and the user (publish).
    autoApprove: [...(ctx.company ? [...(profile.autoApproveTools ?? []), ...COMPANY_AUTO_APPROVE] : (profile.autoApproveTools ?? [])), ...(ctx.autoApprove ?? [])],
    preview,
    alwaysAsk: builtin?.alwaysAsk?.(input, toolContext) ?? false,
    askNote: builtin?.alwaysAskNote,
    standing: standingOf(builtin, input, toolContext, preview),
    rememberSiteAllow: ctx.rememberSiteAllow,
    webRead: browserLogOf(ctx).read,
    signal: ctx.signal,
    broker: ctx.approvals,
    setState: (status, note) => setToolState(ctx, use.id, { status, note }),
    rememberAlwaysAllow: ctx.rememberAlwaysAllow,
    boss: bossOf(ctx),
    // Read fresh: the person may turn test mode on or off while a member is working.
    testMode: isTestMode(ctx.company ? ctx.getSettings().companies.find((c) => c.id === ctx.company?.company.id) : undefined)
  })
  const trail = (outcome: 'ok' | 'denied' | 'error', action: string): void => {
    // A Do step records what became of its card: allowed, denied, expired or cancelled (057 AC-6.18).
    const decided = authorization.allowed ? 'allowed' : authorization.expired ? 'expired' : ctx.signal.aborted ? 'cancelled' : 'denied'
    const own = auditAction ? { action: auditAction, detail: { ...audited, ...(authorization.via ? { via: authorization.via } : {}), ...(!builtin?.auditAction ? { outcome: decided } : {}) } } : undefined
    toolTrail({ risk, name: use.name, input, threadId: ctx.thread.id, agentId: profile.id, note: authorization.note }, outcome, action, own)
  }
  if (!authorization.allowed) {
    trail('denied', 'tool.authorize')
    setToolState(ctx, use.id, { status: 'denied', note: authorization.note })
    return errorResult(use.id, authorization.denial)
  }

  setToolState(ctx, use.id, { status: 'running', note: authorization.note })
  try {
    let content: string
    let isError = false
    let said: ToolText | undefined
    if (builtin) {
      // Fresh settings: they may have changed while the call waited for approval.
      content = await builtin.run(input, { ...toolContext, settings: ctx.getSettings(), reportText: (text) => (said = capParams(text)) })
    } else {
      const result = await ctx.mcp.call(use.name, input, ctx.signal)
      content = result.text
      isError = result.isError
    }
    trail(isError ? 'error' : 'ok', 'tool.run')
    setToolState(ctx, use.id, { status: isError ? 'error' : 'done', note: authorization.note })
    return { type: 'tool_result', tool_use_id: use.id, content: truncateMiddle(content, builtin?.maxResultChars), ...(isError ? { is_error: true } : {}), ...(said ? { i18n: said } : {}) }
  } catch (error) {
    const text: ToolText | string = error instanceof ToolError ? error.text : { key: 'tool.error', params: { data: (error as Error).message } }
    trail('error', 'tool.run')
    setToolState(ctx, use.id, { status: 'error', note: authorization.note })
    return errorResult(use.id, text)
  }
}

async function delegate(use: ToolUse, ctx: RunContext): Promise<ToolResult> {
  const parsed = DelegateInput.safeParse(use.input)
  if (!parsed.success) {
    setToolState(ctx, use.id, { status: 'error', note: translate(ctx.language, 'toolstate.invalidInput') })
    return errorResult(use.id, JSON.stringify({ INVALID_JSON: JSON.stringify(use.input) }))
  }
  const { agent, title, task } = parsed.data
  const profile = ctx.getSettings().agents.find((a) => a.id === agent)
  if (!profile) {
    setToolState(ctx, use.id, { status: 'error', note: translate(ctx.language, 'toolstate.unknownAgent') })
    return errorResult(use.id, { key: 'tool.delegate.noAgent', params: { agent } })
  }

  const run: SubagentRun = {
    id: use.id,
    agentId: profile.id,
    agentName: profile.name,
    title,
    task,
    status: 'running',
    startedAt: Date.now(),
    messages: [{ role: 'user', content: [{ type: 'text', text: task }], ts: Date.now() }]
  }
  ctx.thread.subagents[use.id] = run
  ctx.emit({ type: 'subagent.started', threadId: ctx.thread.id, run })
  setToolState(ctx, use.id, { status: 'running', note: profile.name })
  ctx.persist()

  try {
    const result = await runAgent(profile, run.messages, {
      ...ctx,
      scope: { threadId: ctx.thread.id, subagentId: use.id },
      depth: ctx.depth + 1,
      forcedSkill: undefined
    })
    run.status = ctx.signal.aborted ? 'cancelled' : 'done'
    setToolState(ctx, use.id, { status: run.status === 'done' ? 'done' : 'denied', note: profile.name })
    return {
      type: 'tool_result',
      tool_use_id: use.id,
      content: truncateMiddle(result || '(the subagent finished without a text answer)')
    }
  } catch (error) {
    run.status = ctx.signal.aborted ? 'cancelled' : 'error'
    setToolState(ctx, use.id, { status: 'error', note: profile.name })
    return errorResult(use.id, { key: 'tool.delegate.failed', params: { name: profile.name, error: (error as Error).message } })
  } finally {
    run.endedAt = Date.now()
    ctx.emit({ type: 'subagent.finished', threadId: ctx.thread.id, subagentId: use.id, status: run.status })
    ctx.persist()
  }
}
