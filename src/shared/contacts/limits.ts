// Caps on what a non-owner can send (spec 043 Q15): text length, inbox size, messages per minute per sender.
export const INCOMING_CAP = 2000
export const INBOX_CAP = 200
export const SENDER_RATE = { perMinute: 10 } as const
const WINDOW_MS = 60_000

/** AC-5.4: cut at 2000 UTF-16 units without leaving half of a surrogate pair. */
export function cutIncoming(text: string): string {
  if (text.length <= INCOMING_CAP) return text
  const last = text.charCodeAt(INCOMING_CAP - 1)
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? INCOMING_CAP - 1 : INCOMING_CAP)
}

/**
 * AC-7.2, C8: admits up to 10 messages in the last minute. `flood` is true only for the first message refused in a burst
 * (so the audit and the heads-up happen once). Attempts refused count too, so a flood that never stops stays refused.
 * A clock that moved backwards admits nothing new until it catches up.
 */
export function admitSender(history: readonly number[], now: number): { admit: boolean; flood: boolean; history: number[] } {
  const newest = history.length ? Math.max(...history) : -Infinity
  const recent = history.filter((t) => now - t < WINDOW_MS && t <= now)
  const next = [...recent, now].slice(-(SENDER_RATE.perMinute * 5))
  if (now < newest) return { admit: false, flood: false, history: [...history] }
  return { admit: recent.length < SENDER_RATE.perMinute, flood: recent.length === SENDER_RATE.perMinute, history: next }
}
