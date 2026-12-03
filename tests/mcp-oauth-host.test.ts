import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { hostOAuthPort } from '../src/coordinator/mcp-oauth'
import { createCredentialStore } from '../src/main/oauth/credentials'
import { createOAuthHostHandler, isOAuthRequest } from '../src/main/oauth/host'
import { createLoopback } from '../src/main/oauth/loopback'
import type { HostRequest } from '../src/shared/types'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alma-oauth-host-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const timers = { timeoutMs: 5_000, setTimer: setTimeout, clearTimer: (h: unknown) => clearTimeout(h as NodeJS.Timeout), pageText: () => 'ok' }

describe('host requests between the coordinator and main', () => {
  it('AC-3.9 (051) credentials and a login travel through host requests and come back typed', async () => {
    const file = join(dir, 'c.json')
    const store = createCredentialStore({ file, seal: (t) => `enc:${Buffer.from(t).toString('base64')}`, open: (c) => Buffer.from(c.slice(4), 'base64').toString() })
    let redirect = ''
    const loopback = createLoopback({ ...timers, openExternal: async () => void (await fetch(`${redirect}?code=the-code&state=S`)) })
    const handle = createOAuthHostHandler({ loopback, store })
    const seen: string[] = []
    const port = hostOAuthPort(async (request: HostRequest) => {
      seen.push(request.action)
      expect(isOAuthRequest(request)).toBe(true)
      return handle(request as Parameters<typeof handle>[0])
    })

    await port.credentials.set('mcp:a@https://a.example', 'SECRET-VALUE')
    expect(await port.credentials.get('mcp:a@https://a.example')).toBe('SECRET-VALUE')
    expect(await port.credentials.get('mcp:missing@https://a.example')).toBeNull()
    expect(readFileSync(file, 'utf8')).not.toContain('SECRET-VALUE')
    await port.credentials.deleteWhere('mcp:a@')
    expect(await port.credentials.get('mcp:a@https://a.example')).toBeNull()

    const listened = await port.listen('l1', 'any')
    expect(listened.ok).toBe(true)
    if (!listened.ok) return
    redirect = listened.redirectUrl
    expect(await port.authorize({ loginId: 'l1', url: 'https://auth.example.com/a', state: 'S', serverUrl: 'https://mcp.example.com/mcp' })).toEqual({ ok: true, code: 'the-code' })
    expect((await port.listen('l2', 'any')).ok).toBe(true)
    expect(await port.authorize({ loginId: 'l2', url: 'http://auth.example.com/a', state: 'S', serverUrl: 'https://mcp.example.com/mcp' })).toEqual({ ok: false, reason: 'bad-url' })
    port.cancel('l2')
    expect(seen).toContain('oauth.cancel')
  })

  it('AC-6.7 (051) a listen that fails comes back as port-busy', async () => {
    const loopback = createLoopback({ ...timers, openExternal: async () => {} })
    const store = createCredentialStore({ file: join(dir, 'c.json'), seal: () => undefined, open: () => undefined })
    const handle = createOAuthHostHandler({ loopback, store })
    const port = hostOAuthPort(async (request) => handle(request as Parameters<typeof handle>[0]))
    const first = await port.listen('x', 'any')
    if (!first.ok) throw new Error('no listener')
    expect(await port.listen('y', Number(new URL(first.redirectUrl).port))).toEqual({ ok: false, reason: 'port-busy' })
    port.cancel('x')
  })
})
