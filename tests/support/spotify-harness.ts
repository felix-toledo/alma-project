import { createSpotifyAuth, type SpotifyAuthPort } from '../../src/coordinator/spotify/auth'
import type { CalendarCredentialPort } from '../../src/coordinator/calendar/service'
import { fakeOAuthHost } from './oauth-host'

export const SPOTIFY_CLIENT_ID = '0123456789abcdef0123456789abcdef'
export const ACCESS = 'ACCESS-SENTINEL-1'
export const REFRESH = 'REFRESH-SENTINEL-1'

export interface FakeCall {
  url: string
  method: string
  body: string
  authorization: string | null
}

type Answer = { status?: number; json?: unknown } | 'network'

/** A Spotify that answers the token endpoint and /v1/me; every call is recorded. Tests change `token` and `me` to script a failure. */
export function spotifyFake() {
  const calls: FakeCall[] = []
  const fake = {
    calls,
    /** When set, the token endpoint waits for it: a test can act while the request is on the wire. */
    gate: undefined as Promise<void> | undefined,
    token: (_form: URLSearchParams): Answer => ({ json: { access_token: ACCESS, refresh_token: REFRESH, expires_in: 3600 } }),
    me: (): Answer => ({ json: { id: 'ana', display_name: 'Ana' } }),
    fetch: (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input)
      const body = init?.body instanceof URLSearchParams ? init.body.toString() : typeof init?.body === 'string' ? init.body : ''
      calls.push({ url, method: init?.method ?? 'GET', body, authorization: new Headers(init?.headers).get('authorization') })
      if (fake.gate) await fake.gate
      const answer = url.endsWith('/api/token') ? fake.token(new URLSearchParams(body)) : url.endsWith('/v1/me') ? fake.me() : { status: 404, json: {} }
      if (answer === 'network') throw new TypeError('fetch failed')
      return new Response(JSON.stringify(answer.json ?? {}), { status: answer.status ?? 200, headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
  }
  return fake
}

export function spotifyAuthHarness(over: { authorize?: NonNullable<Parameters<typeof fakeOAuthHost>[0]>['authorize']; clientId?: string } = {}) {
  const fake = spotifyFake()
  const host = fakeOAuthHost({ authorize: over.authorize ?? (async () => ({ ok: true, code: 'code-1' })) })
  const persistent = { value: true }
  const clock = { now: Date.parse('2026-12-20T12:00:00Z') }
  const state = { clientId: over.clientId ?? SPOTIFY_CLIENT_ID }
  let n = 0
  const credentials: CalendarCredentialPort = {
    get: async (slot) => host.slots.get(slot) ?? null,
    set: async (slot, value) => void host.slots.set(slot, value),
    delete: async (slot) => void host.slots.delete(slot),
    persistent: async () => persistent.value
  }
  const auth: SpotifyAuthPort = createSpotifyAuth({ host, credentials, fetch: fake.fetch, clientId: () => state.clientId, now: () => clock.now, newId: () => `login${++n}` })
  return { fake, host, persistent, clock, state, auth }
}
