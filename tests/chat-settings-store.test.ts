import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  safeStorage: { isEncryptionAvailable: () => false }
}))

import { SettingsStore } from '../src/main/settings'

const file = (): string => join(electron.userData, 'settings.json')

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-chat-settings-'))
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('chat settings in main (spec 040)', () => {
  it('AC-1.1 (040) a file from before this spec loads with the setting on', () => {
    expect(new SettingsStore(['es']).get().chat).toEqual({ showToolActivity: true })
    writeFileSync(file(), JSON.stringify({ language: 'es' }))
    expect(new SettingsStore(['es']).get().chat).toEqual({ showToolActivity: true })
    writeFileSync(file(), JSON.stringify({ chat: {} }))
    expect(new SettingsStore(['es']).get().chat).toEqual({ showToolActivity: true })
  })

  it('AC-1.3 (040) a stored non-boolean loads as on and a bad patch keeps the previous value', () => {
    writeFileSync(file(), JSON.stringify({ chat: { showToolActivity: 'false' } }))
    const store = new SettingsStore(['es'])
    expect(store.get().chat).toEqual({ showToolActivity: true })
    expect(store.update({ chat: { showToolActivity: false } }).chat).toEqual({ showToolActivity: false })
    expect(JSON.parse(readFileSync(file(), 'utf8')).chat).toEqual({ showToolActivity: false })
    expect(new SettingsStore(['es']).get().chat).toEqual({ showToolActivity: false })
    for (const bad of ['true', 1, null, {}]) {
      expect(store.update({ chat: { showToolActivity: bad as unknown as boolean } }).chat).toEqual({ showToolActivity: false })
    }
  })
})
