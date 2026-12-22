import { describe, expect, it, vi } from 'vitest'
import { OAUTH_FIXED_PORT } from '../src/shared/oauth'
import { spotifySlot } from '../src/coordinator/spotify/auth'
import { ACCESS, REFRESH, SPOTIFY_CLIENT_ID, spotifyAuthHarness } from './support/spotify-harness'

describe('connecting a Spotify account (spec 046 group A3)', () => {
  it('AC-2.1 (046) connect opens the authorize page with S256, state and the fixed port; no client id opens and listens on nothing', async () => {
    const none = spotifyAuthHarness({ clientId: '' })
    expect(await none.auth.connect()).toEqual({ ok: false, error: 'no-client' })
    expect(none.host.calls).toEqual([])
    expect(none.fake.calls).toEqual([])

    let asked: { url: string; state: string; serverUrl: string; strictState?: boolean } | undefined
    const h = spotifyAuthHarness({
      authorize: async (input) => {
        asked = input
        return { ok: false, reason: 'cancelled' }
      }
    })
    const listened: Array<'any' | number> = []
    const listen = h.host.listen
    h.host.listen = async (id, port) => {
      listened.push(port)
      return listen(id, port)
    }
    await h.auth.connect()
    expect(listened).toEqual([OAUTH_FIXED_PORT])
    const url = new URL(asked?.url ?? '')
    expect(url.origin).toBe('https://accounts.spotify.com')
    expect(url.searchParams.get('client_id')).toBe(SPOTIFY_CLIENT_ID)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('state')).toBe(asked?.state)
    expect(asked?.state.length).toBeGreaterThanOrEqual(16)
    expect(asked?.strictState).toBe(true)
    expect(url.toString()).not.toMatch(/secret/i)
  })

  it('AC-2.4 (046) a busy port fails at once and does not open the browser', async () => {
    const h = spotifyAuthHarness()
    h.host.listen = async () => ({ ok: false, reason: 'port-busy' })
    expect(await h.auth.connect()).toEqual({ ok: false, error: 'port-busy' })
    expect(h.host.calls).not.toContain('authorize')
    expect(h.fake.calls).toEqual([])
  })
})

describe('one login at a time (spec 046)', () => {
  it('AC-2.4 (046) a second connect while one waits for the browser is refused as port-busy, and a failed listen leaves nothing stuck', async () => {
    let release = (): void => {}
    const h = spotifyAuthHarness({ authorize: () => new Promise((resolve) => (release = () => resolve({ ok: false, reason: 'cancelled' }))) })
    const first = h.auth.connect()
    await vi.waitFor(() => expect(h.host.calls).toContain('authorize'))
    expect(await h.auth.connect()).toEqual({ ok: false, error: 'port-busy' })
    release()
    expect(await first).toEqual({ ok: false, error: 'cancelled' })

    const busy = spotifyAuthHarness()
    const listen = busy.host.listen
    busy.host.listen = async () => ({ ok: false, reason: 'port-busy' })
    expect(await busy.auth.connect()).toEqual({ ok: false, error: 'port-busy' })
    busy.host.listen = listen
    expect(await busy.auth.connect()).toMatchObject({ ok: true })
  })
})

describe('the code exchange (spec 046)', () => {
  it('AC-2.2 (046) the code is exchanged with the verifier and no secret, tokens are sealed and the display name is kept', async () => {
    const h = spotifyAuthHarness()
    let challenge = ''
    h.host.authorize = async (input) => {
      challenge = new URL(input.url).searchParams.get('code_challenge') ?? ''
      return { ok: true, code: 'the-code' }
    }
    const reply = await h.auth.connect()
    expect(reply).toEqual({ ok: true, displayName: 'Ana', sessionOnly: false })
    const exchange = h.fake.calls.find((c) => c.url === 'https://accounts.spotify.com/api/token')
    expect(exchange?.method).toBe('POST')
    const form = new URLSearchParams(exchange?.body)
    expect(form.get('grant_type')).toBe('authorization_code')
    expect(form.get('code')).toBe('the-code')
    expect(form.get('client_id')).toBe(SPOTIFY_CLIENT_ID)
    expect(form.get('redirect_uri')).toBe('http://127.0.0.1:1/oauth/callback')
    expect(form.has('client_secret')).toBe(false)
    // the verifier matches the challenge that was sent to the browser
    const { createHash } = await import('node:crypto')
    expect(createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')).toBe(challenge)
    // /me was asked with the access token; the tokens are in the sealed slot only
    expect(h.fake.calls.find((c) => c.url.endsWith('/v1/me'))?.authorization).toBe(`Bearer ${ACCESS}`)
    const stored = JSON.parse(h.host.slots.get(spotifySlot) ?? '{}')
    expect(stored).toMatchObject({ refreshToken: REFRESH, accessToken: ACCESS, displayName: 'Ana' })
    expect(stored.expiresAt).toBe(h.clock.now + 3600_000)
    h.persistent.value = false
    expect(await h.auth.connect()).toMatchObject({ ok: true, sessionOnly: true })
  })
})

describe('a login that does not finish (spec 046)', () => {
  it('AC-2.3 (046) denied, timed out, bad state and cancelled store nothing and say the cause', async () => {
    const causes = [
      ['denied', 'denied'],
      ['timed-out', 'timeout'],
      ['bad-state', 'bad-state'],
      ['cancelled', 'cancelled'],
      ['browser-failed', 'browser-failed']
    ] as const
    for (const [reason, error] of causes) {
      const h = spotifyAuthHarness({ authorize: async () => ({ ok: false, reason }) })
      expect(await h.auth.connect(), reason).toEqual({ ok: false, error })
      expect(h.host.slots.size).toBe(0)
      expect(h.fake.calls).toEqual([])
      expect(h.host.calls).toContain('cancel')
    }
    // a login that failed after a working one leaves the working one as it was
    const h = spotifyAuthHarness()
    await h.auth.connect()
    const before = [...h.host.slots.entries()]
    h.host.authorize = async () => ({ ok: false, reason: 'denied' })
    await h.auth.connect()
    expect([...h.host.slots.entries()]).toEqual(before)
  })

  it('AC-2.3, AC-2.8 (046) a token endpoint that fails, or a /me that refuses, stores nothing and says why', async () => {
    const run = async (script: (f: ReturnType<typeof spotifyAuthHarness>['fake']) => void) => {
      const h = spotifyAuthHarness()
      script(h.fake)
      const reply = await h.auth.connect()
      expect(h.host.slots.size).toBe(0)
      return reply
    }
    expect(await run((f) => (f.token = () => 'network'))).toEqual({ ok: false, error: 'offline' })
    expect(await run((f) => (f.token = () => ({ status: 503 })))).toEqual({ ok: false, error: 'offline' })
    expect(await run((f) => (f.token = () => ({ status: 400, json: { error: 'invalid_grant' } })))).toEqual({ ok: false, error: 'error' })
    expect(await run((f) => (f.token = () => ({ json: { access_token: 'a' } })))).toEqual({ ok: false, error: 'error' })
    expect(await run((f) => (f.me = () => ({ status: 403, json: { error: { status: 403, message: 'User not registered in the Developer Dashboard' } } })))).toEqual({ ok: false, error: 'not-allowed' })
    expect(await run((f) => (f.me = () => 'network'))).toEqual({ ok: false, error: 'offline' })
    expect(await run((f) => (f.me = () => ({ status: 500 })))).toEqual({ ok: false, error: 'offline' })
    expect(await run((f) => (f.me = () => ({ status: 400, json: {} })))).toEqual({ ok: false, error: 'error' })
  })
})

describe('keeping the login alive (spec 046)', () => {
  const connected = async () => {
    const h = spotifyAuthHarness()
    await h.auth.connect()
    h.fake.calls.length = 0
    return h
  }
  const refreshCalls = (h: Awaited<ReturnType<typeof connected>>) => h.fake.calls.filter((c) => c.body.includes('grant_type=refresh_token'))

  it('AC-2.5 (046) an expired token is refreshed once; a rejected refresh clears the tokens and answers relogin', async () => {
    const h = await connected()
    // still valid: no request at all
    expect(await h.auth.accessToken()).toEqual({ ok: true, token: ACCESS })
    expect(h.fake.calls).toEqual([])

    // expired (inside the safety margin): one refresh, the form carries the refresh token and no secret, the new access token is sealed
    h.clock.now += 3600_000 - 30_000
    h.fake.token = () => ({ json: { access_token: 'ACCESS-2', expires_in: 3600 } })
    expect(await h.auth.accessToken()).toEqual({ ok: true, token: 'ACCESS-2' })
    const form = new URLSearchParams(refreshCalls(h)[0].body)
    expect([form.get('refresh_token'), form.get('client_id'), form.has('client_secret')]).toEqual([REFRESH, SPOTIFY_CLIENT_ID, false])
    // Spotify did not rotate the refresh token: the old one is kept
    expect(JSON.parse(h.host.slots.get(spotifySlot) ?? '{}')).toMatchObject({ refreshToken: REFRESH, accessToken: 'ACCESS-2', displayName: 'Ana' })

    // a rejected refresh clears everything, and the next call says there is nothing
    h.clock.now += 7200_000
    h.fake.token = () => ({ status: 400, json: { error: 'invalid_grant' } })
    expect(await h.auth.accessToken()).toEqual({ ok: false, reason: 'relogin' })
    expect(h.host.slots.has(spotifySlot)).toBe(false)
    expect(await h.auth.accessToken()).toEqual({ ok: false, reason: 'not-connected' })
  })

  it('AC-2.5 (046) two concurrent callers share one refresh; a rotated refresh token replaces the old one', async () => {
    const h = await connected()
    h.clock.now += 7200_000
    h.fake.token = () => ({ json: { access_token: 'ACCESS-3', refresh_token: 'REFRESH-ROTATED', expires_in: 3600 } })
    const [a, b] = await Promise.all([h.auth.accessToken(), h.auth.accessToken()])
    expect(a).toEqual({ ok: true, token: 'ACCESS-3' })
    expect(b).toEqual(a)
    expect(refreshCalls(h)).toHaveLength(1)
    expect(JSON.parse(h.host.slots.get(spotifySlot) ?? '{}').refreshToken).toBe('REFRESH-ROTATED')
  })

  it('AC-2.5 (046) a network failure keeps the tokens and a disconnect during the refresh is not resurrected', async () => {
    const h = await connected()
    h.clock.now += 7200_000
    const stored = h.host.slots.get(spotifySlot)
    h.fake.token = () => 'network'
    expect(await h.auth.accessToken()).toEqual({ ok: false, reason: 'network' })
    h.fake.token = () => ({ status: 503 })
    expect(await h.auth.accessToken()).toEqual({ ok: false, reason: 'network' })
    expect(h.host.slots.get(spotifySlot)).toBe(stored)

    // the person disconnects while the refresh is on the wire
    let release = (): void => {}
    h.fake.gate = new Promise<void>((resolve) => (release = resolve))
    h.fake.token = () => ({ json: { access_token: 'ACCESS-4', expires_in: 3600 } })
    const slow = h.auth.accessToken()
    await vi.waitFor(() => expect(refreshCalls(h).length).toBeGreaterThan(2))
    await h.auth.forget()
    release()
    await slow
    expect(h.host.slots.has(spotifySlot)).toBe(false)
  })
})

describe('refresh races (spec 046)', () => {
  const refreshCalls = (h: ReturnType<typeof spotifyAuthHarness>) => h.fake.calls.filter((c) => c.body.includes('grant_type=refresh_token'))

  it('AC-2.5 (046) a forced refresh does not join a refresh already on the wire: it gets a new one', async () => {
    const h = spotifyAuthHarness()
    await h.auth.connect()
    h.fake.calls.length = 0
    h.clock.now += 7200_000
    let release = (): void => {}
    h.fake.gate = new Promise<void>((resolve) => (release = resolve))
    const plain = h.auth.accessToken()
    await vi.waitFor(() => expect(refreshCalls(h)).toHaveLength(1))
    const forced = h.auth.accessToken({ force: true })
    release()
    await Promise.all([plain, forced])
    expect(refreshCalls(h)).toHaveLength(2)
  })

  it('AC-2.5 (046) a refresh that ends after the person reconnected does not delete or overwrite the new login', async () => {
    const h = spotifyAuthHarness()
    await h.auth.connect()
    h.clock.now += 7200_000
    let release = (): void => {}
    h.fake.gate = new Promise<void>((resolve) => (release = resolve))
    h.fake.token = () => ({ status: 400, json: { error: 'invalid_grant' } })
    const slow = h.auth.accessToken()
    await vi.waitFor(() => expect(refreshCalls(h).length).toBeGreaterThan(0))
    const fresh = JSON.stringify({ refreshToken: 'NEW-LOGIN', accessToken: 'NEW-ACCESS', expiresAt: h.clock.now + 3600_000, displayName: 'Ana' })
    h.host.slots.set(spotifySlot, fresh)
    release()
    await slow
    expect(h.host.slots.get(spotifySlot)).toBe(fresh)
  })
})

describe('disconnecting (spec 046)', () => {
  it('AC-2.6 (046) disconnect deletes the tokens and the tools answer notConnected', async () => {
    const h = spotifyAuthHarness()
    await h.auth.connect()
    expect(await h.auth.account()).toEqual({ displayName: 'Ana' })
    await h.auth.forget()
    expect(h.host.slots.has(spotifySlot)).toBe(false)
    expect(await h.auth.account()).toBeNull()
    expect(await h.auth.accessToken()).toEqual({ ok: false, reason: 'not-connected' })
    // forgetting twice is harmless
    await h.auth.forget()
  })
})

describe('the service the window talks to (spec 046)', () => {
  const OTHER_ID = 'fedcba9876543210fedcba9876543210'
  const serviceHarness = async (over: { clientId?: string } = {}) => {
    const { createSpotifyService } = await import('../src/coordinator/spotify/service')
    const h = spotifyAuthHarness(over)
    const audits: Array<Record<string, unknown>> = []
    const connectedFlags: boolean[] = []
    const service = createSpotifyService({
      auth: h.auth,
      clientId: () => h.state.clientId,
      saveClientId: (id) => void (h.state.clientId = id),
      persistent: async () => h.persistent.value,
      audit: (event) => void audits.push(event as unknown as Record<string, unknown>),
      setConnected: (on) => void connectedFlags.push(on)
    })
    return { ...h, service, audits, connectedFlags }
  }

  it('AC-2.9 (046) a new client id clears the tokens, the same one keeps them; the status carries the exact redirect URI', async () => {
    const h = await serviceHarness()
    expect(await h.service.status()).toEqual({ clientSaved: true, connected: false, sessionOnly: false, redirectUri: 'http://127.0.0.1:47615/oauth/callback' })
    expect(await h.service.connect()).toEqual({ ok: true, displayName: 'Ana' })
    expect(await h.service.status()).toMatchObject({ connected: true, displayName: 'Ana', clientSaved: true })
    // the same id (even typed with spaces) changes nothing
    expect(await h.service.saveClientId(` ${SPOTIFY_CLIENT_ID} `)).toEqual({ ok: true, tokensCleared: false })
    expect(await h.service.status()).toMatchObject({ connected: true })
    // a different one forgets the old login: those tokens belong to the old app
    expect(await h.service.saveClientId(OTHER_ID)).toEqual({ ok: true, tokensCleared: true })
    expect(h.state.clientId).toBe(OTHER_ID)
    expect(h.host.slots.has(spotifySlot)).toBe(false)
    expect(await h.service.status()).toMatchObject({ connected: false, clientSaved: true })
    expect(h.connectedFlags).toEqual([true, false])
  })

  it('AC-2.10 (046) an uppercase client id is saved in lowercase (32 hex characters, either case)', async () => {
    const h = await serviceHarness()
    expect(await h.service.saveClientId(OTHER_ID.toUpperCase())).toMatchObject({ ok: true })
    expect(h.state.clientId).toBe(OTHER_ID)
  })

  it('AC-2.10 (046) a rejected client id keeps the previous one and the login', async () => {
    const h = await serviceHarness()
    await h.service.connect()
    for (const bad of ['', 'nope', '123-abc.apps.googleusercontent.com', SPOTIFY_CLIENT_ID.slice(1), 42 as never]) {
      expect(await h.service.saveClientId(bad), String(bad)).toEqual({ ok: false, error: 'malformed-id' })
    }
    expect(h.state.clientId).toBe(SPOTIFY_CLIENT_ID)
    expect(h.host.slots.has(spotifySlot)).toBe(true)
    expect(h.connectedFlags).toEqual([true])
  })

  it('AC-2.1, AC-2.6 (046) a failed connect says why and audits a reason code; disconnect deletes and audits; the status says memory-only', async () => {
    const h = await serviceHarness()
    h.host.authorize = async () => ({ ok: false, reason: 'denied' })
    expect(await h.service.connect()).toEqual({ ok: false, error: 'denied' })
    expect(h.connectedFlags).toEqual([])
    h.host.authorize = async () => ({ ok: true, code: 'c' })
    h.persistent.value = false
    expect(await h.service.connect()).toEqual({ ok: true, displayName: 'Ana', sessionOnly: true })
    expect(await h.service.status()).toMatchObject({ connected: true, sessionOnly: true })
    await h.service.disconnect()
    expect(h.host.slots.has(spotifySlot)).toBe(false)
    expect(await h.service.status()).toMatchObject({ connected: false, sessionOnly: false })
    expect(h.connectedFlags).toEqual([true, false])
    expect(h.audits.map((a) => [a.action, a.outcome, (a.detail as { reason?: string } | undefined)?.reason])).toEqual([
      ['spotify.connect', 'error', 'denied'],
      ['spotify.connect', 'ok', undefined],
      ['spotify.disconnect', 'ok', undefined]
    ])
    // the audit trail holds codes, never a token, a name or the client id
    expect(JSON.stringify(h.audits)).not.toMatch(/SENTINEL|Ana|0123456789abcdef/)
    expect(h.audits.every((a) => a.actor === 'user')).toBe(true)
  })

  it('AC-2.1 (046) with no client id the status says so and connect starts nothing', async () => {
    const h = await serviceHarness({ clientId: '' })
    expect(await h.service.status()).toMatchObject({ clientSaved: false, connected: false })
    expect(await h.service.connect()).toEqual({ ok: false, error: 'no-client' })
    expect(h.host.calls).toEqual([])
  })
})

describe('a token Spotify rejected (spec 046)', () => {
  it('AC-2.5 (046) force refreshes a token that still looks valid, once for concurrent callers', async () => {
    const h = spotifyAuthHarness()
    await h.auth.connect()
    h.fake.calls.length = 0
    h.fake.token = () => ({ json: { access_token: 'ACCESS-5', expires_in: 3600 } })
    const [a, b] = await Promise.all([h.auth.accessToken({ force: true }), h.auth.accessToken({ force: true })])
    expect([a, b]).toEqual([{ ok: true, token: 'ACCESS-5' }, { ok: true, token: 'ACCESS-5' }])
    expect(h.fake.calls.filter((c) => c.body.includes('grant_type=refresh_token'))).toHaveLength(1)
  })
})

describe('what the window may send (spec 046)', () => {
  it('(046) a malformed saveClient payload is refused with malformed-id', async () => {
    const { SpotifySaveClientRequestSchema } = await import('../src/shared/spotify/request')
    expect(SpotifySaveClientRequestSchema.safeParse({ method: 'spotify.saveClient', clientId: SPOTIFY_CLIENT_ID }).success).toBe(true)
    for (const bad of [{}, { clientId: 7 }, { clientId: null }, { clientId: ['a'] }, { clientId: 'x'.repeat(301) }]) {
      expect(SpotifySaveClientRequestSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
    }
  })
})
