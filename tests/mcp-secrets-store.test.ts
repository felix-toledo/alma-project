import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ userData: '', sealed: true }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  safeStorage: {
    isEncryptionAvailable: () => electron.sealed,
    getSelectedStorageBackend: () => 'dpapi',
    encryptString: (text: string) => Buffer.from(`SEALED(${text.split('').reverse().join('')})`),
    decryptString: (data: Buffer) => data.toString().slice(7, -1).split('').reverse().join('')
  }
}))

import { SettingsStore } from '../src/main/settings'
import { MCP_MASK } from '../src/shared/mcp-secrets'
import type { McpServerConfig } from '../src/shared/types'

const file = (): string => join(electron.userData, 'settings.json')
const TOKEN = 'Bearer test-token-not-real'
const ENV = 'test-env-secret-not-real'

const servers = (): Record<string, McpServerConfig> => ({
  remote: { type: 'http', url: 'https://example.test/mcp', headers: { Authorization: TOKEN }, enabled: true },
  local: { type: 'stdio', command: 'npx', args: ['x'], env: { API_TOKEN: ENV }, enabled: false }
})

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-mcp-secrets-'))
  electron.sealed = true
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('MCP connector secrets (F6)', () => {
  it('F6 header and env values never reach the disk in plain text, and load decrypts them', () => {
    new SettingsStore(['es']).update({ mcpServers: servers() })
    const disk = readFileSync(file(), 'utf8')
    expect(disk).not.toContain(TOKEN)
    expect(disk).not.toContain(ENV)
    expect(disk).toContain('Authorization')
    const reread = new SettingsStore(['es']).get().mcpServers
    expect(reread.remote).toMatchObject({ headers: { Authorization: TOKEN } })
    expect(reread.local).toMatchObject({ env: { API_TOKEN: ENV } })
  })

  it('F6 plain text from an older save stays readable and is sealed on the next start', () => {
    writeFileSync(file(), JSON.stringify({ mcpServers: servers() }))
    const store = new SettingsStore(['es'])
    expect(store.get().mcpServers.remote).toMatchObject({ headers: { Authorization: TOKEN } })
    expect(readFileSync(file(), 'utf8')).not.toContain(TOKEN)
    expect(readFileSync(file(), 'utf8')).not.toContain(ENV)
  })

  it('F6 the window gets masked values, and sending the mask back keeps the stored secret', () => {
    const store = new SettingsStore(['es'])
    store.update({ mcpServers: servers() })
    const pub = store.getPublic().mcpServers
    expect(JSON.stringify(pub)).not.toContain(TOKEN)
    expect(JSON.stringify(pub)).not.toContain(ENV)
    expect(pub.remote).toMatchObject({ headers: { Authorization: MCP_MASK } })
    store.update({ mcpServers: { ...pub, local: { ...pub.local, enabled: true } } })
    expect(store.get().mcpServers.remote).toMatchObject({ headers: { Authorization: TOKEN } })
    expect(store.get().mcpServers.local).toMatchObject({ enabled: true, env: { API_TOKEN: ENV } })
    store.update({ mcpServers: { remote: { ...pub.remote, headers: { Authorization: 'Bearer other' } } as McpServerConfig } })
    expect(store.get().mcpServers.remote).toMatchObject({ headers: { Authorization: 'Bearer other' } })
  })
})
