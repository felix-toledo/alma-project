import { afterEach, describe, expect, it, vi } from 'vitest'
import { McpManager } from '../src/coordinator/mcp'
import { guardedFetch } from '../src/coordinator/mcp-oauth'
import type { AuditEvent } from '../src/shared/audit'
import { OAUTH_FIXED_PORT, loopbackRedirectUrl } from '../src/shared/oauth'
import type { McpServerConfig } from '../src/shared/types'
import { startOAuthMcpServer, type OAuthFixture } from './fixtures/oauth-mcp-server'
import { fakeOAuthHost, followConsent } from './support/oauth-host'

type FetchInput = Parameters<typeof fetch>[0]
const SERVER = 'https://mcp.example.com/mcp'
const redirect = (to: string, status = 302): Response => new Response(null, { status, headers: { location: to } })

describe('guardedFetch', () => {
  it('BR-13 (051) guardedFetch refuses a private or non-https metadata url and re-checks every redirect hop (max 3)', async () => {
    const base = vi.fn(async (_input: FetchInput, _init?: RequestInit) => new Response('{}'))
    const guarded = guardedFetch(SERVER, base as unknown as typeof fetch)
    for (const url of ['http://auth.example.com/x', 'https://127.0.0.1/x', 'https://192.168.1.5/x', 'file:///etc/passwd', 'https://user:pw@auth.example.com/x'])
      await expect(guarded(url)).rejects.toThrow()
    expect(base).not.toHaveBeenCalled()

    // the server's own address and a public https address pass
    await expect(guarded(SERVER)).resolves.toBeInstanceOf(Response)
    await expect(guarded('https://auth.example.com/.well-known/oauth-authorization-server')).resolves.toBeInstanceOf(Response)

    // a redirect to a private host is refused at that hop, and the private host is never asked
    const hop = vi.fn(async (input: FetchInput) => (String(input).startsWith('https://auth.example.com') ? redirect('http://169.254.169.254/latest') : new Response('secret')))
    await expect(guardedFetch(SERVER, hop as unknown as typeof fetch)('https://auth.example.com/a')).rejects.toThrow()
    expect(hop).toHaveBeenCalledTimes(1)

    // a public redirect is followed, up to 3 hops
    const chain = (hops: number) =>
      vi.fn(async (input: FetchInput) => {
        const n = Number(new URL(String(input)).searchParams.get('n') ?? 0)
        return n < hops ? redirect(`https://auth.example.com/a?n=${n + 1}`) : new Response('end')
      })
    const three = await guardedFetch(SERVER, chain(3) as unknown as typeof fetch)('https://auth.example.com/a')
    expect(await three.text()).toBe('end')
    await expect(guardedFetch(SERVER, chain(4) as unknown as typeof fetch)('https://auth.example.com/a')).rejects.toThrow()
  })

  it('BR-13 (051) a redirect to another origin does not carry the Authorization header', async () => {
    const seen: (string | null)[] = []
    const base = vi.fn(async (input: FetchInput, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get('authorization'))
      return String(input).startsWith('https://mcp.example.com') ? redirect('https://other.example.org/x') : new Response('ok')
    })
    await guardedFetch(SERVER, base as unknown as typeof fetch)(SERVER, { headers: { authorization: 'Bearer abc' } })
    expect(seen).toEqual(['Bearer abc', null])
  })

  it('AC-4.5 (051) guardedFetch coalesces concurrent refresh POSTs with the same refresh_token and gives each caller its own response', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const base = vi.fn(async () => {
      await gate
      return new Response(JSON.stringify({ access_token: 'new', refresh_token: 'rotated' }), { headers: { 'content-type': 'application/json' } })
    })
    const guarded = guardedFetch(SERVER, base as unknown as typeof fetch)
    const refresh = (token: string) => guarded('https://auth.example.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token }) })
    const same = Array.from({ length: 5 }, () => refresh('r1'))
    const other = refresh('r2')
    release()
    const bodies = (await Promise.all([...same, other].map(async (p) => (await p).json()))) as { refresh_token: string }[]
    expect(base).toHaveBeenCalledTimes(2)
    expect(bodies.every((b) => b.refresh_token === 'rotated')).toBe(true)
    // every caller read its own body without "already read" errors, so the responses are distinct objects
    expect(new Set(await Promise.all(same)).size).toBe(5)
    // a refresh after the first finished is a new request
    await refresh('r1')
    expect(base).toHaveBeenCalledTimes(3)
  })
})

let fixture: OAuthFixture | undefined
let manager: McpManager | undefined
afterEach(async () => {
  await manager?.closeAll()
  await fixture?.stop()
  manager = undefined
  fixture = undefined
})

const http = (url: string, headers?: Record<string, string>): McpServerConfig => ({ type: 'http', url, enabled: true, ...(headers ? { headers } : {}) })
const stateOf = (m: McpManager, name = 'svc') => m.statuses().find((s) => s.name === name)

describe('needs-login (passive provider)', () => {
  it('AC-2.1 (051) a server with an Authorization header never starts OAuth', async () => {
    fixture = await startOAuthMcpServer({ auth: 'static-bearer' })
    const host = fakeOAuthHost()
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url, { Authorization: 'Bearer static-secret' }) })
    expect(stateOf(manager)?.state).toBe('connected')
    expect(fixture.stats.discovery + fixture.stats.registrations).toBe(0)
    expect(host.calls).toEqual([])
  }, 30_000)

  it('AC-2.2 (051) a rejected static credential is error, not needs-login', async () => {
    fixture = await startOAuthMcpServer({ auth: 'static-bearer' })
    const host = fakeOAuthHost()
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url, { Authorization: 'Bearer wrong-value-123' }) })
    const status = stateOf(manager)
    expect(status?.state).toBe('error')
    expect(status?.login).toBeUndefined()
    expect(JSON.stringify(status)).not.toContain('wrong-value-123')
    expect(fixture.stats.discovery + fixture.stats.registrations).toBe(0)
    expect(host.calls).toEqual([])
  }, 30_000)

  it('AC-3.1 (051) a 401 with no header is needs-login with no browser and no registration', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const host = fakeOAuthHost()
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    expect(stateOf(manager)).toMatchObject({ state: 'needs-login', tools: [], login: { waiting: false, hadLogin: false, loggedIn: false, needsOwnApp: false } })
    expect(fixture.stats.registrations).toBe(0)
    // on sync too (a forced reconnect), the same: still no browser, no registration
    await manager.sync({ svc: http(fixture.url) }, true)
    expect(stateOf(manager)?.state).toBe('needs-login')
    expect(fixture.stats.registrations).toBe(0)
    expect(host.calls).toEqual([])
    expect(manager.toolSpecs()).toEqual([])
  }, 30_000)
})

describe('login', () => {
  it('AC-3.2 (051) login discovers, registers, opens the browser and shows waiting', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const waiting: boolean[] = []
    const opened: string[] = []
    const host = fakeOAuthHost({
      authorize: async ({ url, state }) => {
        opened.push(url)
        waiting.push(Boolean(manager?.statuses()[0]?.login?.waiting))
        const back = await followConsent(url)
        expect(back.state).toBe(state)
        return { ok: true, code: back.code ?? '' }
      }
    })
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    expect(stateOf(manager)?.state).toBe('needs-login')
    expect(host.calls).toEqual([])

    await manager.login('svc')
    expect(host.calls).toEqual(['listen', 'authorize', 'cancel'])
    expect(opened).toHaveLength(1)
    expect(waiting).toEqual([true])
    expect(fixture.stats.registrations).toBe(1)
    const status = stateOf(manager)
    expect(status).toMatchObject({ state: 'connected', login: { waiting: false, loggedIn: true, hadLogin: true } })
    expect(status?.tools.map((t) => t.name)).toEqual(['ping'])
    expect(manager.has('mcp__svc__ping')).toBe(true)
  }, 30_000)

  it('AC-3.12 (051) a login starts only through McpManager.login', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const host = fakeOAuthHost()
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    await manager.sync({ svc: http(fixture.url) }, true)
    await expect(manager.call('mcp__svc__ping', {}, new AbortController().signal)).rejects.toThrow()
    expect(host.calls).toEqual([])
    // a header server and an unknown name never start one either
    await manager.login('nobody')
    expect(host.calls).toEqual([])
  }, 30_000)
})

describe('login endings', () => {
  const tokensIn = (host: ReturnType<typeof fakeOAuthHost>): boolean => [...host.slots.values()].some((v) => 'tokens' in JSON.parse(v))

  it('AC-3.5 (051) a denied consent is needs-login with reason denied and nothing stored', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth', consent: 'deny' })
    const host = fakeOAuthHost({ authorize: async ({ url }) => ((await followConsent(url)).error ? { ok: false, reason: 'denied' } : { ok: true, code: 'x' }) })
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    await manager.login('svc')
    expect(stateOf(manager)).toMatchObject({ state: 'needs-login', login: { waiting: false, reason: 'denied', hadLogin: false, loggedIn: false } })
    expect(tokensIn(host)).toBe(false)
    expect(fixture.stats.codeExchanges).toBe(0)
  }, 30_000)

  it('AC-3.6 (051) timed-out and cancelled map to their reasons', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    for (const reason of ['timed-out', 'cancelled'] as const) {
      const host = fakeOAuthHost({ authorize: async () => ({ ok: false, reason }) })
      manager = new McpManager(() => {}, () => 'en', { host })
      await manager.sync({ svc: http(fixture.url) })
      await manager.login('svc')
      expect(stateOf(manager)).toMatchObject({ state: 'needs-login', login: { waiting: false, reason } })
      await manager.closeAll()
    }
  }, 30_000)

  it('AC-3.6 (051) cancelLogin ends a waiting login as cancelled and frees the listener', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    // like main: a cancel that comes before or after `authorize` still ends it as cancelled
    let release: (r: { ok: false; reason: 'cancelled' }) => void = () => {}
    let cancelled = false
    const host = fakeOAuthHost({ authorize: () => (cancelled ? Promise.resolve({ ok: false, reason: 'cancelled' }) : new Promise((resolve) => (release = resolve))) })
    const cancel = host.cancel
    host.cancel = (id) => {
      cancel(id)
      cancelled = true
      release({ ok: false, reason: 'cancelled' })
    }
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    const pending = manager.login('svc')
    await vi.waitFor(() => expect(stateOf(manager!)?.login?.waiting).toBe(true))
    manager.cancelLogin('svc')
    await pending
    expect(stateOf(manager)).toMatchObject({ state: 'needs-login', login: { waiting: false, reason: 'cancelled' } })
  }, 30_000)

  it('AC-3.16 (051) browser-failed ends the login and stores nothing', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const host = fakeOAuthHost({ authorize: async () => ({ ok: false, reason: 'browser-failed' }) })
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    await manager.login('svc')
    expect(stateOf(manager)).toMatchObject({ state: 'needs-login', login: { waiting: false, reason: 'browser-failed' } })
    expect(tokensIn(host)).toBe(false)
    expect(host.calls).toContain('cancel')
  }, 30_000)
})

describe('two logins', () => {
  it('AC-3.13 (051) a second login cancels the first', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const alive = new Set<string>()
    const waiters = new Map<string, (r: { ok: false; reason: 'cancelled' } | { ok: true; code: string }) => void>()
    const results: string[] = []
    const host = fakeOAuthHost({
      listen: async (id) => {
        alive.add(id)
        return { ok: true, redirectUrl: 'http://127.0.0.1:1/oauth/callback' }
      },
      authorize: ({ loginId, url }) =>
        new Promise((resolve) => {
          waiters.set(loginId, resolve)
          results.push(url ? loginId : '')
        })
    })
    const cancel = host.cancel
    host.cancel = (id) => {
      cancel(id)
      alive.delete(id)
      waiters.get(id)?.({ ok: false, reason: 'cancelled' })
    }
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    const first = manager.login('svc')
    await vi.waitFor(() => expect(waiters.size).toBe(1))
    const second = manager.login('svc')
    await vi.waitFor(() => expect(waiters.size).toBe(2))
    await first
    // the first ended and freed its listener; the second is still waiting, and the row still says so
    expect(alive.size).toBe(1)
    expect(stateOf(manager)?.login?.waiting).toBe(true)
    manager.cancelLogin('svc')
    await second
    expect(alive.size).toBe(0)
    expect(stateOf(manager)?.login).toMatchObject({ waiting: false, reason: 'cancelled' })
  }, 30_000)
})

describe('refresh', () => {
  const loggedIn = async (options: Parameters<typeof startOAuthMcpServer>[0] = {}) => {
    fixture = await startOAuthMcpServer({ auth: 'oauth', ...options })
    const host = fakeOAuthHost({ authorize: async ({ url }) => ({ ok: true, code: (await followConsent(url)).code ?? '' }) })
    const updates: string[] = []
    manager = new McpManager((servers) => updates.push(servers[0]?.state ?? ''), () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    await manager.login('svc')
    expect(stateOf(manager)?.state).toBe('connected')
    const stored = () => JSON.parse([...host.slots.values()][0]) as { tokens: { access_token: string; refresh_token: string; expires_at?: number } }
    return { host, updates, stored }
  }

  it('AC-4.1 (051) an expired token is refreshed and a rotated refresh token is stored', async () => {
    const { stored } = await loggedIn()
    const before = stored().tokens
    expect(before.expires_at).toBeGreaterThan(Date.now())
    fixture?.expireAccessTokens()
    await manager?.sync({ svc: http(fixture?.url ?? '') }, true)
    expect(stateOf(manager as McpManager)?.state).toBe('connected')
    expect(fixture?.stats.refreshes).toBe(1)
    const after = stored().tokens
    expect(after.refresh_token).not.toBe(before.refresh_token)
    expect(after.refresh_token).toBe(fixture?.issued.refresh.at(-1))
    expect(after.access_token).toBe(fixture?.issued.access.at(-1))
  }, 30_000)

  it('BR-5 (051) a refresh does not change the entry sync compares and never reconnects the server', async () => {
    const { updates } = await loggedIn()
    fixture?.expireAccessTokens()
    await manager?.sync({ svc: http(fixture?.url ?? '') }, true)
    const seen = updates.length
    const requests = fixture?.stats.mcpRequests
    await manager?.sync({ svc: http(fixture?.url ?? '') })
    expect(updates.slice(seen).filter((s) => s === 'connecting')).toEqual([])
    expect(fixture?.stats.mcpRequests).toBe(requests)
    expect(stateOf(manager as McpManager)?.state).toBe('connected')
  }, 30_000)

  it('AC-4.5 (051) ten concurrent calls with an expired token send exactly one refresh', async () => {
    await loggedIn()
    fixture?.expireAccessTokens()
    const signal = new AbortController().signal
    const results = await Promise.all(Array.from({ length: 10 }, () => (manager as McpManager).call('mcp__svc__ping', {}, signal)))
    expect(results.every((r) => r.text === 'pong' && !r.isError)).toBe(true)
    expect(fixture?.stats.refreshes).toBe(1)
    expect(stateOf(manager as McpManager)?.state).toBe('connected')
  }, 30_000)

  it('AC-4.2 (051) a 401 mid-run is retried once after a refresh', async () => {
    await loggedIn()
    fixture?.expireAccessTokens()
    const signal = new AbortController().signal
    await expect((manager as McpManager).call('mcp__svc__ping', {}, signal)).resolves.toEqual({ text: 'pong', isError: false })
    expect(fixture?.stats.refreshes).toBe(1)
  }, 30_000)

  it('AC-4.2 (051) a second 401 right after the refresh is not retried a third time', async () => {
    // every token the server issues is already expired when it arrives
    await loggedIn()
    ;(fixture as OAuthFixture).options.tokenTtlMs = -1000
    fixture?.expireAccessTokens()
    const refreshes = fixture?.stats.refreshes ?? 0
    const unauthorized = fixture?.stats.mcpUnauthorized ?? 0
    await expect((manager as McpManager).call('mcp__svc__ping', {}, new AbortController().signal)).rejects.toThrow()
    expect((fixture?.stats.refreshes ?? 0) - refreshes).toBe(1)
    expect((fixture?.stats.mcpUnauthorized ?? 0) - unauthorized).toBe(2)
  }, 30_000)

  it('AC-4.3 (051) invalid_grant drops the tokens, goes needs-login and returns the model-facing text', async () => {
    const { host, stored } = await loggedIn()
    const opened = host.calls.length
    ;(fixture as OAuthFixture).options.refresh = 'invalid_grant'
    fixture?.expireAccessTokens()
    const failure = await (manager as McpManager).call('mcp__svc__ping', {}, new AbortController().signal).catch((e: Error) => e)
    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toBe('MCP server "svc" needs the person to log in again. Ask them to open Settings > MCP connectors and press "Log in". Do not ask for a token.')
    expect(stateOf(manager as McpManager)).toMatchObject({ state: 'needs-login', tools: [], login: { reason: 'expired', hadLogin: true, loggedIn: false, waiting: false } })
    expect((manager as McpManager).toolSpecs()).toEqual([])
    expect([...host.slots.values()].some((v) => 'tokens' in JSON.parse(v))).toBe(false)
    expect(host.calls.length).toBe(opened)
    void stored
    // the run continues: asking again gives the same plain error, not a crash
    await expect((manager as McpManager).call('mcp__svc__ping', {}, new AbortController().signal)).rejects.toThrow()
  }, 30_000)

  it('AC-4.4 (051) a refresh that fails on network or 5xx is error and keeps the tokens; a later sync succeeds with no login', async () => {
    const { host, stored } = await loggedIn()
    const kept = stored().tokens.refresh_token
    ;(fixture as OAuthFixture).options.refresh = 'server-error'
    fixture?.expireAccessTokens()
    const calls = host.calls.length
    await (manager as McpManager).sync({ svc: http(fixture?.url ?? '') }, true)
    expect(stateOf(manager as McpManager)).toMatchObject({ state: 'error', tools: [] })
    expect(stored().tokens.refresh_token).toBe(kept)
    // offline: the service is gone
    const url = fixture?.url ?? ''
    await fixture?.stop()
    await (manager as McpManager).sync({ svc: http(url) }, true)
    expect(stateOf(manager as McpManager)?.state).toBe('error')
    expect(stored().tokens.refresh_token).toBe(kept)
    expect(host.calls.length).toBe(calls)
  }, 30_000)

  it('AC-4.4 (051) after the service recovers a sync connects with no login', async () => {
    const { host, stored } = await loggedIn()
    ;(fixture as OAuthFixture).options.refresh = 'server-error'
    fixture?.expireAccessTokens()
    await (manager as McpManager).sync({ svc: http(fixture?.url ?? '') }, true)
    expect(stateOf(manager as McpManager)?.state).toBe('error')
    ;(fixture as OAuthFixture).options.refresh = 'ok'
    const calls = host.calls.length
    await (manager as McpManager).sync({ svc: http(fixture?.url ?? '') }, true)
    expect(stateOf(manager as McpManager)?.state).toBe('connected')
    expect(host.calls.length).toBe(calls)
    expect(stored().tokens.access_token).toBe(fixture?.issued.access.at(-1))
  }, 30_000)
})

describe('logout', () => {
  const setup = async (revocation: 'ok' | 'fails' | 'absent') => {
    fixture = await startOAuthMcpServer({ auth: 'oauth', revocation })
    const host = fakeOAuthHost({ authorize: async ({ url }) => ({ ok: true, code: (await followConsent(url)).code ?? '' }) })
    host.slots.set('mcp:other@https://other.example', JSON.stringify({ tokens: { access_token: 'keep-me', token_type: 'Bearer' } }))
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    await manager.login('svc')
    expect(stateOf(manager)?.state).toBe('connected')
    return host
  }
  const mine = (host: ReturnType<typeof fakeOAuthHost>) => JSON.parse([...host.slots.entries()].find(([k]) => k.startsWith('mcp:svc@'))?.[1] ?? '{}') as { tokens?: unknown; client?: { client_id: string }; hadLogin?: boolean }

  for (const revocation of ['ok', 'fails', 'absent'] as const) {
    it(`AC-5.1 (051) logout deletes tokens, revokes best effort, keeps the registration and leaves other servers alone (revocation ${revocation})`, async () => {
      const host = await setup(revocation)
      const client = mine(host).client?.client_id
      expect(client).toBeTruthy()
      await (manager as McpManager).logout('svc')
      expect(fixture?.stats.revocations).toBe(revocation === 'absent' ? 0 : 1)
      expect(mine(host).tokens).toBeUndefined()
      expect(mine(host).client?.client_id).toBe(client)
      expect(host.slots.get('mcp:other@https://other.example')).toContain('keep-me')
      expect(stateOf(manager as McpManager)).toMatchObject({ state: 'needs-login', tools: [], login: { hadLogin: true, loggedIn: false } })
      expect(fixture?.stats.registrations).toBe(1)
    }, 30_000)
  }

  it('AC-5.2 (051) log in again replaces credentials only after a successful login', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    let answer: 'deny' | 'accept' = 'deny'
    const host = fakeOAuthHost({ authorize: async ({ url }) => (answer === 'deny' ? { ok: false, reason: 'denied' } : { ok: true, code: (await followConsent(url)).code ?? '' }) })
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    answer = 'accept'
    await manager.login('svc')
    const first = JSON.parse([...host.slots.values()][0]).tokens.access_token as string
    answer = 'deny'
    await manager.login('svc')
    // the old login still works and the row says why the new one did not happen
    expect(stateOf(manager)).toMatchObject({ state: 'connected', login: { reason: 'denied', hadLogin: true, loggedIn: true, waiting: false } })
    expect(JSON.parse([...host.slots.values()][0]).tokens.access_token).toBe(first)
    await expect(manager.call('mcp__svc__ping', {}, new AbortController().signal)).resolves.toMatchObject({ text: 'pong' })
    answer = 'accept'
    await manager.login('svc')
    expect(JSON.parse([...host.slots.values()][0]).tokens.access_token).not.toBe(first)
    expect(stateOf(manager)).toMatchObject({ state: 'connected', login: { loggedIn: true } })
    expect(stateOf(manager)?.login?.reason).toBeUndefined()
  }, 30_000)
})

describe('credential cleanup', () => {
  const loggedInHost = async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const host = fakeOAuthHost({ authorize: async ({ url }) => ({ ok: true, code: (await followConsent(url)).code ?? '' }) })
    host.slots.set('mcp:svc2@http://x.example', 'keep')
    host.slots.set('mcp:svc@http://old.example', 'old-origin-leftover')
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url), svc2: http('http://x.example/mcp', { Authorization: 'Bearer z' }) })
    await manager.login('svc')
    expect(stateOf(manager)?.state).toBe('connected')
    return host
  }
  const slotsOf = (host: ReturnType<typeof fakeOAuthHost>, name: string) => [...host.slots.keys()].filter((k) => k.startsWith(`mcp:${name}@`))

  it('AC-3.10 (051) changing the URL origin, renaming or removing a server deletes its slot and a token is never sent to another origin', async () => {
    const host = await loggedInHost()
    expect(slotsOf(host, 'svc').length).toBeGreaterThan(0)
    const second = await startOAuthMcpServer({ auth: 'oauth' })
    try {
      // same name, other origin: the old login is gone and nothing of it reaches the new server
      await manager?.sync({ svc: http(second.url), svc2: http('http://x.example/mcp', { Authorization: 'Bearer z' }) })
      expect(slotsOf(host, 'svc')).toEqual([])
      expect(stateOf(manager as McpManager)?.state).toBe('needs-login')
      expect(second.stats.mcpUnauthorized).toBeGreaterThan(0)
      expect([...host.slots.values()].join()).not.toContain('access-')
    } finally {
      await second.stop()
    }
    expect(host.slots.get('mcp:svc2@http://x.example')).toBe('keep')
  }, 30_000)

  it('AC-5.3 (051) removing a server deletes its tokens, registration and client secret', async () => {
    const host = await loggedInHost()
    await manager?.sync({ svc2: http('http://x.example/mcp', { Authorization: 'Bearer z' }) })
    expect(slotsOf(host, 'svc')).toEqual([])
    expect(host.slots.get('mcp:svc2@http://x.example')).toBe('keep')
    expect(manager?.statuses().map((s) => s.name)).toEqual(['svc2'])
  }, 30_000)
})

describe('bad input', () => {
  it('AC-3.1 (051) a server with an invalid address is an error row, not a crash', async () => {
    manager = new McpManager(() => {}, () => 'en', { host: fakeOAuthHost() })
    await manager.sync({ svc: http('not a url') })
    expect(stateOf(manager)?.state).toBe('error')
    await manager.sync({ svc: http('https://example.invalid/mcp') })
    await manager.sync({})
  }, 30_000)
})


describe('audit', () => {
  it('AC-8.1 (051) logins, logouts and a refresh failure write mcp.login and mcp.logout entries with the server name; a good refresh writes none', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const events: AuditEvent[] = []
    let answer: 'deny' | 'accept' = 'deny'
    const host = fakeOAuthHost({ authorize: async ({ url }) => (answer === 'deny' ? { ok: false, reason: 'denied' } : { ok: true, code: (await followConsent(url)).code ?? '' }) })
    manager = new McpManager(() => {}, () => 'en', { host, audit: (event) => events.push(event) })
    const summary = () => events.splice(0).map((e) => `${e.action}:${e.outcome}:${e.detail?.result ?? ''}`)
    await manager.sync({ svc: http(fixture.url) })
    expect(summary()).toEqual([])

    await manager.login('svc')
    expect(summary()).toEqual(['mcp.login:ok:started', 'mcp.login:denied:denied'])
    answer = 'accept'
    await manager.login('svc')
    expect(summary()).toEqual(['mcp.login:ok:started', 'mcp.login:ok:succeeded'])

    // a good refresh writes nothing
    fixture.expireAccessTokens()
    await manager.call('mcp__svc__ping', {}, new AbortController().signal)
    expect(fixture.stats.refreshes).toBe(1)
    expect(summary()).toEqual([])

    // a refresh that sends the server to needs-login does
    fixture.options.refresh = 'invalid_grant'
    fixture.expireAccessTokens()
    await manager.call('mcp__svc__ping', {}, new AbortController().signal).catch(() => {})
    expect(summary()).toEqual(['mcp.login:error:refresh-failed'])

    answer = 'accept'
    fixture.options.refresh = 'ok'
    await manager.login('svc')
    events.length = 0
    await manager.logout('svc')
    expect(summary()).toEqual(['mcp.logout:ok:'])
    manager.cancelLogin('svc')

    // never anything but the name, an outcome and a short result
    await manager.login('svc')
    for (const event of events) {
      expect(event.target).toBe('svc')
      expect(JSON.stringify(event)).not.toMatch(/code|state=|access-|refresh-|\?/)
    }
  }, 30_000)
})

describe('own app and the admin message', () => {
  const own = (url: string): McpServerConfig => ({ type: 'http', url, enabled: true, clientId: 'own-app-id' })

  it('AC-6.7 (051) port-busy opens no browser, is needs-login with the plain reason and stores nothing', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const host = fakeOAuthHost({ listen: async () => ({ ok: false, reason: 'port-busy' }) })
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: http(fixture.url) })
    await manager.login('svc')
    expect(stateOf(manager)).toMatchObject({ state: 'needs-login', login: { waiting: false, reason: 'port-busy' } })
    expect(host.calls).not.toContain('authorize')
    expect(host.slots.size).toBe(0)
  }, 30_000)

  it('AC-6.1 (051) a configured client id skips dynamic registration', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const ports: (number | 'any')[] = []
    const host = fakeOAuthHost({
      listen: async (_id, port) => {
        ports.push(port)
        return { ok: true, redirectUrl: loopbackRedirectUrl(OAUTH_FIXED_PORT) }
      },
      authorize: async ({ url }) => ({ ok: true, code: (await followConsent(url)).code ?? '' })
    })
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: own(fixture.url) })
    await manager.login('svc')
    expect(fixture.stats.registrations).toBe(0)
    expect(ports).toEqual([OAUTH_FIXED_PORT])
    expect(stateOf(manager)?.state).toBe('connected')
  }, 30_000)

  it('AC-6.2 (051) a rejected registration is needs-login with needsOwnApp and the plain reason', async () => {
    for (const dynamicRegistration of ['rejects', false] as const) {
      fixture = await startOAuthMcpServer({ auth: 'oauth', dynamicRegistration })
      const host = fakeOAuthHost()
      manager = new McpManager(() => {}, () => 'en', { host })
      await manager.sync({ svc: http(fixture.url) })
      await manager.login('svc')
      expect(stateOf(manager), String(dynamicRegistration)).toMatchObject({ state: 'needs-login', login: { waiting: false, reason: 'registration-rejected', needsOwnApp: true, redirectUrl: loopbackRedirectUrl(OAUTH_FIXED_PORT) } })
      expect(host.calls).not.toContain('authorize')
      await manager.closeAll()
      await fixture.stop()
    }
  }, 30_000)

  it('AC-6.3 (051) a client id exposes the fixed redirect address in the status', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    manager = new McpManager(() => {}, () => 'en', { host: fakeOAuthHost() })
    await manager.sync({ svc: own(fixture.url) })
    expect(stateOf(manager)?.login?.redirectUrl).toBe(loopbackRedirectUrl(OAUTH_FIXED_PORT))
    await manager.sync({ svc: http(fixture.url) })
    expect(stateOf(manager)?.login?.redirectUrl).toBeUndefined()
  }, 30_000)

  it('AC-3.7 (051) dynamic registration uses a random port, an own client the fixed one', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const ports: (number | 'any')[] = []
    const host = fakeOAuthHost({
      listen: async (_id, port) => {
        ports.push(port)
        return { ok: false, reason: 'port-busy' }
      }
    })
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ a: http(fixture.url), b: own(fixture.url) })
    await manager.login('a')
    await manager.login('b')
    expect(ports).toEqual(['any', OAUTH_FIXED_PORT])
  }, 30_000)
})

describe('reconnection', () => {
  /** A scheduler the test drives: nothing runs until `fire`. */
  const fakeScheduler = () => {
    const pending = new Map<number, { fn: () => void; ms: number }>()
    let next = 0
    return {
      pending,
      scheduler: {
        set: (fn: () => void, ms: number) => {
          pending.set(++next, { fn, ms })
          return next
        },
        clear: (handle: unknown) => void pending.delete(handle as number)
      },
      delays: () => [...pending.values()].map((p) => p.ms),
      async fire(m: McpManager) {
        const [id, job] = [...pending.entries()][0] ?? []
        if (id === undefined || !job) throw new Error('nothing scheduled')
        pending.delete(id)
        job.fn()
        await vi.waitFor(() => expect(m.statuses()[0]?.state).not.toBe('connecting'))
      }
    }
  }
  /** An address nothing listens on: the connection is refused, a network failure. */
  const deadUrl = async (): Promise<string> => {
    const probe = await startOAuthMcpServer({ auth: 'none' })
    const url = probe.url
    await probe.stop()
    return url
  }

  it('AC-7.1 (051) an http server in error is retried on that schedule and then stops', async () => {
    const url = await deadUrl()
    const fake = fakeScheduler()
    const states: string[] = []
    manager = new McpManager((servers) => states.push(servers[0]?.state ?? ''), () => 'en', { scheduler: fake.scheduler })
    await manager.sync({ svc: http(url) })
    expect(stateOf(manager)?.state).toBe('error')
    const seen: number[][] = [fake.delays()]
    for (let attempt = 0; attempt < 3; attempt++) {
      states.length = 0
      await fake.fire(manager)
      expect(states).toContain('connecting')
      expect(stateOf(manager)?.state).toBe('error')
      seen.push(fake.delays())
    }
    expect(seen).toEqual([[5_000], [30_000], [120_000], [600_000]])
    await fake.fire(manager)
    expect(fake.delays()).toEqual([])
    expect(stateOf(manager)?.state).toBe('error')
  }, 30_000)

  it('AC-7.1 (051) stdio and needs-login servers are never retried', async () => {
    const fake = fakeScheduler()
    manager = new McpManager(() => {}, () => 'en', { scheduler: fake.scheduler, host: fakeOAuthHost() })
    await manager.sync({ local: { type: 'stdio', command: 'alma-no-such-command-051', enabled: true } })
    expect(manager.statuses()[0]?.state).toBe('error')
    expect(fake.delays()).toEqual([])
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    await manager.sync({ svc: http(fixture.url) })
    expect(stateOf(manager)?.state).toBe('needs-login')
    expect(fake.delays()).toEqual([])
  }, 30_000)

  it('AC-7.2 (051) Reconnect, edit or remove cancels pending retries and no stale attempt is shown', async () => {
    const url = await deadUrl()
    const fake = fakeScheduler()
    const states: string[] = []
    manager = new McpManager((servers) => states.push(servers.map((s) => s.state).join()), () => 'en', { scheduler: fake.scheduler })
    await manager.sync({ svc: http(url) })
    expect(fake.delays()).toEqual([5_000])
    // Reconnect and edit: the old timer is gone, the new failure schedules the first delay again
    await manager.sync({ svc: http(url) }, true)
    expect(fake.delays()).toEqual([5_000])
    await manager.sync({ svc: { ...http(url), tools: ['x'] } })
    expect(fake.delays()).toEqual([5_000])
    // remove: nothing pending, and a timer that was already handed out does nothing
    const stale = [...fake.pending.values()][0].fn
    await manager.sync({})
    expect(fake.delays()).toEqual([])
    states.length = 0
    stale()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(states).toEqual([])
    expect(manager.statuses()).toEqual([])
    // closing the manager cancels too
    await manager.sync({ svc: http(url) })
    expect(fake.delays()).toEqual([5_000])
    await manager.closeAll()
    expect(fake.delays()).toEqual([])
  }, 30_000)

  it('AC-7.3 (051) a call to a down server fails as today and starts no retry', async () => {
    fixture = await startOAuthMcpServer({ auth: 'none' })
    const fake = fakeScheduler()
    manager = new McpManager(() => {}, () => 'en', { scheduler: fake.scheduler })
    await manager.sync({ svc: http(fixture.url) })
    expect(stateOf(manager)?.state).toBe('connected')
    await fixture.stop()
    await expect(manager.call('mcp__svc__ping', {}, new AbortController().signal)).rejects.toThrow()
    expect(fake.delays()).toEqual([])
  }, 30_000)
})
