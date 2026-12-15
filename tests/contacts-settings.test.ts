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

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-contacts-settings-'))
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('contacts settings in main (043)', () => {
  it('AC-1.5 (043) old settings load with ownerUserId null and the window cannot set it', () => {
    expect(defaultSettings().telegram.ownerUserId).toBeNull()
    writeFileSync(join(electron.userData, 'settings.json'), JSON.stringify({ telegram: { enabled: true, allowedUsers: ['a'], agentId: 'general', chatId: 7, threadId: null } }))
    const store = new SettingsStore(['es'])
    expect(store.get().telegram.ownerUserId).toBeNull()
    // The window tries to plant an id: ignored.
    expect(store.update({ telegram: { ...store.get().telegram, ownerUserId: 555 } }).telegram.ownerUserId).toBeNull()
    // The coordinator fills it in.
    expect(store.update({ telegram: { ...store.get().telegram, ownerUserId: 99 } }, 'coordinator').telegram.ownerUserId).toBe(99)
    // A later window patch keeps it, and unbinding clears it with the chat.
    expect(store.update({ telegram: { ...store.get().telegram, ownerUserId: 1 } }).telegram.ownerUserId).toBe(99)
    expect(store.update({ telegram: { ...store.get().telegram, chatId: null } }).telegram.ownerUserId).toBeNull()
  })

  it('AC-1.5 (043) a bad stored id is no id', () => {
    writeFileSync(join(electron.userData, 'settings.json'), JSON.stringify({ telegram: { chatId: 7, ownerUserId: 'x' } }))
    expect(new SettingsStore(['es']).get().telegram.ownerUserId).toBeNull()
  })
})
