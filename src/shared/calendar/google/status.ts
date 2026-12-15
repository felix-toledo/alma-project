import type { CalendarStatus } from '../types'

export type AccountOutcome = { ok: true } | { ok: false; reason: 'invalid_grant' | 'network' | 'forbidden' | 'error' }

/** AC-3.2, AC-3.4: a grant that no longer works needs the person; the network says nothing about it. */
export function nextAccountStatus(prev: CalendarStatus, outcome: AccountOutcome): CalendarStatus {
  if (outcome.ok) return 'ok'
  if (outcome.reason === 'invalid_grant') return 'needs-reconnect'
  if (outcome.reason === 'network') return prev === 'ok' || prev === 'offline' ? 'offline' : prev
  return 'error'
}

/** One desktop notice per account until it is reconnected or removed (AC-3.2). */
export const shouldNotifyReconnect = (noticed: ReadonlySet<string>, account: string): boolean => !noticed.has(account)
