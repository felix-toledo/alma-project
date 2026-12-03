import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings } from '../src/shared/defaults'

const electron = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  safeStorage: { isEncryptionAvailable: () => false }
}))

import { SettingsStore } from '../src/main/settings'

const file = (): string => join(electron.userData, 'settings.json')

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-browser-settings-'))
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('browser settings in main (spec 036)', () => {
  it('AC-6.4 a settings file from before this spec gets browser.enabled true, blocked [] and allowed []', () => {
    expect(defaultSettings().browser).toMatchObject({ enabled: true, blocked: [], allowed: [] })
    expect(new SettingsStore(['es']).get().browser).toMatchObject({ enabled: true, blocked: [], allowed: [] })
    writeFileSync(file(), JSON.stringify({ language: 'es', defaultAgentId: 'alma' }))
    expect(new SettingsStore(['es']).get().browser).toMatchObject({ enabled: true, blocked: [], allowed: [] })
    writeFileSync(file(), JSON.stringify({ browser: { enabled: 'no', blocked: 'x', allowed: 7 } }))
    expect(new SettingsStore(['es']).get().browser).toMatchObject({ enabled: true, blocked: [], allowed: [] })
    writeFileSync(file(), JSON.stringify({ browser: { enabled: false } }))
    expect(new SettingsStore(['es']).get().browser).toMatchObject({ enabled: false, blocked: [], allowed: [] })
  })

  it('AC-4.6 a blocked list read from disk is normalized and a bad entry is dropped', () => {
    writeFileSync(file(), JSON.stringify({ browser: { enabled: true, blocked: ['https://www.Example.com/x', 'a b', '*.evil.com', '', 42, 'www.example.com', 'plain'], allowed: ['http://ok.example/'] } }))
    expect(new SettingsStore(['es']).get().browser).toMatchObject({ enabled: true, blocked: ['www.example.com'], allowed: ['ok.example'] })
  })

  it('AC-4.6 an update normalizes the lists and a bad entry or switch keeps what was stored', () => {
    const store = new SettingsStore(['es'])
    expect(store.update({ browser: { ...defaultSettings().browser, enabled: false, blocked: ['https://x.example/p', 'bad entry'], allowed: [] } }).browser).toMatchObject({ enabled: false, blocked: ['x.example'], allowed: [] })
    expect(store.update({ browser: { ...defaultSettings().browser, enabled: 'yes' as unknown as boolean, blocked: 'nope' as unknown as string[], allowed: ['k.example'] } }).browser).toMatchObject({ enabled: false, blocked: ['x.example'], allowed: ['k.example'] })
  })
})
