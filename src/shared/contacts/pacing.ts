// WhatsApp pacing for automatic replies to non-owners (spec 043 Q14, BR-5, BR-6). Never a fixed interval; all of it pure.
export const PACING = {
  readWaitMs: [3000, 10_000],
  typingMsPerChar: [40, 60],
  typingMaxMs: 8000,
  perContactGapMs: 30_000,
  perHourCap: 20,
  staleMs: 120_000
} as const

/** AC-6.1: a random wait before "composing" and a typing time that follows the length. Floats on purpose: two plans never repeat. */
export function planReply(input: { chars: number; random: () => number }): { waitMs: number; typingMs: number } {
  const [w0, w1] = PACING.readWaitMs
  const [t0, t1] = PACING.typingMsPerChar
  const waitMs = w0 + input.random() * (w1 - w0)
  const typingMs = Math.min(PACING.typingMaxMs, Math.max(0, input.chars) * (t0 + input.random() * (t1 - t0)))
  return { waitMs, typingMs }
}

const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

/** A window may cross midnight (22:00 to 07:00). From equal to To is no window. */
export function inQuietWindow(window: { from: string; to: string } | null, clock: Date): boolean {
  if (!window) return false
  const from = minutes(window.from)
  const to = minutes(window.to)
  const at = clock.getHours() * 60 + clock.getMinutes()
  if (from === to) return false
  return from < to ? at >= from && at < to : at >= from || at < to
}

export type ReplyVerdict = { send: true } | { send: false; reason: 'stale' | 'gap' | 'hourly-cap' | 'quiet-window' }

/** AC-6.2, AC-6.3, AC-6.4, AC-6.7: whether an automatic reply may go out now. A clock that moved backwards counts as too soon. */
export function replyDecision(input: {
  now: number
  inboundAt: number
  lastReplyToContactAt?: number
  repliesLastHour: number
  quiet: { from: string; to: string } | null
  clock: Date
}): ReplyVerdict {
  if (input.now - input.inboundAt >= PACING.staleMs) return { send: false, reason: 'stale' }
  if (inQuietWindow(input.quiet, input.clock)) return { send: false, reason: 'quiet-window' }
  if (input.lastReplyToContactAt !== undefined && input.now - input.lastReplyToContactAt < PACING.perContactGapMs) return { send: false, reason: 'gap' }
  if (input.repliesLastHour >= PACING.perHourCap) return { send: false, reason: 'hourly-cap' }
  return { send: true }
}

const MARKDOWN_LINK = /\[([^\]]*)\]\([^)]*\)/g
const SCHEME_LINK = /\b(?:https?|hxxps?|ftp|file):\/\/\S+|\bwww\.\S+/gi
const BARE_DOMAIN = /\b(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?/gi

/** AC-6.5: the first reply carries no link in any form. */
export function stripLinks(reply: string): string {
  return reply
    .replace(MARKDOWN_LINK, '$1')
    .replace(SCHEME_LINK, '')
    .replace(BARE_DOMAIN, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

export const MARK = '🤖 '

/** AC-6.8: the robot mark on every automatic reply, and the disclosure line on the first one to a contact. */
export function withMark(reply: string, firstReply: boolean, disclosure: string): string {
  return `${MARK}${firstReply ? `${disclosure}\n` : ''}${reply}`
}
