import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { McpManager } from '../src/coordinator/mcp'
import { fakeBrowser, startOAuthMcpServer, type OAuthFixture } from './fixtures/oauth-mcp-server'
import { realOAuthHost } from './support/oauth-host'

let dir = ''
let fixture: OAuthFixture | undefined
let manager: McpManager | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alma-oauth-e2e-'))
})
afterEach(async () => {
  await manager?.closeAll()
  await fixture?.stop()
  rmSync(dir, { recursive: true, force: true })
})

describe('login end to end', () => {
  it('AC-3.3 (051) accepting in the browser stores the credentials and the server lists its tools', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const settingsFile = join(dir, 'settings.json')
    writeFileSync(settingsFile, JSON.stringify({ mcpServers: { svc: { type: 'http', url: fixture.url, enabled: true } } }))
    const browser = fakeBrowser()
    const { host, credentialFile } = realOAuthHost(dir, (url) => browser.open(url))
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: { type: 'http', url: fixture.url, enabled: true } })
    expect(manager.statuses()[0].state).toBe('needs-login')

    await manager.login('svc')
    expect(manager.statuses()[0]).toMatchObject({ state: 'connected', tools: [{ name: 'ping', description: 'Answers pong' }], login: { loggedIn: true } })
    expect(browser.opened).toHaveLength(1)
    expect(browser.opened[0]).toContain('/authorize')

    // the credentials are on disk, sealed, and nowhere else
    const sentinels = [...fixture.issued.access, ...fixture.issued.refresh]
    expect(sentinels.length).toBeGreaterThan(0)
    for (const file of [credentialFile, settingsFile]) for (const secret of sentinels) expect(readFileSync(file, 'utf8')).not.toContain(secret)
    // and they survive a restart: a new manager reconnects with no login
    await manager.closeAll()
    const again = realOAuthHost(dir, (url) => browser.open(url))
    manager = new McpManager(() => {}, () => 'en', { host: again.host })
    await manager.sync({ svc: { type: 'http', url: fixture.url, enabled: true } })
    expect(manager.statuses()[0].state).toBe('connected')
    expect(browser.opened).toHaveLength(1)
  }, 30_000)

  it('AC-3.14 (051) a dynamic-registration server logs in with no client id and no field filled', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth', dynamicRegistration: true })
    const entry = { type: 'http' as const, url: fixture.url, enabled: true }
    expect(Object.keys(entry).sort()).toEqual(['enabled', 'type', 'url'])
    const { host } = realOAuthHost(dir, (url) => fakeBrowser().open(url))
    manager = new McpManager(() => {}, () => 'en', { host })
    await manager.sync({ svc: entry })
    await manager.login('svc')
    expect(manager.statuses()[0].state).toBe('connected')
    expect(fixture.stats.registrations).toBe(1)
    expect(fixture.stats.codeExchanges).toBe(1)
  }, 30_000)
})
