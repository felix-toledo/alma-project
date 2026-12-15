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

import { SECRET_PROVIDERS, SettingsStore } from '../src/main/settings'

const file = (): string => join(electron.userData, 'settings.json')
const SLOTS = ['tavily', 'brave'] as const
const KEY = 'test-key-not-real'

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-search-settings-'))
  electron.sealed = true
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('search keys in main (044)', () => {
  it('AC-3.1 (044) the two keys are sealed on disk, getPublic shows only hasKey, and no log or audit line carries a key', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const store = new SettingsStore(['es'])
    for (const slot of SLOTS) store.setApiKey(slot, `${KEY}-${slot}`)
    const disk = readFileSync(file(), 'utf8')
    for (const slot of SLOTS) expect(disk).not.toContain(`${KEY}-${slot}`)
    expect(disk).toContain('enc:')
    const reread = new SettingsStore(['es'])
    for (const slot of SLOTS) expect(reread.get().providers[slot].apiKey).toBe(`${KEY}-${slot}`)
    const pub = reread.getPublic()
    for (const slot of SLOTS) expect(pub.providers[slot]).toEqual({ hasKey: true, fromEnv: false })
    expect(JSON.stringify(pub)).not.toContain(KEY)
    expect(JSON.stringify([log.mock.calls, warn.mock.calls])).not.toContain(KEY)
    log.mockRestore()
    warn.mockRestore()
  })

  it('AC-3.1 (044) with no secure store the keys stay in memory and never reach the file', () => {
    electron.sealed = false
    const store = new SettingsStore(['es'])
    store.setApiKey('tavily', KEY)
    expect(store.get().providers.tavily.apiKey).toBe(KEY)
    expect(readFileSync(file(), 'utf8')).not.toContain(KEY)
  })

  it('AC-3.3 (044) a key with surrounding whitespace is trimmed; the setApiKey allow-list holds the two slots and rejects an unknown one, Exa included (dropped)', () => {
    const store = new SettingsStore(['es'])
    store.setApiKey('brave', `  \t${KEY}\n `)
    expect(store.get().providers.brave.apiKey).toBe(KEY)
    store.setApiKey('brave', '   ')
    expect(store.get().providers.brave.apiKey).toBe('')
    expect(SECRET_PROVIDERS).not.toContain('exa')
    for (const slot of SLOTS) expect(SECRET_PROVIDERS).toContain(slot)
    expect(SECRET_PROVIDERS).not.toContain('google')
    expect(readFileSync(new URL('../src/main/index.ts', import.meta.url), 'utf8')).toContain('SECRET_PROVIDERS.includes(provider)')
  })

  it('Exa was dropped (owner): a stored sealed Exa key is deleted from the file on load, the other keys stay', () => {
    const first = new SettingsStore(['es'])
    first.setApiKey('tavily', KEY)
    const onDisk = JSON.parse(readFileSync(file(), 'utf8'))
    onDisk.providers.exa = { apiKey: onDisk.providers.tavily.apiKey }
    writeFileSync(file(), JSON.stringify(onDisk))
    const store = new SettingsStore(['es'])
    expect('exa' in store.get().providers).toBe(false)
    expect(JSON.parse(readFileSync(file(), 'utf8')).providers.exa).toBeUndefined()
    expect(store.get().providers.tavily.apiKey).toBe(KEY)
  })

  it('AC-4.3 (044) a file from before this spec loads with native off and cap 2, and the empty slots', () => {
    writeFileSync(file(), JSON.stringify({ language: 'es', defaultAgentId: 'alma' }))
    const store = new SettingsStore(['es'])
    expect(store.get().search).toEqual({ native: { enabled: false, capUsd: 2 } })
    for (const slot of SLOTS) expect(store.get().providers[slot].apiKey).toBe('')
    writeFileSync(file(), JSON.stringify({ search: 'garbage' }))
    expect(new SettingsStore(['es']).get().search).toEqual({ native: { enabled: false, capUsd: 2 } })
    writeFileSync(file(), JSON.stringify({ search: { native: { enabled: true, capUsd: 1.5 } } }))
    expect(new SettingsStore(['es']).get().search).toEqual({ native: { enabled: true, capUsd: 1.5 } })
  })

  it('AC-4.3 (044) update({ search }) goes through acceptSearchPatch: a bad cap keeps the previous one, an enabled-only patch keeps the cap', () => {
    const store = new SettingsStore(['es'])
    expect(store.update({ search: { native: { enabled: true, capUsd: 3 } } }).search).toEqual({ native: { enabled: true, capUsd: 3 } })
    for (const bad of [0, -1, Number.NaN, '5']) expect(store.update({ search: { native: { enabled: true, capUsd: bad as number } } }).search.native.capUsd).toBe(3)
    expect(store.update({ search: { native: { enabled: false } } } as never).search).toEqual({ native: { enabled: false, capUsd: 3 } })
    expect(JSON.parse(readFileSync(file(), 'utf8')).search).toEqual({ native: { enabled: false, capUsd: 3 } })
  })
})
