import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ userData: '', sealed: true, failDecrypt: false }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  safeStorage: {
    isEncryptionAvailable: () => electron.sealed,
    getSelectedStorageBackend: () => 'dpapi',
    encryptString: (text: string) => Buffer.from(`SEALED(${text.split('').reverse().join('')})`),
    decryptString: (data: Buffer) => {
      if (electron.failDecrypt) throw new Error('cannot decrypt')
      return data.toString().slice(7, -1).split('').reverse().join('')
    }
  }
}))

import { SettingsStore } from '../src/main/settings'
import { newCommands } from '../src/main/guard'
import { importMcpJson } from '../src/shared/mcp-import'
import { MCP_MASK, maskMcp, unmaskMcp } from '../src/shared/mcp-secrets'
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
  electron.failDecrypt = false
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('MCP connector secrets (F6)', () => {
  it('AC-1.1 (051) F6 header and env values never reach the disk in plain text, and load decrypts them', () => {
    new SettingsStore(['es']).update({ mcpServers: servers() })
    const disk = readFileSync(file(), 'utf8')
    expect(disk).not.toContain(TOKEN)
    expect(disk).not.toContain(ENV)
    expect(disk).toContain('Authorization')
    const reread = new SettingsStore(['es']).get().mcpServers
    expect(reread.remote).toMatchObject({ headers: { Authorization: TOKEN } })
    expect(reread.local).toMatchObject({ env: { API_TOKEN: ENV } })
  })

  it('AC-1.2 (051) F6 plain text from an older save stays readable and is sealed on the next start', () => {
    writeFileSync(file(), JSON.stringify({ mcpServers: servers() }))
    const store = new SettingsStore(['es'])
    expect(store.get().mcpServers.remote).toMatchObject({ headers: { Authorization: TOKEN } })
    expect(readFileSync(file(), 'utf8')).not.toContain(TOKEN)
    expect(readFileSync(file(), 'utf8')).not.toContain(ENV)
  })

  it('AC-1.3 (051) F6 (also 041 AC-1.1) the window gets masked values, and sending the mask back keeps the stored secret', () => {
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

  it('AC-1.4 (051) F6 a value that cannot be decrypted keeps its old ciphertext on the next save instead of being overwritten with an empty string', () => {
    new SettingsStore(['es']).update({ mcpServers: servers() })
    const before = JSON.parse(readFileSync(file(), 'utf8')).mcpServers
    electron.failDecrypt = true
    const store = new SettingsStore(['es'])
    expect(store.get().mcpServers.remote).toMatchObject({ headers: { Authorization: '' } })
    store.update({ theme: 'light' } as never)
    expect(JSON.parse(readFileSync(file(), 'utf8')).mcpServers).toEqual(before)
    electron.failDecrypt = false
    expect(new SettingsStore(['es']).get().mcpServers.remote).toMatchObject({ headers: { Authorization: TOKEN } })
  })

  it('AC-1.4 (051) F6 a still-masked value with nothing stored is rejected, and a number in env or headers does not break save or load', () => {
    const store = new SettingsStore(['es'])
    const orphan = { renamed: { type: 'http', url: 'https://example.test/mcp', headers: { Authorization: MCP_MASK }, enabled: true } } as Record<string, McpServerConfig>
    expect(() => store.update({ mcpServers: orphan })).toThrow()
    expect(store.get().mcpServers).toEqual({})
    const numeric = { local: { type: 'stdio', command: 'npx', args: [], env: { PORT: 3000 }, enabled: false } } as unknown as Record<string, McpServerConfig>
    expect(() => store.update({ mcpServers: numeric })).not.toThrow()
    expect(() => new SettingsStore(['es'])).not.toThrow()
  })
})

describe('MCP env changes and the native confirmation (spec 051 AC-1.5)', () => {
  it('AC-1.5 (051) a retyped env value still triggers the native confirmation and an untouched mask does not', () => {
    const stored: Record<string, McpServerConfig> = { local: { type: 'stdio', command: 'npx', args: ['x'], env: { API_TOKEN: ENV }, enabled: true } }
    const window = maskMcp(stored)
    // the same composition as `updateSettings` in main/index.ts
    const asked = (patch: Record<string, McpServerConfig>): string[] => newCommands(stored, unmaskMcp(patch, stored))
    expect(asked(window)).toEqual([])
    expect(asked({ local: { ...window.local, env: { API_TOKEN: 'a different value' } } as McpServerConfig })).toEqual(['local: npx x'])
    expect(asked({ local: { ...window.local, env: { API_TOKEN: MCP_MASK, EXTRA: 'new' } } as McpServerConfig })).toEqual(['local: npx x'])
    // comparing the masks instead of the real values would hide the change: that is the bug this guards
    expect(newCommands(stored, window)).toEqual(['local: npx x'])
  })

  it('AC-1.5 (051) main/index.ts unmasks the patch before it compares commands', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'main', 'index.ts'), 'utf8')
    expect(source).toMatch(/newCommands\(settings\.get\(\)\.mcpServers,\s*unmaskMcp\(patch\.mcpServers,\s*settings\.get\(\)\.mcpServers\)\)/)
  })
})

describe('MCP secrets with no secure storage (spec 051 AC-1.6, AC-1.7)', () => {
  it('AC-1.6 (051) with no secure storage MCP values are not written and live for the session', () => {
    electron.sealed = false
    const store = new SettingsStore(['es'])
    store.update({ mcpServers: servers() })
    const disk = readFileSync(file(), 'utf8')
    expect(disk).not.toContain(TOKEN)
    expect(disk).not.toContain(ENV)
    expect(store.get().mcpServers.remote).toMatchObject({ headers: { Authorization: TOKEN } })
    expect(store.get().mcpServers.local).toMatchObject({ env: { API_TOKEN: ENV } })
    expect(new SettingsStore(['es']).get().mcpServers.remote).toMatchObject({ headers: { Authorization: '' } })
  })

  it('AC-1.7 (051) an imported mcp.json with header and env values is saved sealed', () => {
    const imported = importMcpJson(
      JSON.stringify({
        mcpServers: {
          remote: { url: 'https://example.test/mcp', headers: { Authorization: TOKEN } },
          local: { command: 'npx', args: ['x'], env: { API_TOKEN: ENV } }
        }
      })
    )
    new SettingsStore(['es']).update({ mcpServers: imported })
    const disk = readFileSync(file(), 'utf8')
    expect(disk).not.toContain(TOKEN)
    expect(disk).not.toContain(ENV)
    expect(new SettingsStore(['es']).get().mcpServers.remote).toMatchObject({ headers: { Authorization: TOKEN } })
  })
})

describe('MCP own-app secret (spec 051 AC-6.1)', () => {
  const SECRET = 'own-app-secret-not-real'
  const own = (): Record<string, McpServerConfig> => ({ remote: { type: 'http', url: 'https://example.test/mcp', enabled: true, clientId: 'own-id', clientSecret: SECRET } })

  it('AC-6.1 (051) clientSecret is sealed, masked and kept when the mask comes back', () => {
    const store = new SettingsStore(['es'])
    store.update({ mcpServers: own() })
    expect(readFileSync(file(), 'utf8')).not.toContain(SECRET)
    expect(new SettingsStore(['es']).get().mcpServers.remote).toMatchObject({ clientId: 'own-id', clientSecret: SECRET })
    const pub = store.getPublic().mcpServers
    expect(JSON.stringify(pub)).not.toContain(SECRET)
    expect(pub.remote).toMatchObject({ clientId: 'own-id', clientSecret: MCP_MASK })
    store.update({ mcpServers: { remote: { ...pub.remote, enabled: false } as McpServerConfig } })
    expect(store.get().mcpServers.remote).toMatchObject({ enabled: false, clientSecret: SECRET })
    store.update({ mcpServers: { remote: { ...pub.remote, clientSecret: 'another' } as McpServerConfig } })
    expect(store.get().mcpServers.remote).toMatchObject({ clientSecret: 'another' })
    // a renamed entry with the mask and nothing stored is rejected, as for a header
    expect(() => store.update({ mcpServers: { renamed: pub.remote } })).toThrow()
  })
})
