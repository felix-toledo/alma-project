import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { RunContext } from '../src/coordinator/agent'
import { McpManager } from '../src/coordinator/mcp'
import { mcpToolPort, type McpToolPort } from '../src/coordinator/mcp-oauth'
import type { AuditEvent } from '../src/shared/audit'
import type { McpServerStatus } from '../src/shared/types'
import { startOAuthMcpServer, type OAuthFixture } from './fixtures/oauth-mcp-server'
import { realOAuthHost } from './support/oauth-host'

describe('what agents can reach', () => {
  it('AC-3.12 (051) agents get McpToolPort and it has no login, logout or credential method', () => {
    expectTypeOf<RunContext['mcp']>().toEqualTypeOf<McpToolPort>()
    expectTypeOf<keyof McpToolPort>().toEqualTypeOf<'toolSpecs' | 'has' | 'call'>()
    const port = mcpToolPort(new McpManager(() => {}))
    expect(Object.keys(port).sort()).toEqual(['call', 'has', 'toolSpecs'])
    expect(port.toolSpecs()).toEqual([])
    expect(port.has('mcp__x__y')).toBe(false)
    for (const forbidden of ['login', 'logout', 'cancelLogin', 'sync', 'closeAll', 'statuses']) expect(forbidden in port).toBe(false)
  })
})


describe('secrets never leave the store', () => {
  let dir = ''
  let fixture: OAuthFixture | undefined
  let manager: McpManager | undefined
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'alma-oauth-sec-'))
  })
  afterEach(async () => {
    await manager?.closeAll()
    await fixture?.stop()
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true, force: true })
  })

  it('AC-8.2 (051) sentinel token, code, client secret and a header value appear in no audit line, log, status, error text, window message or thread file', async () => {
    const CLIENT_SECRET = 'client-secret-sentinel-0451'
    const HEADER = 'Bearer header-sentinel-7781'
    const lines: string[] = []
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')))
    const codes: string[] = []
    const statuses: McpServerStatus[][] = []
    const audits: AuditEvent[] = []

    // a header server whose error text repeats the header value it was sent
    const echo = createServer((req, res) => {
      res.writeHead(500, { 'content-type': 'text/plain' }).end(`bad key ${req.headers.authorization}`)
    })
    await new Promise<void>((resolve) => echo.listen(0, '127.0.0.1', resolve))
    fixture = await startOAuthMcpServer({ auth: 'oauth', clientSecret: CLIENT_SECRET })
    const { host, credentialFile } = realOAuthHost(dir, async (url) => {
      const consent = await fetch(url, { redirect: 'manual' })
      const back = consent.headers.get('location') ?? ''
      codes.push(new URL(back).searchParams.get('code') ?? '')
      await fetch(back).then((r) => r.arrayBuffer())
    })
    manager = new McpManager((servers) => statuses.push(servers), () => 'en', { host, audit: (event) => audits.push(event) })
    const errors: string[] = []
    try {
      const config = { type: 'http' as const, url: fixture.url, enabled: true, clientId: 'own-app-id', clientSecret: CLIENT_SECRET }
      const withHeader = { type: 'http' as const, url: `http://127.0.0.1:${(echo.address() as AddressInfo).port}/mcp`, enabled: true, headers: { Authorization: HEADER } }
      await manager.sync({ svc: config, keyed: withHeader })
      await manager.login('svc')
      fixture.expireAccessTokens()
      await manager.call('mcp__svc__ping', {}, new AbortController().signal).catch((e: Error) => errors.push(e.message))
      fixture.options.refresh = 'invalid_grant'
      fixture.expireAccessTokens()
      await manager.call('mcp__svc__ping', {}, new AbortController().signal).catch((e: Error) => errors.push(e.message))
      fixture.options.refresh = 'ok'
      await manager.login('svc')
      await manager.logout('svc')
    } finally {
      await new Promise<void>((resolve) => echo.close(() => resolve()))
    }
    expect(manager.statuses().find((s) => s.name === 'keyed')?.state).toBe('error')
    expect(codes.length).toBeGreaterThan(0)

    const secrets = [CLIENT_SECRET, HEADER, 'header-sentinel-7781', ...fixture.issued.access, ...fixture.issued.refresh, ...codes]
    const places = { statuses: JSON.stringify(statuses), audits: JSON.stringify(audits), errors: errors.join(' | '), console: lines.join(' | '), store: readFileSync(credentialFile, 'utf8') }
    // files anywhere in the temp folder (the credential file, a settings file, a thread) hold none in clear
    const all = (folder: string): string[] => readdirSync(folder).flatMap((name) => (statSync(join(folder, name)).isDirectory() ? all(join(folder, name)) : [join(folder, name)]))
    const files = Object.fromEntries(all(dir).map((file) => [file, readFileSync(file, 'utf8')]))
    for (const secret of secrets) {
      for (const [place, text] of Object.entries({ ...places, ...files })) expect(text, `${place} holds a secret`).not.toContain(secret)
    }
  }, 60_000)
})

describe('nothing but the desktop starts a login', () => {
  const walk = (folder: string): string[] =>
    readdirSync(folder).flatMap((name) => {
      const full = join(folder, name)
      return statSync(full).isDirectory() ? walk(full) : /\.(ts|tsx)$/.test(name) ? [full] : []
    })

  it('AC-3.17 (051) nothing outside the desktop request path can start a login', () => {
    const root = join(__dirname, '..', 'src')
    const files = ['coordinator/channels', 'remote-client', 'coordinator/tools'].flatMap((part) => walk(join(root, part)))
    expect(files.length).toBeGreaterThan(10)
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      expect(source, file).not.toMatch(/mcp\.(login|logout|cancelLogin)|McpManager|cancelLogin/)
    }
    // the only callers of McpManager.login in the coordinator are the desktop's request handler
    const callers = walk(join(root, 'coordinator')).filter((file) => /mcp\.login\(/.test(readFileSync(file, 'utf8')))
    for (const caller of callers) expect(caller.replace(root, '').split(sep).join('/')).toBe('/coordinator/index.ts')
  })
})

describe('reuse by another service', () => {
  it('AC-9.6 (051) the loopback, validator, URL guard and store work with a non-MCP slot and import nothing MCP-specific', async () => {
    const { createCredentialStore } = await import('../src/main/oauth/credentials')
    const { createLoopback } = await import('../src/main/oauth/loopback')
    const { credentialSlot, isAllowedOAuthUrl, slotOrigin, validateCallback } = await import('../src/shared/oauth')
    const dir = mkdtempSync(join(tmpdir(), 'alma-oauth-google-'))
    try {
      const slot = credentialSlot('google', 'person@example.com', 'https://accounts.google.com/o/oauth2/v2/auth?x=1')
      expect(slotOrigin(slot)).toBe('https://accounts.google.com')
      expect(slot).not.toBe(credentialSlot('mcp', 'person@example.com', 'https://accounts.google.com'))
      const store = createCredentialStore({ file: join(dir, 'c.json'), seal: (t) => `enc:${t}`, open: (c) => c.slice(4) })
      store.set(slot, '{"refresh_token":"r"}')
      expect(createCredentialStore({ file: join(dir, 'c.json'), seal: (t) => `enc:${t}`, open: (c) => c.slice(4) }).get(slot)).toBe('{"refresh_token":"r"}')

      const auth = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=x'
      expect(isAllowedOAuthUrl(auth, 'https://accounts.google.com')).toBe(true)
      expect(isAllowedOAuthUrl('http://accounts.google.com/', 'https://accounts.google.com')).toBe(false)

      let redirect = ''
      const loopback = createLoopback({
        openExternal: async () => void (await fetch(`${redirect}?code=g-code&state=gs`)),
        timeoutMs: 5_000,
        setTimer: setTimeout,
        clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
        pageText: () => 'ok'
      })
      const listened = await loopback.listen('g1', 'any')
      if (!listened.ok) throw new Error('no listener')
      redirect = listened.redirectUrl
      expect(validateCallback({ method: 'GET', url: '/oauth/callback?code=c&state=gs', expectedState: 'gs' })).toEqual({ kind: 'code', code: 'c' })
      expect(await loopback.authorize({ loginId: 'g1', url: auth, state: 'gs', serverUrl: 'https://accounts.google.com' })).toEqual({ ok: true, code: 'g-code' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    const root = join(__dirname, '..', 'src')
    const generic = [...readdirSync(join(root, 'main', 'oauth')).map((name) => join(root, 'main', 'oauth', name)), join(root, 'shared', 'oauth.ts')]
    for (const file of generic) expect(readFileSync(file, 'utf8'), file).not.toMatch(/@modelcontextprotocol|from '\.\.?\/(\.\.\/)?(coordinator|types)/)
    for (const file of generic.slice(0, -1)) expect(readFileSync(file, 'utf8'), file).not.toMatch(/mcp/i)
  })
})
