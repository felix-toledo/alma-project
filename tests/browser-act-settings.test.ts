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
const ENCRYPTING = () => ({ cookieEncryption: true })

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-browser-act-settings-'))
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('browser actions settings (spec 037)', () => {
  it('AC-8.1 a settings file from before this spec gets actions false, keepLogins false, alwaysAllow [] and saved []', () => {
    const added = { actions: false, keepLogins: false, alwaysAllow: [], saved: [] }
    expect(defaultSettings().browser).toMatchObject(added)
    expect(new SettingsStore(['es']).get().browser).toMatchObject(added)
    writeFileSync(file(), JSON.stringify({ browser: { enabled: true } }))
    expect(new SettingsStore(['es']).get().browser).toMatchObject(added)
    writeFileSync(file(), JSON.stringify({ browser: { actions: 'yes', keepLogins: 1, alwaysAllow: 'x', saved: 5 } }))
    expect(new SettingsStore(['es']).get().browser).toMatchObject(added)
  })

  it('AC-2.10 AC-4.4 a bad alwaysAllow or saved entry is dropped and the good ones are kept', () => {
    writeFileSync(
      file(),
      JSON.stringify({
        browser: {
          actions: true,
          alwaysAllow: [{ host: 'https://Shop.Example/x', kind: 'submit' }, { host: 'a b', kind: 'submit' }, { host: 'shop.example', kind: 'delete' }, { host: 'shop.example', kind: 'submit' }, 7, { host: 'up.example', kind: 'upload' }],
          saved: [{ host: 'news.example' }, { host: '*.bad.example' }, { host: 'x', provider: 'google' }, { host: 'y', provider: 'nobody' }, 'z']
        }
      })
    )
    const { browser } = new SettingsStore(['es'], undefined, ENCRYPTING).get()
    expect(browser.actions).toBe(true)
    expect(browser.alwaysAllow).toEqual([{ host: 'shop.example', kind: 'submit' }, { host: 'up.example', kind: 'upload' }])
    expect(browser.saved).toEqual([{ host: 'news.example' }, { host: 'google', provider: 'google' }])
  })

  it('AC-4.10 keepLogins cannot be saved as true when the build cannot encrypt', () => {
    const store = new SettingsStore(['es'])
    expect(store.update({ browser: { ...store.get().browser, keepLogins: true } }).browser.keepLogins).toBe(false)
    writeFileSync(file(), JSON.stringify({ browser: { keepLogins: true, saved: [{ host: 'news.example' }] } }))
    const loaded = new SettingsStore(['es']).get().browser
    expect(loaded.keepLogins).toBe(false)
    expect(loaded.saved).toEqual([])
    const encrypting = new SettingsStore(['es'], undefined, ENCRYPTING)
    expect(encrypting.update({ browser: { ...encrypting.get().browser, keepLogins: true } }).browser.keepLogins).toBe(true)
  })

  it('AC-2.9 browser.siteAllow adds one entry for that host and kind, once', () => {
    const store = new SettingsStore(['es'])
    store.addSiteAllow({ host: 'Shop.Example', kind: 'submit' })
    store.addSiteAllow({ host: 'shop.example', kind: 'submit' })
    store.addSiteAllow({ host: 'shop.example', kind: 'upload' })
    store.addSiteAllow({ host: 'not a host', kind: 'upload' })
    expect(store.get().browser.alwaysAllow).toEqual([{ host: 'shop.example', kind: 'submit' }, { host: 'shop.example', kind: 'upload' }])
  })

  it('AC-2.10 removing one entry and Remove all work through the ordinary update', () => {
    const store = new SettingsStore(['es'])
    store.addSiteAllow({ host: 'shop.example', kind: 'submit' })
    store.addSiteAllow({ host: 'up.example', kind: 'upload' })
    expect(store.update({ browser: { ...store.get().browser, alwaysAllow: [{ host: 'up.example', kind: 'upload' }] } }).browser.alwaysAllow).toEqual([{ host: 'up.example', kind: 'upload' }])
    expect(store.update({ browser: { ...store.get().browser, alwaysAllow: [] } }).browser.alwaysAllow).toEqual([])
  })
})
