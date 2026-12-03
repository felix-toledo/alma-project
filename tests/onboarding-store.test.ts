import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(`SEALED(${text.split('').reverse().join('')})`),
    decryptString: (buffer: Buffer) => buffer.toString().slice(7, -1).split('').reverse().join('')
  }
}))

import { SettingsStore } from '../src/main/settings'

const file = (): string => join(electron.userData, 'settings.json')
const KEY = 'sk-planted-key-0123456789abcdef'
const PASSWORD = 'planted-app-password-9876'

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-onboarding-'))
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('onboarding in the settings store (spec 042)', () => {
  it('AC-1.1 a new install loads pending', () => {
    expect(new SettingsStore(['es']).get().onboarding).toMatchObject({ status: 'pending', screen: 'welcome' })
  })

  it('AC-1.2 an existing settings file loads done', () => {
    writeFileSync(file(), JSON.stringify({ language: 'es', defaultAgentId: 'general' }))
    expect(new SettingsStore(['es']).get().onboarding.status).toBe('done')
    writeFileSync(file(), '{}')
    expect(new SettingsStore(['es']).get().onboarding.status).toBe('done')
    writeFileSync(file(), '')
    expect(new SettingsStore(['es']).get().onboarding.status).toBe('done')
  })

  it('AC-1.3 progress written during the first run survives a restart', () => {
    const store = new SettingsStore(['es'])
    store.update({ onboarding: { ...store.get().onboarding, screen: 'language' } })
    expect(new SettingsStore(['es']).get().onboarding).toMatchObject({ status: 'pending', screen: 'language' })
  })

  it('AC-5.4 a patch cannot add keys', () => {
    const store = new SettingsStore(['es'])
    store.update({ onboarding: { screen: 'vault', status: 'bogus', apiKey: KEY, profile: { name: 7, secret: PASSWORD } } as never })
    const saved = JSON.parse(readFileSync(file(), 'utf8')).onboarding as Record<string, unknown>
    expect(Object.keys(saved).sort()).toEqual(['profile', 'screen', 'skipped', 'status', 'written'])
    expect(saved).toMatchObject({ screen: 'vault', status: 'pending', profile: { name: '' } })
    expect(readFileSync(file(), 'utf8')).not.toContain(KEY)
    expect(readFileSync(file(), 'utf8')).not.toContain(PASSWORD)
  })

  it('AC-5.2 a planted key and password appear nowhere', () => {
    const logs: string[] = []
    const spies = (['log', 'error', 'warn', 'info'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...args) => void logs.push(args.join(' '))))
    const store = new SettingsStore(['es'])
    store.setApiKey('meta', KEY)
    store.update({ onboarding: { ...store.get().onboarding, screen: 'provider-key', profile: { name: 'Ana', purposes: [], purposeText: '' } } })
    const disk = readFileSync(file(), 'utf8')
    expect(disk).not.toContain(KEY)
    expect(JSON.stringify(store.get().onboarding)).not.toContain(KEY)
    expect(JSON.stringify(store.getPublic())).not.toContain(KEY)
    expect(logs.join('\n')).not.toContain(KEY)
    expect(logs.join('\n')).not.toContain(PASSWORD)
    for (const spy of spies) spy.mockRestore()
  })

  it('AC-2.4 a key saved during onboarding is sealed and the window only learns it exists', () => {
    const store = new SettingsStore(['es'])
    store.setApiKey('anthropic', KEY)
    expect(JSON.parse(readFileSync(file(), 'utf8')).providers.anthropic.apiKey).toMatch(/^enc:/)
    expect(store.getPublic().providers.anthropic.hasKey).toBe(true)
  })
})
