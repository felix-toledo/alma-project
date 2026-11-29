// Quiet hours (spec 035 AC-3.1, AC-3.2): the clock, plus Windows Focus when it can be read.

export type FocusState = 'on' | 'off' | 'unknown'

const minutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

/** Whether `now` is inside the window; `focus` on counts as quiet, off or unknown leaves it to the clock (AC-3.2). */
export function inQuietHours(now: Date, quiet: { from: string; to: string }, focus: FocusState): boolean {
  if (focus === 'on') return true
  const at = now.getHours() * 60 + now.getMinutes()
  const from = minutes(quiet.from)
  const to = minutes(quiet.to)
  // An empty window (from equals to) is never quiet; a window with from after to crosses midnight.
  if (from === to) return false
  return from < to ? at >= from && at < to : at >= from || at < to
}
