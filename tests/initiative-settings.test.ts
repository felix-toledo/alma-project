import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings } from '../src/shared/defaults'
import { defaultInitiativeSettings } from '../src/shared/initiative/settings'

const electron = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  safeStorage: { isEncryptionAvailable: () => false }
}))

import { SettingsStore } from '../src/main/settings'

const file = (): string => join(electron.userData, 'settings.json')
const off = defaultInitiativeSettings()

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-initiative-settings-'))
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('initiative settings in main (spec 035 T2)', () => {
  it('AC-1.1 (035) old settings load with initiatives off', () => {
    expect(defaultSettings().initiatives).toEqual(off)
    expect(new SettingsStore(['es']).get().initiatives).toEqual(off)
    writeFileSync(file(), JSON.stringify({ language: 'es', defaultAgentId: 'alma' }))
    expect(new SettingsStore(['es']).get().initiatives).toEqual(off)
    writeFileSync(file(), JSON.stringify({ initiatives: { enabled: 'yes', heartbeatCapUsd: 99 } }))
    expect(new SettingsStore(['es']).get().initiatives).toEqual(off)
    writeFileSync(file(), JSON.stringify({ initiatives: { enabled: true, heartbeatCapUsd: 1.5 } }))
    expect(new SettingsStore(['es']).get().initiatives).toEqual({ ...off, enabled: true, heartbeatCapUsd: 1.5 })
  })

  it('AC-1.3 (035) an invalid value keeps the previous one', () => {
    const store = new SettingsStore(['es'])
    expect(store.update({ initiatives: { ...off, enabled: true, heartbeatCapUsd: 2 } }).initiatives).toMatchObject({ enabled: true, heartbeatCapUsd: 2 })
    for (const bad of [0, -1, 0.009, 2.01, Number.NaN, 'abc', '0.5', null]) {
      expect(store.update({ initiatives: { ...off, enabled: true, heartbeatCapUsd: bad as number } }).initiatives.heartbeatCapUsd).toBe(2)
    }
    const quiet = { ...off, quietHours: { from: '25:00', to: '08:00' } }
    expect(store.update({ initiatives: quiet }).initiatives.quietHours).toEqual(off.quietHours)
    expect(JSON.parse(readFileSync(file(), 'utf8')).initiatives.heartbeatCapUsd).toBe(off.heartbeatCapUsd)
  })
})
