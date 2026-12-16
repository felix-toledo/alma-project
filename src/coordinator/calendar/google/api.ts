// The Calendar REST API behind a port (spec 053 plan §3.3): six calls over the guarded fetch, https only, no `googleapis` package.
import { GOOGLE_API_BASE, GOOGLE_ORIGIN } from '../../../shared/calendar/google/scopes'
import type { GoogleCalendarRaw, GoogleEventBody, GoogleEventRaw } from '../../../shared/calendar/google/types'
import { guardedFetch } from '../../mcp-oauth'

export type ApiFailure = 'invalid_grant' | 'network' | 'forbidden' | 'not-found' | 'error'

/** Never carries Google's response text: only the status and a fixed reason (AC-4.4). */
export class GoogleApiError extends Error {
  constructor(
    readonly reason: ApiFailure,
    readonly status?: number
  ) {
    super(`Google Calendar request failed (${reason}${status ? ` ${status}` : ''})`)
    this.name = 'GoogleApiError'
  }
}

export function failureOf(error: unknown): ApiFailure {
  return error instanceof GoogleApiError ? error.reason : 'network'
}

export interface GoogleCalendarApi {
  listCalendars(token: string): Promise<GoogleCalendarRaw[]>
  listEvents(token: string, calendarId: string, range: { from: Date; to: Date }): Promise<GoogleEventRaw[]>
  getEvent(token: string, calendarId: string, eventId: string): Promise<GoogleEventRaw>
  /** A 409 on a repeated id returns the event that already exists: a retry never makes a second one (AC-5.6). */
  insertEvent(token: string, calendarId: string, body: GoogleEventBody & { id: string }): Promise<GoogleEventRaw>
  patchEvent(token: string, calendarId: string, eventId: string, body: Partial<GoogleEventBody>): Promise<GoogleEventRaw>
  deleteEvent(token: string, calendarId: string, eventId: string): Promise<void>
}

const MAX_PAGES = 5

export function createGoogleCalendarApi(deps: { fetch: typeof fetch }): GoogleCalendarApi {
  const guarded = guardedFetch(GOOGLE_ORIGIN, deps.fetch)
  const call = async (token: string, method: string, path: string, body?: unknown, allow: number[] = []): Promise<{ status: number; json: unknown }> => {
    let response: Response
    try {
      response = await guarded(`${GOOGLE_API_BASE}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(20_000)
      })
    } catch {
      throw new GoogleApiError('network')
    }
    if (response.ok || allow.includes(response.status)) return { status: response.status, json: await response.json().catch(() => ({})) }
    const s = response.status
    throw new GoogleApiError(s === 401 ? 'invalid_grant' : s === 403 ? 'forbidden' : s === 404 || s === 410 ? 'not-found' : s >= 500 || s === 408 || s === 429 ? 'network' : 'error', s)
  }
  const enc = encodeURIComponent
  const pages = async <T>(token: string, path: string): Promise<T[]> => {
    const items: T[] = []
    let next: string | undefined
    for (let page = 0; page < MAX_PAGES; page++) {
      const { json } = await call(token, 'GET', next ? `${path}&pageToken=${enc(next)}` : path)
      const data = json as { items?: T[]; nextPageToken?: string }
      items.push(...(data.items ?? []))
      next = data.nextPageToken
      if (!next) break
    }
    return items
  }
  return {
    listCalendars: (token) => pages<GoogleCalendarRaw>(token, '/users/me/calendarList?maxResults=250&minAccessRole=reader'),
    listEvents: (token, calendarId, range) =>
      pages<GoogleEventRaw>(token, `/calendars/${enc(calendarId)}/events?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=${enc(range.from.toISOString())}&timeMax=${enc(range.to.toISOString())}`),
    async getEvent(token, calendarId, eventId) {
      return (await call(token, 'GET', `/calendars/${enc(calendarId)}/events/${enc(eventId)}`)).json as GoogleEventRaw
    },
    async insertEvent(token, calendarId, body) {
      const { status, json } = await call(token, 'POST', `/calendars/${enc(calendarId)}/events`, body, [409])
      if (status !== 409) return json as GoogleEventRaw
      const existing = (await call(token, 'GET', `/calendars/${enc(calendarId)}/events/${enc(body.id)}`)).json as GoogleEventRaw
      // Google keeps the id of a deleted event: that one is not ours to report as created. A clear failure; the next call has a new id.
      if (existing.status === 'cancelled') throw new GoogleApiError('error', 409)
      return existing
    },
    async patchEvent(token, calendarId, eventId, body) {
      return (await call(token, 'PATCH', `/calendars/${enc(calendarId)}/events/${enc(eventId)}`, body)).json as GoogleEventRaw
    },
    async deleteEvent(token, calendarId, eventId) {
      await call(token, 'DELETE', `/calendars/${enc(calendarId)}/events/${enc(eventId)}`, undefined, [410])
    }
  }
}
