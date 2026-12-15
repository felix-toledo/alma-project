import type { CalendarStatus } from './types'

export function nextStatus(prev: CalendarStatus, outcome: { ok: true } | { ok: false; reason: 'offline' | 'error' | 'not-a-calendar' | 'not-found' }): CalendarStatus {
  if (outcome.ok) return 'ok'
  if (outcome.reason === 'offline') return prev === 'error' ? 'error' : 'offline' // being offline says nothing about a bad address
  return 'error'
}
