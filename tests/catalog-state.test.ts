import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CatalogSchema, conflictsWith, driveGuideMode, entryState, entryToServerConfig } from '../src/shared/mcp-catalog'
import { defaultSettings } from '../src/shared/defaults'
import type { McpServerConfig, McpServerStatus } from '../src/shared/types'

const { entries } = CatalogSchema.parse(JSON.parse(readFileSync(join(__dirname, '../resources/mcp-catalog.json'), 'utf8')))
const entry = (id: string) => entries.find((e) => e.id === id)!
const on = (id: string, over: Record<string, unknown> = {}) => {
  const s = defaultSettings('en')
  s.mcpServers = { [id]: { ...entryToServerConfig(entry(id), { database: 'a.db', folder: 'C:\\x' }), ...over } as McpServerConfig }
  s.catalog = { active: { [id]: { server: id } } }
  return s
}
const status = (state: McpServerStatus['state'], error?: string): McpServerStatus => ({ name: 'x', state, tools: [], ...(error ? { error } : {}) })

describe('catalog states', () => {
  it('AC-5.1 each entry shows one of the states', () => {
    const fresh = defaultSettings('en')
    expect(entryState(entry('context7'), { settings: fresh })).toBe('off')
    expect(entryState(entry('notion'), { settings: on('notion', { enabled: false }) })).toBe('off')
    expect(entryState(entry('notion'), { settings: on('notion'), status: status('needs-login') })).toBe('needs-login')
    expect(entryState(entry('notion'), { settings: on('notion'), status: status('connected') })).toBe('connected')
    expect(entryState(entry('notion'), { settings: on('notion'), status: status('error', 'boom') })).toBe('failing')
    expect(entryState(entry('github'), { settings: on('github') })).toBe('needs-token')
    expect(entryState(entry('github'), { settings: on('github', { headers: { Authorization: '•••' } }), status: status('connected') })).toBe('connected')
    expect(entryState(entry('slack'), { settings: fresh })).toBe('blocked-on-051')
  })

  it('AC-5.9 a server you configured with the same name is never touched', () => {
    const s = defaultSettings('en')
    s.mcpServers = { notion: { type: 'http', url: 'https://mine.example/mcp', enabled: true } }
    expect(entryState(entry('notion'), { settings: s })).toBe('configured-by-you')
    s.catalog = { active: { notion: { server: 'notion' } } }
    expect(entryState(entry('notion'), { settings: s, status: status('connected') })).toBe('connected')
  })

  it('AC-5.13 Linear read-write and read-only exclude each other', () => {
    const s = on('linear')
    expect(conflictsWith(entry('linear-readonly'), s)).toEqual({ id: 'linear' })
    s.mcpServers.linear = { ...s.mcpServers.linear, enabled: false }
    expect(conflictsWith(entry('linear-readonly'), s)).toBeNull()
    expect(conflictsWith(entry('notion'), on('linear'))).toBeNull()
  })

  it('AC-5.15 the Drive guide reuses the Calendar project when there is one', () => {
    const s = defaultSettings('en')
    expect(driveGuideMode(s)).toBe('new-project')
    s.mcpServers = { calendar: { type: 'http', url: 'https://calendarmcp.googleapis.com/mcp/v1', clientId: 'abc', enabled: true } }
    expect(driveGuideMode(s)).toBe('reuse-calendar')
    expect(entry('google-drive').guide?.reuses?.spec).toBe('050')
  })

  it('AC-5.7 an own-app entry shows its guide and cannot be switched on yet', () => {
    for (const id of ['slack', 'google-drive', 'dropbox']) {
      expect(entry(id).tier).toBe('own-app')
      expect(entry(id).guide?.steps.length).toBeGreaterThan(0)
      expect(entry(id).guide?.redirectAddress).toMatch(/^http:\/\/127\.0\.0\.1:\d+\//)
      expect(entryState(entry(id), { settings: defaultSettings('en') })).toBe('blocked-on-051')
    }
  })
})
