import { describe, expect, expectTypeOf, it } from 'vitest'
import type { HostRequest, McpLoginReason, McpLoginView, McpServerConfig, McpServerStatus, OAuthHostReply, CoordinatorRequest } from '../src/shared/types'
import { classifyMcpFailure, loginNotices, mcpSidebarSummary, redactSecrets, credentialSlot, credentialSlotPrefix, isAllowedOAuthUrl, slotOrigin, loopbackRedirectUrl, validateCallback, OAUTH_CALLBACK_PATH, OAUTH_FIXED_PORT, OAUTH_LOGIN_TIMEOUT_MS, MCP_RETRY_DELAYS_MS, nextRetryDelay, shouldAutoRetry } from '../src/shared/oauth'
import { isPrivateHost } from '../src/shared/private-host'

describe('private host (shared)', () => {
  it('BR-13 (051) isPrivateHost is importable from shared', () => {
    for (const host of ['localhost', '127.0.0.1', '192.168.0.10', '10.1.2.3', '172.20.0.1', '[::1]', 'printer.local', 'fd00::1']) expect(isPrivateHost(host)).toBe(true)
    for (const host of ['www.espn.com.ar', '8.8.8.8', '172.32.0.1', '2606:4700::1111']) expect(isPrivateHost(host)).toBe(false)
  })
})

describe('redirect address', () => {
  it('AC-3.15 (051) every redirect is http://127.0.0.1:<port>/oauth/callback', () => {
    for (const port of [1, 80, 47615, 54321, 65535, OAUTH_FIXED_PORT]) {
      const url = new URL(loopbackRedirectUrl(port))
      expect(loopbackRedirectUrl(port)).toBe(`http://127.0.0.1:${port}/oauth/callback`)
      expect(url.protocol).toBe('http:')
      expect(url.hostname).toBe('127.0.0.1')
      expect(url.pathname).toBe(OAUTH_CALLBACK_PATH)
      expect(loopbackRedirectUrl(port)).not.toContain('localhost')
    }
    expect(OAUTH_LOGIN_TIMEOUT_MS).toBe(300_000)
    expect(OAUTH_FIXED_PORT).toBe(47615)
  })
})

describe('callback validation', () => {
  const check = (url: string, method = 'GET') => validateCallback({ method, url, expectedState: 'right' })

  it('AC-3.4 (051) validateCallback rejects wrong state, missing state, other path, other method', () => {
    expect(check('/oauth/callback?code=c&state=wrong')).toEqual({ kind: 'reject', status: 400 })
    expect(check('/oauth/callback?code=c')).toEqual({ kind: 'reject', status: 400 })
    expect(check('/x?code=c&state=right')).toEqual({ kind: 'reject', status: 404 })
    expect(check('/oauth/callback/?code=c&state=right')).toEqual({ kind: 'reject', status: 404 })
    expect(check('/oauth/callback?code=c&state=right', 'POST')).toEqual({ kind: 'reject', status: 405 })
    expect(check('/oauth/callback?code=c&state=right&state=right')).toEqual({ kind: 'reject', status: 400 })
    expect(check('/oauth/callback?code=c&state=right&state=wrong')).toEqual({ kind: 'reject', status: 400 })
    expect(check('/oauth/callback?code=a&code=b&state=right')).toEqual({ kind: 'reject', status: 400 })
    expect(check('/oauth/callback?code=c&state=right&' + 'x='.padEnd(10_000, 'a'))).toEqual({ kind: 'reject', status: 400 })
    expect(check('http://[bad')).toEqual({ kind: 'reject', status: 400 })
    expect(check('not a url at all')).toEqual({ kind: 'reject', status: 404 })
    expect(check('')).toEqual({ kind: 'reject', status: 404 })
  })

  it('AC-9.4 (051) validateCallback returns the code, or denied for an error param', () => {
    expect(check('/oauth/callback?code=abc%20d&state=right')).toEqual({ kind: 'code', code: 'abc d' })
    expect(check('/oauth/callback?state=right&error=access_denied')).toEqual({ kind: 'denied', error: 'access_denied' })
    expect(check('/oauth/callback?code=c&state=right&error=access_denied')).toEqual({ kind: 'denied', error: 'access_denied' })
    expect(check('/oauth/callback?state=right')).toEqual({ kind: 'reject', status: 400 })
    // an error with the wrong state must not cancel somebody else's login
    expect(check('/oauth/callback?state=wrong&error=access_denied')).toEqual({ kind: 'reject', status: 400 })
  })
})

describe('metadata URL guard', () => {
  const server = 'https://mcp.example.com/mcp'
  it('AC-3.8 (051) isAllowedOAuthUrl', () => {
    const yes = ['https://auth.example.com/authorize', 'https://auth.example.com:8443/token?x=1', 'https://8.8.8.8/x']
    const no = [
      'http://auth.example.com/authorize',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/html,hi',
      'https://127.0.0.1/x',
      'https://localhost/x',
      'https://10.0.0.5/x',
      'https://192.168.1.1/x',
      'https://169.254.169.254/latest',
      'https://[::1]/x',
      'https://[fd00::1]/x',
      'https://2130706433/x',
      'https://0x7f.1/x',
      'https://user:pass@auth.example.com/x',
      'https://user@auth.example.com/x',
      'not a url',
      ''
    ]
    for (const url of yes) expect(isAllowedOAuthUrl(url, server), url).toBe(true)
    for (const url of no) expect(isAllowedOAuthUrl(url, server), url).toBe(false)
  })

  it('AC-3.8 (051) a self-hosted server on a private host may only use that exact host, over http too', () => {
    const own = 'http://127.0.0.1:8123/mcp'
    expect(isAllowedOAuthUrl('http://127.0.0.1:8123/authorize', own)).toBe(true)
    expect(isAllowedOAuthUrl('http://127.0.0.1:9999/token', own)).toBe(true)
    expect(isAllowedOAuthUrl('http://127.0.0.2/token', own)).toBe(false)
    expect(isAllowedOAuthUrl('https://auth.example.com/token', own)).toBe(false)
    expect(isAllowedOAuthUrl('http://localhost/token', own)).toBe(false)
    expect(isAllowedOAuthUrl('http://user:p@127.0.0.1/token', own)).toBe(false)
    expect(isAllowedOAuthUrl('https://auth.example.com/token', 'nonsense')).toBe(false)
  })
})

describe('credential slot', () => {
  it('AC-3.10 (051) credentialSlot binds name and origin', () => {
    const slot = credentialSlot('mcp', 'monday', 'https://mcp.monday.com/mcp')
    expect(slot).toBe('mcp:monday@https://mcp.monday.com')
    expect(slotOrigin(slot)).toBe('https://mcp.monday.com')
    expect(credentialSlot('mcp', 'monday', 'https://other.example.com/mcp')).not.toBe(slot)
    expect(credentialSlot('mcp', 'monday', 'http://mcp.monday.com/mcp')).not.toBe(slot)
    expect(credentialSlot('mcp', 'monday', 'https://mcp.monday.com:8443/x')).not.toBe(slot)
    // path and query do not matter
    expect(credentialSlot('mcp', 'monday', 'https://mcp.monday.com/other?x=1#h')).toBe(slot)
    expect(credentialSlot('mcp', 'monday', 'HTTPS://MCP.MONDAY.COM')).toBe(slot)
  })

  it('AC-3.10 (051) a name with @ or : cannot collide with another name or origin', () => {
    const a = credentialSlot('mcp', 'a@https://evil.example', 'https://x.example')
    const b = credentialSlot('mcp', 'a', 'https://evil.example')
    expect(a).not.toBe(b)
    expect(slotOrigin(a)).toBe('https://x.example')
    expect(credentialSlot('mcp', 'a:b', 'https://x.example')).not.toBe(credentialSlot('mcp:a', 'b', 'https://x.example'))
    // the prefix of one name never matches the slot of a longer name
    expect(credentialSlot('mcp', 'monday2', 'https://x.example').startsWith(credentialSlotPrefix('mcp', 'monday'))).toBe(false)
    expect(credentialSlot('mcp', 'monday', 'https://x.example').startsWith(credentialSlotPrefix('mcp', 'monday'))).toBe(true)
    expect(slotOrigin(credentialSlot('google', 'person@example.com', 'https://accounts.google.com'))).toBe('https://accounts.google.com')
  })
})

describe('failure classification', () => {
  const named = (name: string, props: Record<string, unknown> = {}, message = ''): Error => Object.assign(new Error(message), { name }, props)
  const ctx = (over: Partial<{ phase: 'connect' | 'refresh' | 'login' | 'call'; hasAuthHeader: boolean; hadTokens: boolean }> = {}) => ({ phase: 'connect' as const, hasAuthHeader: false, hadTokens: false, ...over })
  const http = (status: number): Error => named('StreamableHTTPError', { code: status }, `Streamable HTTP error: ${status}`)

  it('AC-9.3 (051) classifyMcpFailure: 401 with and without an Authorization header', () => {
    expect(classifyMcpFailure(named('UnauthorizedError'), ctx())).toBe('needs-login')
    expect(classifyMcpFailure(http(401), ctx())).toBe('needs-login')
    expect(classifyMcpFailure(named('UnauthorizedError'), ctx({ hasAuthHeader: true }))).toBe('rejected-credentials')
    expect(classifyMcpFailure(http(401), ctx({ hasAuthHeader: true }))).toBe('rejected-credentials')
    expect(classifyMcpFailure(http(401), ctx({ phase: 'refresh', hadTokens: true }))).toBe('needs-login')
    expect(classifyMcpFailure(http(401), ctx({ phase: 'call', hasAuthHeader: true }))).toBe('rejected-credentials')
  })

  it('AC-9.3 (051) classifyMcpFailure: the SDK stopped before registering, or the passive provider asked for a login', () => {
    expect(classifyMcpFailure(new Error('OAuth client information must be saveable for dynamic registration'), ctx())).toBe('needs-login')
    expect(classifyMcpFailure(named('LoginRequiredError'), ctx())).toBe('needs-login')
  })

  it('AC-9.3 (051) classifyMcpFailure: a grant that no longer works is needs-login in refresh and call', () => {
    for (const code of ['invalid_grant', 'invalid_client', 'unauthorized_client']) {
      for (const phase of ['refresh', 'call'] as const) {
        expect(classifyMcpFailure(named('OAuthError', { errorCode: code }), ctx({ phase, hadTokens: true })), `${code} ${phase}`).toBe('needs-login')
      }
    }
    expect(classifyMcpFailure(named('InvalidGrantError', {}, 'invalid_grant'), ctx({ phase: 'refresh' }))).toBe('needs-login')
    // a bad code exchange during a login is not "log in again"
    expect(classifyMcpFailure(named('OAuthError', { errorCode: 'invalid_grant' }), ctx({ phase: 'login' }))).toBe('other')
  })

  it('AC-9.3 (051) classifyMcpFailure: a registration the service refused', () => {
    expect(classifyMcpFailure(new Error('Incompatible auth server: does not support dynamic client registration'), ctx({ phase: 'login' }))).toBe('registration-rejected')
    expect(classifyMcpFailure(named('InvalidClientMetadataError'), ctx({ phase: 'login' }))).toBe('registration-rejected')
    expect(classifyMcpFailure(named('RegistrationError', { status: 403 }), ctx({ phase: 'login' }))).toBe('registration-rejected')
  })

  it('AC-9.3 (051) classifyMcpFailure: network and server trouble is retryable', () => {
    for (const code of ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET']) expect(classifyMcpFailure(Object.assign(new Error('x'), { code }), ctx()), code).toBe('network-or-server')
    for (const status of [500, 502, 503, 408, 429]) expect(classifyMcpFailure(http(status), ctx()), String(status)).toBe('network-or-server')
    expect(classifyMcpFailure(named('TimeoutError'), ctx())).toBe('network-or-server')
    expect(classifyMcpFailure(named('AbortError'), ctx())).toBe('network-or-server')
    expect(classifyMcpFailure(new TypeError('fetch failed'), ctx())).toBe('network-or-server')
    expect(classifyMcpFailure(http(500), ctx({ phase: 'refresh', hadTokens: true }))).toBe('network-or-server')
    expect(classifyMcpFailure(http(404), ctx())).toBe('other')
  })

  it('AC-9.3 (051) classifyMcpFailure: wrapped errors are judged by the cause chain, innermost first; odd shapes are other', () => {
    const inner = Object.assign(new Error('connect'), { code: 'ECONNREFUSED' })
    expect(classifyMcpFailure(new TypeError('fetch failed', { cause: inner }), ctx())).toBe('network-or-server')
    expect(classifyMcpFailure(new Error('wrapper', { cause: named('UnauthorizedError') }), ctx())).toBe('needs-login')
    expect(classifyMcpFailure(new Error('wrapper', { cause: new Error('wrapper2', { cause: http(503) }) }), ctx())).toBe('network-or-server')
    const loop = new Error('loop')
    ;(loop as { cause?: unknown }).cause = loop
    expect(classifyMcpFailure(loop, ctx())).toBe('other')
    for (const odd of [null, undefined, 'ECONNREFUSED', 42, {}, { status: 'x' }, []]) expect(classifyMcpFailure(odd, ctx())).toBe('other')
    expect(classifyMcpFailure({ status: 401 }, ctx())).toBe('needs-login')
  })
})

describe('secret redaction', () => {
  it('AC-8.2 (051) redactSecrets strips every known value, also inside JSON and URL-encoded text, and ignores empty secrets', () => {
    const secret = 'tok/en+with "odd" chars&=é'
    const other = 'sk-second-secret'
    const raw = `failed ${secret} and ${other}; json ${JSON.stringify({ a: secret })}; url ?x=${encodeURIComponent(secret)}&${new URLSearchParams({ y: secret }).toString()}`
    const out = redactSecrets(raw, [secret, '', other])
    expect(out).not.toContain(secret)
    expect(out).not.toContain(other)
    expect(out).not.toContain(JSON.stringify(secret).slice(1, -1))
    expect(out).not.toContain(encodeURIComponent(secret))
    expect(out).not.toContain(new URLSearchParams({ y: secret }).toString().slice(2))
    expect(out).toContain('failed')
    // an empty secret must not blank out the whole text
    expect(redactSecrets('hello', [''])).toBe('hello')
    expect(redactSecrets('hello', [])).toBe('hello')
    // a secret that contains another secret is removed whole
    expect(redactSecrets('abcdef', ['abc', 'abcdef'])).not.toContain('def')
  })
})

describe('login notices', () => {
  const server = (name: string, state: string, hadLogin = true) => ({ name, state, login: { hadLogin } })
  const none = new Set<string>()

  it('AC-4.6 (051) loginNotices notices a server once per session', () => {
    const fell = loginNotices([server('a', 'connected')], [server('a', 'needs-login')], none)
    expect(fell.names).toEqual(['a'])
    expect([...fell.noticed]).toEqual(['a'])
    // already noticed: still needs login, no second notice
    expect(loginNotices([server('a', 'needs-login')], [server('a', 'needs-login')], fell.noticed).names).toEqual([])
    expect(loginNotices([server('a', 'connecting')], [server('a', 'needs-login')], fell.noticed).names).toEqual([])
    // recovered, then fell again: noticed again
    const recovered = loginNotices([server('a', 'needs-login')], [server('a', 'connected')], fell.noticed)
    expect(recovered.names).toEqual([])
    expect(recovered.noticed.has('a')).toBe(false)
    expect(loginNotices([server('a', 'connected')], [server('a', 'needs-login')], recovered.noticed).names).toEqual(['a'])
  })

  it('AC-4.6 (051) loginNotices says nothing on the first load, for a server that never had a login, or for a server that disappears', () => {
    expect(loginNotices([], [server('a', 'needs-login')], none).names).toEqual([])
    expect(loginNotices([server('a', 'connecting')], [server('a', 'needs-login', false)], none).names).toEqual([])
    const gone = loginNotices([server('a', 'needs-login')], [], new Set(['a']))
    expect(gone.names).toEqual([])
    expect(gone.noticed.has('a')).toBe(false)
    const two = loginNotices([server('a', 'connected'), server('b', 'connected')], [server('a', 'needs-login'), server('b', 'needs-login')], none)
    expect(two.names).toEqual(['a', 'b'])
  })
})


describe('sidebar summary', () => {
  it('AC-9.2 (051) mcpSidebarSummary counts connected, failing and needs-login', () => {
    expect(mcpSidebarSummary([])).toEqual({ connected: 0, failing: 0, needsLogin: 0 })
    expect(mcpSidebarSummary([{ state: 'needs-login' }, { state: 'needs-login' }])).toEqual({ connected: 0, failing: 0, needsLogin: 2 })
    expect(mcpSidebarSummary([{ state: 'connected' }, { state: 'error' }, { state: 'needs-login' }, { state: 'connecting' }, { state: 'disabled' }])).toEqual({
      connected: 1,
      failing: 1,
      needsLogin: 1
    })
    // disabled servers count nowhere
    expect(mcpSidebarSummary([{ state: 'disabled' }, { state: 'disabled' }])).toEqual({ connected: 0, failing: 0, needsLogin: 0 })
  })
})

describe('types', () => {
  it('types (051) McpServerStatus carries needs-login and a login view; the http entry carries clientId and clientSecret; the three requests and the host requests exist', () => {
    expectTypeOf<McpServerStatus['state']>().toEqualTypeOf<'disabled' | 'connecting' | 'connected' | 'error' | 'needs-login'>()
    expectTypeOf<McpServerStatus['login']>().toEqualTypeOf<McpLoginView | undefined>()
    expectTypeOf<McpLoginView['reason']>().toEqualTypeOf<McpLoginReason | undefined>()
    expectTypeOf<McpLoginReason>().toEqualTypeOf<'cancelled' | 'denied' | 'timed-out' | 'expired' | 'registration-rejected' | 'browser-failed' | 'port-busy'>()
    expectTypeOf<Extract<McpServerConfig, { type: 'http' }>['clientId']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<Extract<McpServerConfig, { type: 'http' }>['clientSecret']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<{ method: 'mcp.login'; name: string }>().toExtend<CoordinatorRequest>()
    expectTypeOf<{ method: 'mcp.logout'; name: string }>().toExtend<CoordinatorRequest>()
    expectTypeOf<{ method: 'mcp.cancelLogin'; name: string }>().toExtend<CoordinatorRequest>()
    expectTypeOf<{ action: 'oauth.listen'; loginId: string; port: 'any' | number }>().toExtend<HostRequest>()
    expectTypeOf<{ action: 'oauth.authorize'; loginId: string; url: string; state: string; serverUrl: string }>().toExtend<HostRequest>()
    expectTypeOf<{ action: 'oauth.cancel'; loginId: string }>().toExtend<HostRequest>()
    expectTypeOf<{ action: 'credential.get'; slot: string }>().toExtend<HostRequest>()
    expectTypeOf<{ action: 'credential.set'; slot: string; value: string }>().toExtend<HostRequest>()
    expectTypeOf<{ action: 'credential.delete'; slot: string }>().toExtend<HostRequest>()
    expectTypeOf<{ action: 'credential.deleteWhere'; prefix: string }>().toExtend<HostRequest>()
    expectTypeOf<OAuthHostReply>().not.toBeAny()
  })
})

describe('reconnection schedule', () => {
  it('AC-7.1 (051) nextRetryDelay and shouldAutoRetry', () => {
    expect([0, 1, 2, 3].map(nextRetryDelay)).toEqual([5_000, 30_000, 120_000, 600_000])
    expect(MCP_RETRY_DELAYS_MS).toEqual([5_000, 30_000, 120_000, 600_000])
    for (const attempt of [4, 5, 100, -1, 1.5, Number.NaN]) expect(nextRetryDelay(attempt)).toBeUndefined()
    const http: McpServerConfig = { type: 'http', url: 'https://a.example.com/mcp', enabled: true }
    const stdio: McpServerConfig = { type: 'stdio', command: 'x', enabled: true }
    expect(shouldAutoRetry(http, 'network-or-server')).toBe(true)
    expect(shouldAutoRetry(stdio, 'network-or-server')).toBe(false)
    for (const kind of ['needs-login', 'other', 'rejected-credentials', 'registration-rejected'] as const) expect(shouldAutoRetry(http, kind)).toBe(false)
    expect(shouldAutoRetry({ ...http, enabled: false }, 'network-or-server')).toBe(false)
  })
})

describe('a forged callback (spec 046)', () => {
  const base = `${OAUTH_CALLBACK_PATH}`
  it('AC-2.3 (046) isWrongState is true only for a GET on the callback path with a missing or different state', async () => {
    const { isWrongState } = await import('../src/shared/oauth')
    const wrong = (method: string, url: string) => isWrongState({ method, url, expectedState: 'S1' })
    expect(wrong('GET', `${base}?code=x&state=OTHER`)).toBe(true)
    expect(wrong('GET', `${base}?code=x`)).toBe(true)
    expect(wrong('GET', `${base}?error=access_denied`)).toBe(true)
    expect(wrong('GET', `${base}?code=x&state=S1&state=S2`)).toBe(true)
    // the right state, a stray path, another method or an oversized or broken URL do not end the login
    expect(wrong('GET', `${base}?code=x&state=S1`)).toBe(false)
    expect(wrong('GET', `${base}?error=access_denied&state=S1`)).toBe(false)
    expect(wrong('GET', '/favicon.ico')).toBe(false)
    expect(wrong('GET', '/other?code=x&state=OTHER')).toBe(false)
    expect(wrong('POST', `${base}?code=x&state=OTHER`)).toBe(false)
    expect(wrong('GET', `${base}?code=${'a'.repeat(10_000)}&state=OTHER`)).toBe(false)
    expect(wrong('GET', 'http://[')).toBe(false)
    expectTypeOf<OAuthHostReply>().toMatchTypeOf<{ ok: boolean }>()
  })
})
