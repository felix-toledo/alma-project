import * as z from 'zod/v4'
import { translateText, type MessageKey, type ParamsArg } from '../../shared/i18n/messages'
import type { RoutineJudgePort } from '../../shared/routines/judge'
import type { AgentProfile, HostRequest, Language, McpServerStatus, PendingApproval, ProviderId, Routine, Settings, ToolText } from '../../shared/types'
import type { AttachmentReader } from '../attachments/store'
import type { RecentMessage } from '../channels/whatsapp'
import type { CompanyEngine } from '../company/engine'
import type { Company } from '../../shared/types'
import type { KnowledgeBase } from '../knowledge/base'
import type { HomeService } from '../home'
import type { SkillsReader } from '../skills-reader'
import type { FollowupHost } from '../../shared/followup/tool'
import type { SearchHost } from './search/types'
import type { MailGateway } from './email'
import type { RunKind } from '../../shared/browser/offers'
import type { InputOrigin, InputOutcome, InputRequestSpec } from '../../shared/input/request'
import type { ListResult } from '../../shared/calendar/format'
import type { CatalogEntry } from '../../shared/mcp-catalog'
import type { CalendarWritePort } from '../calendar/google/write-port'
import type { MediaSessionPort } from '../media/session'
import type { SpotifyToolPort } from '../spotify/port'

/**
 * read: never needs approval. write/exec: go through the approval policy.
 * memory: Alma's own notes in the vault (memories, knowledge); written without asking, blocked only in read-only mode.
 * home: everyday control of the house (lights, plugs, scenes, the plan); like memory, never asks.
 * publish: acts on the outside world in the user's name, so the user approves every single call (the one exception: a per-site «Always allow», spec 037 BR-15).
 * browse: clicks and types in Alma's own browser window (spec 037); never asks, denied in read-only mode, not offered to runs nobody watches.
 */
export type ToolRisk = 'read' | 'write' | 'exec' | 'memory' | 'publish' | 'home' | 'browse'

/** Work only the main process can do (it owns windows and the browser session). */
export interface Host {
  request(request: HostRequest): Promise<{ ok: boolean; message: string }>
}

/** The language of the run a tool call belongs to. Contexts built by hand (tests) carry none and read as Spanish. */
export const languageOf = (ctx: Pick<ToolContext, 'language' | 'settings'>): Language => ctx.language ?? ctx.settings?.language ?? 'es'

/** Scalars only: what a tool may put in the audit line of its own (ids and counts, never what the person wrote). */
export type AuditDetail = Record<string, string | number | boolean | null>

/** What `calendar_list_events` may use of the calendar service (spec 050): it can read events and nothing else, never an address. */
export interface CalendarToolPort {
  zone(): string
  eventsBetween(range: { from: Date; to: Date }, opts: { calendars?: string[] }, signal: AbortSignal): Promise<ListResult>
}

/** What `create_company` / `edit_company` need from the shell (spec 029): injected so tests fake all of it. */
export interface CompanyAuthoringHost {
  /** The base of `<parent>\Empresas\`. */
  defaultVaultPath: string
  folderHasFiles(path: string): Promise<boolean>
  initVault(path: string): Promise<void>
  /** `update` is applied to the live settings at once (no await in between), so a save never overwrites what changed while the run waited. */
  save(update: (current: Settings) => { companies: Company[]; agents: AgentProfile[]; vaults?: string[]; routines?: Routine[] }): void
  /** Per run, created fresh with the run. */
  calls: { create: number }
}

/** What `connect_mcp` needs from the MCP manager (spec 052). Not part of `McpToolPort`: no other tool may reach it. */
export interface McpConnectPort {
  waitFor(name: string, signal: AbortSignal, ms: number): Promise<McpServerStatus>
  /** Starts the browser login of a server that answered 401 (spec 051 AC-3.12: the allowed card is the person's action). */
  startLogin?(name: string): Promise<'started' | 'unavailable'>
}

/** What a consumer's tool uses to ask the person for input (spec 054). The value never comes back through it. */
export interface InputPromptPort {
  /** Resolves when the request is answered, cancelled or expired. Never carries the value. */
  raise(spec: InputRequestSpec, origin: InputOrigin, signal: AbortSignal): Promise<InputOutcome>
}

/** Per run (spec 036). */
export interface BrowserLog {
  /** The addresses the run asked to open, in order. */
  addresses: string[]
  /** A page was read: approval cards of the run carry the reminder (AC-5.6). */
  read: boolean
  /** The provider notice of a screenshot was shown in this run. */
  noticed: boolean
  /** Spec 037 AC-3.13: references whose first typing was refused as a secret field, and whether the hand-over was offered after that. */
  refused?: Set<string>
  handoffOffered?: boolean
}

export interface ToolContext {
  workspace: string
  signal: AbortSignal
  settings: Settings
  /** The language of the run this call belongs to, fixed when the run started. */
  language?: Language
  /** Set by the agent: gets the key of a result written through `toolText`, to store it for display. */
  reportText?(text: ToolText): void
  /** Set by the agent for a tool with an `auditAction`: adds ids and counts to that tool's audit line, whatever the outcome. */
  reportAudit?(detail: AuditDetail): void
  host: Host
  /** The active vault, if any. */
  knowledge?: KnowledgeBase | null
  threadId?: string
  /** The agent running the tool. */
  agentId?: string
  /** Read-only view of the skills folder (spec 056); absent where skills are not offered. */
  skills?: SkillsReader
  /** The bundled MCP catalog (spec 056); `connect_mcp` proposes its entries first. */
  catalog?: readonly CatalogEntry[]
  /** Spec 058: the cheap judge of "is this routine the same as a saved one"; absent means the code fallback decides. */
  routineJudge?: RoutineJudgePort
  /** Persists the routine list (main owns settings). */
  saveRoutines?(routines: Routine[]): void
  /** Sends a message to the user's own Telegram chat; false if Telegram isn't connected. */
  sendTelegram?(text: string): Promise<boolean>
  /** Set when the agent works in a company: its seat in the org chart. `noAsk`: it's answering a colleague. */
  company?: { company: Company; memberId: string; engine: CompanyEngine; noAsk?: boolean }
  /** The house, when domotica is turned on. */
  home?: HomeService
  /** Where pictures the user sent are saved (look_at_image may read them). */
  inboxDir?: string
  /** Sends a picture to the user's own Telegram chat; false if Telegram isn't connected. */
  sendTelegramPhoto?(jpeg: Buffer, caption: string): Promise<boolean>
  /** The attachments store, for `read_attachment` (spec 030): ids in, files out, no listing. */
  attachments?: AttachmentReader
  /** Present only in a run the owner talks to (spec 050 BR-12). */
  calendars?: CalendarToolPort
  /** Present only where the Spotify tools are offered (spec 046): the person's own login, never a token. */
  spotify?: SpotifyToolPort
  /** Present where the music tools are offered (spec 046 Step 1): the Windows media session, no account involved. */
  media?: MediaSessionPort
  /** Present only where the calendar write tools are offered (spec 053 AC-5.9): events only, never a token. */
  calendarsWrite?: CalendarWritePort
  /** Present only in a run that may create or edit companies (spec 029). */
  authoring?: CompanyAuthoringHost
  /** Web search state shared by every run (spec 044): the rests, the monthly spend and the rejected-key notice. */
  search?: SearchHost
  /** Spec 035: the follow-ups, present only in an attended run (plan §12 O-7). */
  followups?: FollowupHost
  /** What `connect_mcp` needs from the MCP manager (spec 052): the state a server reaches after it was saved. */
  mcp?: McpConnectPort
  /** The mail network seam (spec 049); absent means the real one. Tests pass a fake. */
  mail?: MailGateway
  /** Requests for input (spec 054); absent in tests and unattended runs: a tool that needs it fails with a plain error. */
  inputs?: InputPromptPort
  /** Where the run started, for `inputs.raise`. */
  inputOrigin?: InputOrigin
  /** Spec 036: how the run began (attended or not, asked for or not, the channel). Absent means an attended desktop run. */
  runKind?: RunKind
  /** 0 for the person's own agent, more for a helper agent (spec 046 AC-6.5: a helper never installs). Absent means 0. */
  depth?: number
  /** A Do run (spec 057 AC-6.27): true when nobody is watching, so the hand-over is not possible; the card says so and the run ends. */
  doNeedsPerson?(): boolean
  /** Spec 036 AC-4.9: what the person themself wrote in this conversation; never a tool result, a page or an automatic notice. */
  personTexts?: string[]
  /** Spec 036: what the browser tools of this run did, created with the run (hosts for the unattended note, whether a page was read, whether the provider notice was shown). */
  browserLog?: BrowserLog
  /** Spec 036 AC-7.5: shows the one-time notice of the provider that receives a screenshot; absent where there is no one to show it to. */
  providerNotice?(provider: ProviderId): Promise<void>
  /** Spec 043 AC-5.5: the quarantined summariser's call (no tools); absent when no model is available. */
  summarise?(framedTexts: string[]): Promise<string>
  /** The user's linked WhatsApp, when it's turned on. */
  whatsapp?: {
    resolve(to: string): Promise<{ jid: string; label: string }>
    send(jid: string, text: string): Promise<void>
    recentMessages(from?: string, limit?: number): RecentMessage[]
  }
}

export interface ToolDefinition<I = unknown> {
  name: string
  description: string
  risk: ToolRisk
  /** True for tools that don't touch the conversation's workspace folder (vault, routines), so none is needed. */
  standalone?: boolean
  schema: z.ZodType<I>
  run(input: I, ctx: ToolContext): Promise<string>
  /** What the user sees in the approval card besides the raw input. */
  preview?(input: I, ctx: ToolContext): Promise<PendingApproval['preview']>
  /** Runs after the Zod parse and before preview and approval; a `ToolError` ends the call with no card. */
  validate?(input: I, ctx: ToolContext): Promise<void>
  /** Fail closed: with no preview (missing or failed) the call errors instead of asking. */
  previewRequired?: boolean
  /** The call must ask whatever the mode and the stored allowances say (spec 041 BR-8); decided from the input and the live settings, never from the model's words. */
  alwaysAsk?(input: I, ctx: ToolContext): boolean
  /** The note of the card of an `alwaysAsk` call, when the settings note does not fit (spec 046 AC-6.2). */
  alwaysAskNote?: MessageKey
  /** A `publish` call that needs no card because the person chose «Always allow» for this site and kind (spec 037 BR-15); decided from the input, the card's facts and the live settings, never from the model's words. A throw means ask. */
  standingAllow?(input: I, ctx: ToolContext, preview?: PendingApproval['preview']): boolean
  /** Every outcome (including a call refused by `validate` or a missing required preview, before any card) is audited under this action, with the detail the tool reports, instead of the generic `tool.authorize` / `tool.run`. */
  auditAction?: string
  /** The same, only in a Do run (spec 057 AC-6.18): the tool keeps its ordinary audit everywhere else. */
  doAuditAction?: string
  /** The run cuts a result to the middle at this many characters instead of the default; only for a tool whose own limit is higher (`read_attachment`). */
  maxResultChars?: number
}

/**
 * An error whose message goes back to the model as an `is_error` tool result. It is always built from a dictionary
 * key: it reads in English for the model and keeps the key so the card can show it in the person's language.
 */
export class ToolError extends Error {
  readonly text: ToolText
  constructor(key: MessageKey, params?: ToolText['params'], options?: ErrorOptions) {
    const text: ToolText = { key, ...(params ? { params } : {}) }
    super(translateText('en', text), options)
    this.text = text
  }
}

/** An error as the person reads it: a `ToolError` in the app language, any other error as it is (the model reads `message`, English). */
export function shownError(error: Error, language: Language): string {
  return error instanceof ToolError ? translateText(language, error.text) : error.message
}

/** The same as `toolText` for a `ToolText` that was built elsewhere (the company engine returns them). */
export function sayText(ctx: Pick<ToolContext, 'reportText'>, text: ToolText): string {
  ctx.reportText?.(text)
  return translateText('en', text)
}

/** A tool result written by Alma: English for the model, and the key reported so the card shows it translated. */
export function toolText<K extends MessageKey>(ctx: Pick<ToolContext, 'reportText'>, key: K, ...params: ParamsArg<K>): string {
  const text: ToolText = { key, ...(params[0] ? { params: params[0] as ToolText['params'] } : {}) }
  ctx.reportText?.(text)
  return translateText('en', text)
}

export function defineTool<S extends z.ZodType>(tool: {
  name: string
  description: string
  risk: ToolRisk
  standalone?: boolean
  schema: S
  run(input: z.infer<S>, ctx: ToolContext): Promise<string>
  preview?(input: z.infer<S>, ctx: ToolContext): Promise<PendingApproval['preview']>
  validate?(input: z.infer<S>, ctx: ToolContext): Promise<void>
  previewRequired?: boolean
  alwaysAsk?(input: z.infer<S>, ctx: ToolContext): boolean
  alwaysAskNote?: MessageKey
  standingAllow?(input: z.infer<S>, ctx: ToolContext, preview?: PendingApproval['preview']): boolean
  auditAction?: string
  doAuditAction?: string
  maxResultChars?: number
}): ToolDefinition {
  return tool as unknown as ToolDefinition
}

/** JSON Schema for a tool's input, as both providers expect it. */
export function jsonSchemaOf(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>
  return asObjectSchema(rest)
}

/**
 * Providers want a tool's input as a JSON object schema (Claude rejects one without a top-level `type`), but a Zod
 * union serializes as a bare anyOf/oneOf. Merge its variants into one object: every field any variant has, required
 * only if every variant requires it. The tool still validates the real input with its own Zod schema when it runs.
 */
export function asObjectSchema(schema: Record<string, unknown>): Record<string, unknown> {
  if (schema.type === 'object') return schema
  const variants = (schema.anyOf ?? schema.oneOf) as Record<string, unknown>[] | undefined
  if (!Array.isArray(variants)) return { ...schema, type: 'object', properties: schema.properties ?? {} }
  const properties: Record<string, Record<string, unknown>> = {}
  let required: string[] | undefined
  for (const variant of variants) {
    for (const [key, prop] of Object.entries((variant.properties ?? {}) as Record<string, Record<string, unknown>>)) {
      const prev = properties[key]
      if (!prev) properties[key] = prop
      else if ('const' in prop) {
        const { const: first, ...rest } = prev
        const values = new Set([...((prev.enum as unknown[] | undefined) ?? ('const' in prev ? [first] : [])), prop.const])
        properties[key] = { ...rest, enum: [...values] }
      }
    }
    const req = (variant.required as string[] | undefined) ?? []
    required = required === undefined ? [...req] : required.filter((k) => req.includes(k))
  }
  return {
    type: 'object',
    ...(schema.description ? { description: schema.description } : {}),
    properties,
    ...(required?.length ? { required } : {})
  }
}

const MAX_RESULT_CHARS = 24_000

/** Keeps the start and end of long outputs, which is where errors and summaries usually are. */
export function truncateMiddle(text: string, max = MAX_RESULT_CHARS): string {
  if (text.length <= max) return text
  const half = Math.floor(max / 2)
  return `${text.slice(0, half)}\n\n… [${text.length - max} characters omitted] …\n\n${text.slice(-half)}`
}
