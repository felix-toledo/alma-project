// A Google calendar read through the Calendar API (spec 053 AC-4.x): the same `fetch` shape as the iCal source, with no address.
import { fromGoogleEvent } from '../../../shared/calendar/google/event'
import type { GoogleAccount } from '../../../shared/calendar/google/types'
import { failureOf, type GoogleCalendarApi } from './api'
import type { GoogleAuthPort } from './auth'
import type { CalendarSource } from '../source-ical'

export interface GoogleSourceDeps {
  auth: Pick<GoogleAuthPort, 'accessToken'>
  api: Pick<GoogleCalendarApi, 'listEvents'>
  accounts(): GoogleAccount[]
  now(): number
  /** The account's sign-in no longer works: the caller decides about the one-time notice (AC-3.2). */
  onNeedsReconnect(account: GoogleAccount): void
}

export function createGoogleSource(deps: GoogleSourceDeps): Pick<CalendarSource, 'fetch'> {
  return {
    async fetch(entry, _address, range) {
      const account = deps.accounts().find((a) => a.id === entry.account)
      if (!account || !entry.remoteId) return { ok: false, reason: 'error' }
      const needsReconnect = (): { ok: false; reason: 'needs-reconnect' } => {
        deps.onNeedsReconnect(account)
        return { ok: false, reason: 'needs-reconnect' }
      }
      const token = await deps.auth.accessToken(account)
      if (!token.ok) return token.reason === 'invalid_grant' ? needsReconnect() : { ok: false, reason: token.reason === 'network' ? 'offline' : 'error' }
      try {
        const raw = await deps.api.listEvents(token.token, entry.remoteId, range)
        return { ok: true, events: raw.flatMap((event) => fromGoogleEvent(event) ?? []), fetchedAt: deps.now() }
      } catch (error) {
        const reason = failureOf(error)
        return reason === 'invalid_grant' ? needsReconnect() : { ok: false, reason: reason === 'network' ? 'offline' : 'error' }
      }
    }
  }
}
