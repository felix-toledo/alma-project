import type { GoogleCalendarRaw, GoogleEventRaw } from '../../src/shared/calendar/google/types'

export const GOOGLE_CLIENT_ID = '123-abc.apps.googleusercontent.com'
export const GOOGLE_SECRET = 'GOCSPX-SENTINEL-client-secret'
export const REFRESH = 'REFRESH-SENTINEL-1'
export const ACCESS = 'ACCESS-SENTINEL-1'

export interface GoogleFake {
  fetch: typeof fetch
  /** Every request made: `${method} ${url}`. */
  calls: string[]
  bodies: string[]
  /** What the token endpoint answers next: a mode per grant type. */
  mode: { token?: 'invalid_grant' | 'invalid_client' | '500' | 'offline'; api?: '401' | '403' | '500' | 'offline'; revoke?: 'offline' }
  calendars: GoogleCalendarRaw[]
  events: Map<string, GoogleEventRaw[]>
  /** Delay of the token endpoint in ms, so concurrent callers overlap. */
  delay: number
  refreshes: number
  inserted: Map<string, GoogleEventRaw>
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** A fetch that plays Google's token, revoke and Calendar endpoints in memory (tests never touch the internet). */
export function googleFake(): GoogleFake {
  const fake: GoogleFake = {
    calls: [],
    bodies: [],
    mode: {},
    calendars: [{ id: 'ana@example.com', summary: 'ana@example.com', primary: true, accessRole: 'owner', timeZone: 'Europe/Berlin' }],
    events: new Map(),
    delay: 0,
    refreshes: 0,
    inserted: new Map(),
    fetch: async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      const method = init?.method ?? 'GET'
      fake.calls.push(`${method} ${url.origin}${url.pathname}`)
      const body = init?.body ? String(init.body) : ''
      fake.bodies.push(body)
      if (url.origin === 'https://oauth2.googleapis.com' && url.pathname === '/token') {
        if (fake.delay) await new Promise((r) => setTimeout(r, fake.delay))
        const form = new URLSearchParams(body)
        if (fake.mode.token === 'offline') throw new TypeError('fetch failed')
        if (fake.mode.token === '500') return json(503, { error: 'backend_error' })
        if (fake.mode.token === 'invalid_client') return json(401, { error: 'invalid_client', error_description: `bad ${GOOGLE_SECRET}` })
        if (fake.mode.token === 'invalid_grant' && form.get('grant_type') === 'refresh_token') return json(400, { error: 'invalid_grant', error_description: `Token has been expired or revoked ${REFRESH}` })
        if (form.get('grant_type') === 'refresh_token') fake.refreshes++
        return json(200, { access_token: `${ACCESS}-${fake.refreshes}`, expires_in: 3600, ...(form.get('grant_type') === 'authorization_code' ? { refresh_token: REFRESH } : {}) })
      }
      if (url.origin === 'https://oauth2.googleapis.com' && url.pathname === '/revoke') {
        if (fake.mode.revoke === 'offline') throw new TypeError('fetch failed')
        return json(200, {})
      }
      if (url.origin === 'https://www.googleapis.com' && url.pathname.startsWith('/calendar/v3/')) {
        if (fake.mode.api === 'offline') throw new TypeError('fetch failed')
        if (fake.mode.api) return json(Number(fake.mode.api), { error: { message: `nope ${ACCESS}` } })
        const path = url.pathname.slice('/calendar/v3'.length)
        if (path === '/users/me/calendarList') return json(200, { items: fake.calendars })
        const m = /^\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/.exec(path)
        if (m) {
          const calendar = decodeURIComponent(m[1])
          const id = m[2] ? decodeURIComponent(m[2]) : undefined
          const list = fake.events.get(calendar) ?? []
          if (method === 'GET' && !id) return json(200, { items: list })
          if (method === 'GET' && id) {
            const found = fake.inserted.get(id) ?? list.find((e) => e.id === id)
            return found ? json(200, found) : json(404, {})
          }
          if (method === 'POST') {
            const event = JSON.parse(body) as GoogleEventRaw
            if (fake.inserted.has(event.id)) return json(409, { error: { code: 409 } })
            fake.inserted.set(event.id, event)
            fake.events.set(calendar, [...list, event])
            return json(200, event)
          }
          if (method === 'PATCH' && id) {
            const found = list.find((e) => e.id === id)
            if (!found) return json(404, {})
            Object.assign(found, JSON.parse(body))
            return json(200, found)
          }
          if (method === 'DELETE' && id) {
            fake.events.set(calendar, list.filter((e) => e.id !== id))
            return new Response(null, { status: 204 })
          }
        }
      }
      return json(404, {})
    }
  }
  return fake
}
