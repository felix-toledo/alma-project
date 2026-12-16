// Who may answer a request for input, and what each channel may carry (spec 054). Pure: no I/O.
import type { MessageKey } from '../i18n/messages'

/** Structurally a `ToolText`; declared here so `types.ts` can import this file without a cycle. */
export interface InputLabel {
  key: MessageKey
  params?: Record<string, string | number>
}

export type InputKind = 'secret' | 'choice' | 'value'
export type InputOutcome = 'given' | 'cancelled' | 'expired'
export type InputOrigin = 'desktop' | 'telegram' | 'whatsapp' | 'voice' | 'remote' | 'company' | 'subagent' | 'unattended'

export const INPUT_LIMITS = { waitMs: 600_000, perDestination: 3 } as const

export interface InputRequestSpec {
  kind: InputKind
  /** Created by the consumer's own host (main), never by the model. */
  requestId: string
  /** What it is for: a dictionary key, never the model's text. */
  label: InputLabel
  /** Shown to the person; built by the code that owns the destination. */
  destination: { host: string; slot?: string }
  /** Kind `choice` only. */
  options?: string[]
}

export interface OpenRequest {
  requestId: string
  kind: InputKind
  surfaces: ('desktop' | 'telegram' | 'whatsapp')[]
  openedAt: number
}

export interface IncomingMessage {
  fromOwner: boolean
  text: string | null
  /** The text came from a transcribed voice note: a spoken secret is never a secret reply. */
  viaVoice?: boolean
  cancelPressed?: boolean
}

export type ReplyVerdict = 'secret-reply' | 'cancel' | 'ordinary'

/** Is this message the reply of the open request? Only the owner's plain text answers a `secret`; a command is not special. */
export function decideReply(open: OpenRequest | null, incoming: IncomingMessage): ReplyVerdict {
  if (!open || !incoming.fromOwner) return 'ordinary'
  if (incoming.cancelPressed) return 'cancel'
  if (open.kind !== 'secret' || incoming.text === null || incoming.viaVoice) return 'ordinary'
  return 'secret-reply'
}

/** A reply in the WhatsApp self chat answers a choice only when it is exactly one of the printed numbers (no spaces, no zero padding, no words). */
export function choiceIndexOf(options: readonly string[], text: string): number | null {
  const index = options.findIndex((_, i) => text === String(i + 1))
  return index < 0 ? null : index
}

export function canRaise(state: { openInChat: boolean; attemptsForDestination: number }): { ok: true } | { ok: false; reason: 'busy' | 'limit' } {
  if (state.openInChat) return { ok: false, reason: 'busy' }
  if (state.attemptsForDestination >= INPUT_LIMITS.perDestination) return { ok: false, reason: 'limit' }
  return { ok: true }
}

const SECRET_ORIGINS: readonly InputOrigin[] = ['desktop', 'telegram']

export function channelAllowsSecret(origin: InputOrigin): boolean {
  return SECRET_ORIGINS.includes(origin)
}

/** The one line the thread keeps for an outcome (spec 054 AC-4.2). */
export const inputOutcomeText = (outcome: InputOutcome): InputLabel => ({ key: `input.outcome.${outcome}` })

/** The origin a run reports: what is not a person's own run on a channel is refused first (spec 054 AC-6.1). */
export function inputOriginOf(run: { unattended?: boolean; inCompany?: boolean; depth: number; channel?: InputOrigin }): InputOrigin {
  if (run.unattended) return 'unattended'
  if (run.inCompany) return 'company'
  if (run.depth > 0) return 'subagent'
  return run.channel ?? 'desktop'
}
