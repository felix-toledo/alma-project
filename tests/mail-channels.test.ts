import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({ app: { getPath: () => electron.userData }, safeStorage: { isEncryptionAvailable: () => false } }))

import { mailChannels } from '../src/main/mail-channels'
import { SettingsStore } from '../src/main/settings'
import type { AuditEvent } from '../src/shared/audit'

const PASSWORD = 'fake-app-password-123'
const input = (label: string) => ({ label, address: `${label.toLowerCase()}@private-address.example`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 })

let events: AuditEvent[]
let pushed: number
function rig() {
  let n = 0
  const store = new SettingsStore(['es'], () => `id-${++n}`)
  return { store, channels: mailChannels({ settings: store, audit: (e) => events.push(e), push: () => void pushed++ }) }
}

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-mail-channels-'))
  events = []
  pushed = 0
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('mail channels (spec 049)', () => {
  it('AC-7.4 audits secret.set and secret.clear as email:<id>, and settings.update with key names only', () => {
    const { channels } = rig()
    const saved = channels.saveAccount(null, input('Work'))
    expect(saved).toMatchObject({ ok: true, id: 'id-1' })
    channels.setPassword('id-1', PASSWORD)
    channels.setPassword('id-1', '')
    channels.setDefault('id-1')
    channels.removeAccount('id-1')
    expect(events.map((e) => [e.action, e.target, e.outcome])).toEqual([
      ['settings.update', 'mailAccounts', 'ok'],
      ['secret.set', 'email:id-1', 'ok'],
      ['secret.clear', 'email:id-1', 'ok'],
      ['settings.update', 'mailDefaultId', 'ok'],
      ['settings.update', 'mailAccounts', 'ok']
    ])
    // no address, no label, no password in any line
    const trail = JSON.stringify(events)
    for (const secret of [PASSWORD, 'private-address', 'work@']) expect(trail).not.toContain(secret)
    expect(pushed).toBe(5)
  })

  it('AC-7.5 a password for an unknown account throws, stores nothing and is not audited as set', () => {
    const { channels, store } = rig()
    expect(() => channels.setPassword('ghost', PASSWORD)).toThrow()
    expect(store.get().mailSecrets).toEqual({})
    expect(events).toEqual([])
  })

  it('AC-1.3 a refused account answers with the reason, changes nothing and pushes nothing', () => {
    const { channels, store } = rig()
    channels.saveAccount(null, input('Work'))
    pushed = 0
    events = []
    expect(channels.saveAccount(null, input(' work '))).toEqual({ ok: false, error: 'label.taken' })
    expect(store.get().mailAccounts).toHaveLength(1)
    expect(pushed).toBe(0)
    expect(events).toEqual([])
  })

  it('AC-7.2 a malformed request from the window is refused', () => {
    const { channels, store } = rig()
    expect(() => channels.saveAccount(null, { label: 'x' } as never)).toThrow()
    expect(() => channels.saveAccount(null, { ...input('x'), imapPort: 'abc' } as never)).toThrow()
    expect(() => channels.setPassword(5 as never, 'x')).toThrow()
    expect(() => channels.setPassword('id-1', 5 as never)).toThrow()
    expect(store.get().mailAccounts).toEqual([])
  })

  it('AC-1.8 setDefault moves the marker, and an unknown account throws', () => {
    const { channels } = rig()
    channels.saveAccount(null, input('Work'))
    channels.saveAccount(null, input('Home'))
    expect(channels.setDefault('id-2').mailDefaultId).toBe('id-2')
    expect(() => channels.setDefault('nope')).toThrow()
  })
})
