import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createCatalog } from '../src/main/catalog'
import { defaultSettings } from '../src/shared/defaults'
import { CatalogSchema } from '../src/shared/mcp-catalog'
import type { McpServerStatus, Settings } from '../src/shared/types'

const data = CatalogSchema.parse(JSON.parse(readFileSync(join(__dirname, '../resources/mcp-catalog.json'), 'utf8')))

function rig(over: { cancel?: boolean; loginFails?: boolean; kinds?: Record<string, 'file' | 'folder' | 'none'>; status?: Record<string, McpServerStatus> } = {}) {
  const settings: Settings = defaultSettings('en')
  settings.agents = settings.agents.map((a, i) => ({ ...a, allowMcp: i === 0 }))
  const calls: string[] = []
  const catalog = createCatalog({
    data,
    settings: () => settings,
    status: (name) => over.status?.[name],
    updateSettings: (patch) => {
      calls.push('update')
      if (over.cancel) throw new Error('cancelled')
      settings.mcpServers = patch.mcpServers
    },
    saveCatalogState: (next) => void (settings.catalog = next),
    login: async (name) => {
      calls.push(`login:${name}`)
      if (over.loginFails) throw new Error('offline')
    },
    logout: async (name) => void calls.push(`logout:${name}`),
    pathKind: (p) => over.kinds?.[p] ?? 'none'
  })
  return { settings, catalog, calls }
}

describe('switching catalog entries', () => {
  it('AC-5.2 a login entry is saved from the catalog and starts the login', async () => {
    const { settings, catalog, calls } = rig()
    const result = await catalog.switchOn('notion')
    expect(result).toMatchObject({ ok: true })
    expect(settings.mcpServers.notion).toEqual({ type: 'http', url: 'https://mcp.notion.com/mcp', enabled: true })
    expect(settings.catalog.active.notion).toEqual({ server: 'notion' })
    expect(calls).toEqual(['update', 'login:notion'])
  })

  it('AC-5.3 a token is sealed and appears nowhere', async () => {
    const { settings, catalog } = rig()
    const token = 'Bearer ghp_PLANTED_SECRET_123'
    const result = await catalog.switchOn('github', {}, { 'github-token': token })
    // main seals the value when it saves; the catalog's own output and errors never carry it
    expect(JSON.stringify(result)).not.toContain('PLANTED')
    expect(JSON.stringify(catalog.list())).not.toContain('PLANTED')
    expect((settings.mcpServers.github as { headers: Record<string, string> }).headers.Authorization).toBe(token)
    const empty = rig()
    await empty.catalog.switchOn('github')
    expect(empty.catalog.list().find((r) => r.entry.id === 'github')?.state).toBe('needs-token')
    expect(JSON.stringify(data)).not.toMatch(/ghp_|sk-/)
  })

  it('AC-5.4 a ready entry shows the native confirmation and cancel saves nothing', async () => {
    const { settings, catalog } = rig({ cancel: true })
    expect(await catalog.switchOn('context7')).toEqual({ ok: false, reason: 'cancelled' })
    expect(settings.mcpServers).toEqual({})
    expect(settings.catalog.active).toEqual({})
  })

  it('AC-5.5 a missing value is asked with a picker and checked to exist', async () => {
    const { settings, catalog } = rig({ kinds: { 'C:\\data.db': 'file', 'C:\\folder-is-file': 'file', 'C:\\docs': 'folder' } })
    expect(await catalog.switchOn('sqlite')).toEqual({ ok: false, reason: 'needs-answers', keys: ['database'] })
    expect(await catalog.switchOn('sqlite', { database: 'C:\\nope.db' })).toEqual({ ok: false, reason: 'bad-answer', keys: ['database'] })
    expect(await catalog.switchOn('spreadsheets', { folder: 'C:\\folder-is-file' })).toEqual({ ok: false, reason: 'bad-answer', keys: ['folder'] })
    expect(settings.mcpServers).toEqual({})
    expect(await catalog.switchOn('sqlite', { database: 'C:\\data.db' })).toMatchObject({ ok: true })
    expect(settings.mcpServers.sqlite).toMatchObject({ type: 'stdio', command: 'npx', args: ['-y', 'mcp-server-sqlite-npx@0.8.0', 'C:\\data.db'] })
    await catalog.switchOn('spreadsheets', { folder: 'C:\\docs' })
    expect(settings.mcpServers.spreadsheets).toMatchObject({ cwd: 'C:\\docs' })
  })

  it('AC-5.8 switching on never changes allowMcp and says who can use it', async () => {
    const { settings, catalog } = rig()
    const before = settings.agents.map((a) => a.allowMcp)
    const result = await catalog.switchOn('notion')
    expect(settings.agents.map((a) => a.allowMcp)).toEqual(before)
    expect(result).toMatchObject({ ok: true, agentsWithMcp: [settings.agents[0].name] })
  })

  it('AC-5.9 / AC-5.13 a server of yours and a conflicting entry are never touched', async () => {
    const mine = rig()
    mine.settings.mcpServers = { notion: { type: 'http', url: 'https://mine.example', enabled: true } }
    expect(await mine.catalog.switchOn('notion')).toEqual({ ok: false, reason: 'configured-by-you' })
    expect(mine.settings.mcpServers.notion).toMatchObject({ url: 'https://mine.example' })
    expect(await mine.catalog.remove('notion')).toEqual({ ok: false })
    const linear = rig()
    await linear.catalog.switchOn('linear')
    expect(await linear.catalog.switchOn('linear-readonly')).toEqual({ ok: false, reason: 'conflict', with: 'linear' })
    expect(await linear.catalog.switchOn('slack')).toEqual({ ok: false, reason: 'blocked' })
    expect(await linear.catalog.switchOn('nope')).toEqual({ ok: false, reason: 'unknown' })
  })

  it('AC-5.10 off keeps the configuration, remove deletes it and its secrets and tokens', async () => {
    const { settings, catalog, calls } = rig()
    await catalog.switchOn('github', {}, { 'github-token': 'Bearer abc' })
    expect(catalog.switchOff('github')).toEqual({ ok: true })
    expect(settings.mcpServers.github).toMatchObject({ enabled: false, headers: { Authorization: 'Bearer abc' } })
    await catalog.switchOn('github')
    expect(settings.mcpServers.github).toMatchObject({ enabled: true, headers: { Authorization: 'Bearer abc' } })
    expect(await catalog.remove('github')).toEqual({ ok: true })
    expect(settings.mcpServers.github).toBeUndefined()
    expect(settings.catalog.active.github).toBeUndefined()
    expect(calls).toContain('logout:github')
  })

  it('AC-5.12 offline the view opens and a remote entry ends in failing with the reason', async () => {
    const { catalog } = rig({ loginFails: true, status: { notion: { name: 'notion', state: 'error', error: 'network unreachable', tools: [] } } })
    const rows = catalog.list()
    expect(rows).toHaveLength(13)
    const result = await catalog.switchOn('notion')
    expect(result).toMatchObject({ ok: true, loginFailed: true, state: 'failing' })
    expect(catalog.list().find((r) => r.entry.id === 'notion')).toMatchObject({ state: 'failing', reason: 'network unreachable' })
  })
})
