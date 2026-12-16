import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ userData: '', sealed: true }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  safeStorage: {
    isEncryptionAvailable: () => electron.sealed,
    encryptString: (text: string) => Buffer.from(`SEALED(${text.split('').reverse().join('')})`),
    decryptString: (buffer: Buffer) => buffer.toString().slice(7, -1).split('').reverse().join('')
  }
}))

import { SettingsStore } from '../src/main/settings'
import type { MailAccountInput } from '../src/shared/mail/accounts'

const PASSWORD = 'fake-app-password-123'
const seal = (text: string): string => `enc:${Buffer.from(`SEALED(${text.split('').reverse().join('')})`).toString('base64')}`
const file = (): string => join(electron.userData, 'settings.json')
const onDisk = (): Record<string, unknown> => JSON.parse(readFileSync(file(), 'utf8'))
const input = (label: string, over: Partial<MailAccountInput> = {}): MailAccountInput => ({ label, address: `${label.toLowerCase()}@example.com`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465, ...over })
const ids = (): (() => string) => {
  let n = 0
  return () => `id-${++n}`
}
const oldFile = (password = seal(PASSWORD)): object => ({
  language: 'es',
  email: { address: 'me@example.com', imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 },
  providers: { email: { apiKey: password } }
})

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-mail-settings-'))
  electron.sealed = true
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('mail accounts: sealing (spec 049)', () => {
  it('AC-7.1 each password is enc: in its own slot keyed by id', () => {
    writeFileSync(file(), JSON.stringify({ mailMigrated: true, mailAccounts: [{ id: 'a', ...input('Work') }, { id: 'b', ...input('Home') }], mailDefaultId: 'a', mailSecrets: { a: seal(PASSWORD) } }))
    const store = new SettingsStore(['es'], ids())
    expect(store.get().mailSecrets).toEqual({ a: PASSWORD })
    store.update({})
    const saved = onDisk().mailSecrets as Record<string, string>
    expect(saved.a).toMatch(/^enc:/)
    expect(saved.a).toBe(seal(PASSWORD))
    expect(saved.b).toBe('')
    expect(JSON.stringify(onDisk())).not.toContain(PASSWORD)
  })

  it('AC-7.1 without a secure store nothing is written in clear', () => {
    electron.sealed = false
    writeFileSync(file(), JSON.stringify({ mailMigrated: true, mailAccounts: [{ id: 'a', ...input('Work') }], mailDefaultId: 'a', mailSecrets: { a: PASSWORD } }))
    const store = new SettingsStore(['es'], ids())
    expect(store.get().mailSecrets.a).toBe(PASSWORD)
    store.update({})
    expect(readFileSync(file(), 'utf8')).not.toContain(PASSWORD)
  })

  it('AC-7.1 a stored list with bad entries loads only the valid accounts and a valid default', () => {
    writeFileSync(file(), JSON.stringify({ mailMigrated: true, mailAccounts: [{ id: 'a', ...input('Work') }, { nope: 1 }, 'x'], mailDefaultId: 'ghost', mailSecrets: { a: seal(PASSWORD), ghost: seal('zzz') } }))
    const store = new SettingsStore(['es'], ids())
    expect(store.get().mailAccounts.map((a) => a.id)).toEqual(['a'])
    expect(store.get().mailDefaultId).toBe('a')
    expect(Object.keys(store.get().mailSecrets)).toEqual(['a'])
  })
})

describe('mail accounts: migration of today\'s mailbox (spec 049)', () => {
  it('AC-2.1 the saved mailbox becomes the first, default account with its password intact', () => {
    writeFileSync(file(), JSON.stringify(oldFile()))
    const store = new SettingsStore(['es'], ids())
    expect(store.get().mailAccounts).toEqual([{ id: 'id-1', label: 'me@example.com', address: 'me@example.com', imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 }])
    expect(store.get().mailDefaultId).toBe('id-1')
    expect(store.get().mailSecrets).toEqual({ 'id-1': PASSWORD })
    const saved = onDisk()
    expect(saved.mailMigrated).toBe(true)
    expect((saved.mailSecrets as Record<string, string>)['id-1']).toBe(seal(PASSWORD))
  })

  it('AC-2.6 after the marker the old keys are dropped and never read', () => {
    writeFileSync(file(), JSON.stringify(oldFile()))
    new SettingsStore(['es'], ids())
    const saved = onDisk()
    expect(saved).not.toHaveProperty('email')
    expect(saved.providers as Record<string, unknown>).not.toHaveProperty('email')
    // a file that has both the old keys and the marker: the old keys are not read
    writeFileSync(file(), JSON.stringify({ ...oldFile(), mailMigrated: true }))
    const store = new SettingsStore(['es'], ids())
    expect(store.get().mailAccounts).toEqual([])
    store.update({})
    expect(onDisk()).not.toHaveProperty('email')
    expect(JSON.stringify(onDisk())).not.toContain('me@example.com')
  })

  it('AC-2.3 does not run twice and a removed account does not come back', () => {
    writeFileSync(file(), JSON.stringify(oldFile()))
    new SettingsStore(['es'], ids())
    const again = new SettingsStore(['es'], ids())
    expect(again.get().mailAccounts.map((a) => a.id)).toEqual(['id-1'])
    again.removeMailAccount('id-1')
    const third = new SettingsStore(['es'], ids())
    expect(third.get().mailAccounts).toEqual([])
    expect(third.get().mailDefaultId).toBe('')
  })

  it('AC-2.4 without a secure store the password is not written in clear', () => {
    electron.sealed = false
    writeFileSync(file(), JSON.stringify(oldFile('plain-legacy-pw')))
    const store = new SettingsStore(['es'], ids())
    expect(store.get().mailSecrets).toEqual({ 'id-1': 'plain-legacy-pw' })
    store.update({})
    expect(readFileSync(file(), 'utf8')).not.toContain('plain-legacy-pw')
  })

  it('AC-2.2 a mailbox with an address but no password migrates incomplete; with no address nothing is created', () => {
    writeFileSync(file(), JSON.stringify(oldFile('')))
    const store = new SettingsStore(['es'], ids())
    expect(store.get().mailAccounts).toHaveLength(1)
    expect(store.get().mailSecrets).toEqual({})
    writeFileSync(file(), JSON.stringify({ email: { address: '' }, providers: { email: { apiKey: seal(PASSWORD) } } }))
    const empty = new SettingsStore(['es'], ids())
    expect(empty.get().mailAccounts).toEqual([])
    expect(empty.get().mailSecrets).toEqual({})
    expect(JSON.stringify(onDisk())).not.toContain('enc:')
  })

  it('AC-2.1 a fresh install has no account and the migration marker set', () => {
    const store = new SettingsStore(['es'], ids())
    expect(store.get().mailAccounts).toEqual([])
    store.update({})
    expect(onDisk().mailMigrated).toBe(true)
  })
})

describe('mail accounts: the window and the channels (spec 049)', () => {
  it('AC-7.2 the public view has hasPassword and no password; settings:update cannot set one', () => {
    writeFileSync(file(), JSON.stringify(oldFile()))
    const store = new SettingsStore(['es'], ids())
    const view = store.getPublic()
    expect(view.mailAccounts).toEqual([expect.objectContaining({ id: 'id-1', isDefault: true, hasPassword: true })])
    expect(JSON.stringify(view)).not.toContain(PASSWORD)
    expect(view).not.toHaveProperty('mailSecrets')
    store.update({ mailSecrets: { 'id-1': 'hacked' }, mailAccounts: [{ ...input('X'), id: 'x', isDefault: true, hasPassword: true }], mailDefaultId: 'x', mailMigrated: false } as never)
    expect(store.get().mailSecrets).toEqual({ 'id-1': PASSWORD })
    expect(store.get().mailAccounts.map((a) => a.id)).toEqual(['id-1'])
    expect(store.get().mailDefaultId).toBe('id-1')
    expect(store.get().mailMigrated).toBe(true)
  })

  it('AC-1.2 saves an account, seals its password in its own slot and exposes only hasPassword', () => {
    const store = new SettingsStore(['es'], ids())
    const saved = store.saveMailAccount(null, input('Work'))
    expect(saved).toEqual({ ok: true, id: 'id-1' })
    store.setMailPassword('id-1', ` ${PASSWORD.slice(0, 4)} ${PASSWORD.slice(4)} `)
    expect(store.get().mailSecrets['id-1']).toBe(PASSWORD)
    expect((onDisk().mailSecrets as Record<string, string>)['id-1']).toBe(seal(PASSWORD))
    expect(store.getPublic().mailAccounts[0]).toMatchObject({ id: 'id-1', label: 'Work', isDefault: true, hasPassword: true })
    expect(JSON.stringify(store.getPublic())).not.toContain(PASSWORD)
    expect(store.saveMailAccount(null, input('work'))).toEqual({ ok: false, error: 'label.taken' })
    expect(store.get().mailAccounts).toHaveLength(1)
  })

  it('AC-1.5 an edit keeps the password unless a new one is set', () => {
    const store = new SettingsStore(['es'], ids())
    store.saveMailAccount(null, input('Work'))
    store.setMailPassword('id-1', PASSWORD)
    store.saveMailAccount('id-1', input('Office', { smtpPort: 587 }))
    expect(store.get().mailAccounts[0]).toMatchObject({ id: 'id-1', label: 'Office', smtpPort: 587 })
    expect(store.get().mailSecrets['id-1']).toBe(PASSWORD)
    store.setMailPassword('id-1', 'second-fake-pw')
    expect(store.get().mailSecrets['id-1']).toBe('second-fake-pw')
    expect(store.saveMailAccount('nope', input('X'))).toEqual({ ok: false, error: 'unknown' })
  })

  it('AC-1.6 the secret of a removed account leaves memory and the file, and the default moves', () => {
    const store = new SettingsStore(['es'], ids())
    store.saveMailAccount(null, input('Work'))
    store.saveMailAccount(null, input('Home'))
    store.setMailPassword('id-1', PASSWORD)
    store.setMailPassword('id-2', 'other-fake-pw')
    expect(store.setMailDefault('id-1')).toEqual({ ok: true })
    store.removeMailAccount('id-1')
    expect(store.get().mailSecrets).toEqual({ 'id-2': 'other-fake-pw' })
    expect(store.get().mailDefaultId).toBe('id-2')
    expect(JSON.stringify(onDisk())).not.toContain(seal(PASSWORD))
    expect((onDisk().mailSecrets as Record<string, string>)['id-1']).toBeUndefined()
    expect(store.setMailDefault('gone')).toEqual({ ok: false, error: 'unknown' })
  })

  it('AC-7.5 a password for an unknown account throws and stores nothing', () => {
    const store = new SettingsStore(['es'], ids())
    store.saveMailAccount(null, input('Work'))
    expect(() => store.setMailPassword('ghost', PASSWORD)).toThrow()
    expect(store.get().mailSecrets).toEqual({})
    expect(readFileSync(file(), 'utf8')).not.toContain('ghost')
    // an empty password clears it
    store.setMailPassword('id-1', PASSWORD)
    store.setMailPassword('id-1', '')
    expect(store.getPublic().mailAccounts[0].hasPassword).toBe(false)
  })
})
