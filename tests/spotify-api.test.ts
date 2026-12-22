import { describe, expect, it, vi } from 'vitest'
import { createSpotifyApi, type SpotifyAuthForApi } from '../src/coordinator/spotify/api'

type Step = { status: number; json?: unknown; raw?: string; headers?: Record<string, string> } | 'network' | 'hang'

function harness(steps: Step[], auth?: Partial<SpotifyAuthForApi>) {
  const calls: Array<{ url: string; method: string; authorization: string | null; body: string; signal?: AbortSignal | null }> = []
  const slept: number[] = []
  const tokens: Array<{ force?: boolean }> = []
  const api = createSpotifyApi({
    auth: {
      accessToken: async (opts) => {
        tokens.push({ force: opts?.force })
        return { ok: true, token: opts?.force ? 'TOKEN-2' : 'TOKEN-1' }
      },
      ...auth
    },
    fetch: (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      calls.push({ url: String(input), method: init?.method ?? 'GET', authorization: new Headers(init?.headers).get('authorization'), body: typeof init?.body === 'string' ? init.body : '', signal: init?.signal })
      const step = steps.shift() ?? { status: 200, json: {} }
      if (step === 'network') throw new TypeError('fetch failed')
      if (step === 'hang') return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('aborted'))))
      return new Response(step.status === 204 ? null : (step.raw ?? JSON.stringify(step.json ?? {})), { status: step.status, headers: step.headers })
    }) as typeof fetch,
    sleep: async (ms) => void slept.push(ms)
  })
  return { api, calls, slept, tokens }
}
const go = (h: ReturnType<typeof harness>, signal = new AbortController().signal) => h.api.call({ method: 'GET', path: '/v1/me/player/devices' }, signal)

describe('the Spotify client (spec 046)', () => {
  it('AC-3.7 (046) a redirect is not a success, and a body cut short on a 200 is unreachable, not an empty answer', async () => {
    expect(await go(harness([{ status: 302, headers: { location: 'https://evil.example/' } }]))).toEqual({ ok: false, failure: { kind: 'unreachable' } })
    expect(await go(harness([{ status: 200, raw: '{"devices":[{"id"' }]))).toEqual({ ok: false, failure: { kind: 'unreachable' } })
    // an empty body is how Spotify answers a command
    expect(await go(harness([{ status: 204 }]))).toEqual({ ok: true, json: undefined })
  })

  it('(046) a call carries the bearer token, the query and the JSON body, and returns the parsed body', async () => {
    const h = harness([{ status: 200, json: { devices: [] } }, { status: 204 }])
    expect(await h.api.call({ method: 'GET', path: '/v1/search', query: { q: 'a b', type: 'track' } }, new AbortController().signal)).toEqual({ ok: true, json: { devices: [] } })
    expect(await h.api.call({ method: 'PUT', path: '/v1/me/player/play', body: { uris: ['x'] } }, new AbortController().signal)).toEqual({ ok: true, json: undefined })
    expect(h.calls[0].url).toBe('https://api.spotify.com/v1/search?q=a+b&type=track')
    expect(h.calls[0].authorization).toBe('Bearer TOKEN-1')
    expect(h.calls[1]).toMatchObject({ method: 'PUT', body: '{"uris":["x"]}' })
  })

  it('AC-3.6 (046) a 429 waits Retry-After once when it is 5 s or less, else busy', async () => {
    const h = harness([{ status: 429, headers: { 'retry-after': '5' } }, { status: 200, json: { ok: 1 } }])
    expect(await go(h)).toEqual({ ok: true, json: { ok: 1 } })
    expect(h.slept).toEqual([5000])
    expect(h.calls).toHaveLength(2)

    const six = harness([{ status: 429, headers: { 'retry-after': '6' } }])
    expect(await go(six)).toEqual({ ok: false, failure: { kind: 'busy' } })
    expect(six.slept).toEqual([])
    expect(six.calls).toHaveLength(1)

    // the wait is taken once: a second 429 is busy, and a missing or junk header is busy at once
    const twice = harness([{ status: 429, headers: { 'retry-after': '1' } }, { status: 429, headers: { 'retry-after': '1' } }, { status: 200 }])
    expect(await go(twice)).toEqual({ ok: false, failure: { kind: 'busy' } })
    expect(twice.calls).toHaveLength(2)
    for (const headers of [{} as Record<string, string>, { 'retry-after': 'soon' }, { 'retry-after': '-1' }]) {
      const h2 = harness([{ status: 429, headers }])
      expect(await go(h2)).toEqual({ ok: false, failure: { kind: 'busy' } })
      expect(h2.slept).toEqual([])
    }
  })

  it('AC-3.7 (046) offline, 5xx and the 20 s timeout answer unreachable and a cancelled run aborts the request', async () => {
    expect(await go(harness(['network']))).toEqual({ ok: false, failure: { kind: 'unreachable' } })
    expect(await go(harness([{ status: 503 }]))).toEqual({ ok: false, failure: { kind: 'unreachable' } })

    vi.useFakeTimers()
    try {
      const h = harness(['hang'])
      const pending = go(h)
      await vi.advanceTimersByTimeAsync(19_999)
      let settled = false
      void pending.then(() => (settled = true))
      await vi.advanceTimersByTimeAsync(0)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await pending).toEqual({ ok: false, failure: { kind: 'unreachable' } })
    } finally {
      vi.useRealTimers()
    }

    const h = harness(['hang'])
    const run = new AbortController()
    const pending = go(h, run.signal)
    await vi.waitFor(() => expect(h.calls).toHaveLength(1))
    run.abort()
    await expect(pending).rejects.toBeDefined()
    expect(h.calls[0].signal?.aborted).toBe(true)
    // already cancelled: no request at all
    const none = harness([])
    await expect(go(none, AbortSignal.abort())).rejects.toBeDefined()
    expect(none.calls).toHaveLength(0)
  })

  it('AC-2.5 (046) a 401 refreshes and retries once', async () => {
    const h = harness([{ status: 401 }, { status: 200, json: { ok: 1 } }])
    expect(await go(h)).toEqual({ ok: true, json: { ok: 1 } })
    expect(h.tokens).toEqual([{ force: undefined }, { force: true }])
    expect(h.calls.map((c) => c.authorization)).toEqual(['Bearer TOKEN-1', 'Bearer TOKEN-2'])

    // still 401 after the refresh: the login is gone; the retry is not repeated
    const again = harness([{ status: 401 }, { status: 401 }, { status: 200 }])
    expect(await go(again)).toEqual({ ok: false, failure: { kind: 'relogin' } })
    expect(again.calls).toHaveLength(2)

    // the refresh itself says what is wrong
    expect(await go(harness([{ status: 401 }], { accessToken: async (o) => (o?.force ? { ok: false, reason: 'relogin' } : { ok: true, token: 't' }) }))).toEqual({ ok: false, failure: { kind: 'relogin' } })
    expect(await go(harness([{ status: 401 }], { accessToken: async (o) => (o?.force ? { ok: false, reason: 'network' } : { ok: true, token: 't' }) }))).toEqual({ ok: false, failure: { kind: 'unreachable' } })
  })

  it('AC-2.6 (046) with no login nothing is sent and the answer is notConnected', async () => {
    const h = harness([], { accessToken: async () => ({ ok: false, reason: 'not-connected' }) })
    expect(await go(h)).toEqual({ ok: false, failure: { kind: 'notConnected' } })
    expect(h.calls).toHaveLength(0)
    expect(await go(harness([], { accessToken: async () => ({ ok: false, reason: 'relogin' }) }))).toEqual({ ok: false, failure: { kind: 'relogin' } })
    expect(await go(harness([], { accessToken: async () => ({ ok: false, reason: 'network' }) }))).toEqual({ ok: false, failure: { kind: 'unreachable' } })
  })

  it('(046) the other answers are classified: premium, no device, not allowed; a failure carries a code only', async () => {
    const body = (reason: string, message = 'x') => ({ error: { status: 403, message, reason } })
    expect(await go(harness([{ status: 403, json: body('PREMIUM_REQUIRED') }]))).toEqual({ ok: false, failure: { kind: 'premiumRequired' } })
    expect(await go(harness([{ status: 404, json: body('NO_ACTIVE_DEVICE') }]))).toEqual({ ok: false, failure: { kind: 'noDevice' } })
    expect(await go(harness([{ status: 403, json: { error: { message: 'User not registered in the Developer Dashboard' } } }]))).toEqual({ ok: false, failure: { kind: 'notAllowed' } })
    expect(await go(harness([{ status: 400, json: { error: { message: 'secret words' } } }]))).toEqual({ ok: false, failure: { kind: 'failed', reason: 'UNKNOWN' } })
  })
})
