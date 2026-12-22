import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  safeStorage: { isEncryptionAvailable: () => false }
}))

import { SettingsStore } from '../src/main/settings'

const ID = '0123456789abcdef0123456789abcdef'

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-spotify-settings-'))
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('the spotify section in main (spec 046)', () => {
  it('(046) the spotify section is sanitized on load and only the coordinator writes it', () => {
    writeFileSync(join(electron.userData, 'settings.json'), JSON.stringify({ spotify: { clientId: 'junk' } }))
    const store = new SettingsStore(['es'])
    expect(store.get().spotify).toEqual({ clientId: '' })
    expect(store.update({ spotify: { clientId: ID } }, 'window').spotify).toEqual({ clientId: '' })
    expect(store.update({ spotify: { clientId: ID } }, 'coordinator').spotify).toEqual({ clientId: ID })
    expect(store.update({ spotify: { clientId: 'bad' } }, 'coordinator').spotify).toEqual({ clientId: '' })
    expect(new SettingsStore(['es']).get().spotify).toEqual({ clientId: '' })
  })
})
