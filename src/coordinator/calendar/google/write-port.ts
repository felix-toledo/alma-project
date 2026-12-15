// What the three write tools may use of Google (spec 053 plan §3.4): events only, through a token the tool never sees.
import type { GoogleAccount, GoogleEventBody, GoogleEventRaw } from '../../../shared/calendar/google/types'
import type { CalendarEntry } from '../../../shared/calendar/types'
import { failureOf, type GoogleCalendarApi } from './api'
import type { GoogleAuthPort } from './auth'

export type WriteError = 'offline' | 'needs-reconnect' | 'forbidden' | 'not-found' | 'error'
export type WriteResult<T> = { ok: true; value: T } | { ok: false; error: WriteError }

export interface CalendarWritePort {
  zone(): string
  /** Live, never a copy: a switch turned off while a card waited is seen at run time. */
  entries(): CalendarEntry[]
  accounts(): GoogleAccount[]
  get(entry: CalendarEntry, eventId: string): Promise<WriteResult<GoogleEventRaw>>
  insert(entry: CalendarEntry, body: GoogleEventBody & { id: string }): Promise<WriteResult<GoogleEventRaw>>
  patch(entry: CalendarEntry, eventId: string, body: Partial<GoogleEventBody>): Promise<WriteResult<GoogleEventRaw>>
  remove(entry: CalendarEntry, eventId: string): Promise<WriteResult<null>>
}

export interface WritePortDeps {
  auth: Pick<GoogleAuthPort, 'accessToken'>
  api: Pick<GoogleCalendarApi, 'getEvent' | 'insertEvent' | 'patchEvent' | 'deleteEvent'>
  entries(): CalendarEntry[]
  accounts(): GoogleAccount[]
  zone(): string
  /** The calendar changed: its cached events are stale (AC-5.2). */
  changed(entry: CalendarEntry): void
  onNeedsReconnect(account: GoogleAccount): void
}

export function createWritePort(deps: WritePortDeps): CalendarWritePort {
  const run = async <T>(entry: CalendarEntry, write: boolean, call: (token: string, calendarId: string) => Promise<T>): Promise<WriteResult<T>> => {
    const account = deps.accounts().find((a) => a.id === entry.account)
    if (!account || !entry.remoteId) return { ok: false, error: 'error' }
    const token = await deps.auth.accessToken(account)
    if (!token.ok) {
      if (token.reason === 'invalid_grant') deps.onNeedsReconnect(account)
      return { ok: false, error: token.reason === 'invalid_grant' ? 'needs-reconnect' : token.reason === 'network' ? 'offline' : 'error' }
    }
    try {
      const value = await call(token.token, entry.remoteId)
      if (write) deps.changed(entry)
      return { ok: true, value }
    } catch (error) {
      const reason = failureOf(error)
      if (reason === 'invalid_grant') deps.onNeedsReconnect(account)
      return { ok: false, error: reason === 'invalid_grant' ? 'needs-reconnect' : reason === 'network' ? 'offline' : reason }
    }
  }
  return {
    zone: deps.zone,
    entries: deps.entries,
    accounts: deps.accounts,
    get: (entry, id) => run(entry, false, (token, cal) => deps.api.getEvent(token, cal, id)),
    insert: (entry, body) => run(entry, true, (token, cal) => deps.api.insertEvent(token, cal, body)),
    patch: (entry, id, body) => run(entry, true, (token, cal) => deps.api.patchEvent(token, cal, id, body)),
    remove: (entry, id) => run(entry, true, async (token, cal) => (await deps.api.deleteEvent(token, cal, id), null))
  }
}
