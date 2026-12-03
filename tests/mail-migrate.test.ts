import { describe, expect, it } from 'vitest'
import { MAIL_LABEL_MAX } from '../src/shared/mail/accounts'
import { migrateMailbox } from '../src/shared/mail/migrate'

const full = { address: 'me@example.com', imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465, password: 'fake-pw' }

describe('migrateMailbox', () => {
  it('AC-2.7 migrateMailbox covers every shape of old settings', () => {
    const ok = migrateMailbox(full, 'id1')
    expect(ok.list).toEqual({ accounts: [{ id: 'id1', label: 'me@example.com', address: 'me@example.com', imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 }], defaultId: 'id1' })
    expect(ok.secrets).toEqual({ id1: 'fake-pw' })
    const none = { list: { accounts: [], defaultId: '' }, secrets: {} }
    expect(migrateMailbox({}, 'id1')).toEqual(none)
    expect(migrateMailbox(undefined as never, 'id1')).toEqual(none)
    expect(migrateMailbox({ address: '', password: '' }, 'id1')).toEqual(none)
    // non-string values are treated as missing
    expect(migrateMailbox({ address: 5, password: {} }, 'id1')).toEqual(none)
    const odd = migrateMailbox({ address: 'a@b.c', imapPort: '993', smtpPort: null, imapHost: 7, smtpHost: 'smtp.b.c', password: 3 }, 'id1')
    expect(odd.list.accounts[0]).toMatchObject({ imapHost: '', imapPort: 993, smtpHost: 'smtp.b.c', smtpPort: 465 })
    expect(odd.secrets).toEqual({})
  })

  it('AC-2.2 address without password is incomplete, no address creates nothing, long address cut to 40', () => {
    const noPassword = migrateMailbox({ ...full, password: '' }, 'id1')
    expect(noPassword.list.accounts).toHaveLength(1)
    expect(noPassword.secrets).toEqual({})
    const missingServer = migrateMailbox({ ...full, smtpHost: '' }, 'id1')
    expect(missingServer.list.accounts[0].smtpHost).toBe('')
    expect(missingServer.secrets).toEqual({ id1: 'fake-pw' })
    // a password with no address is an orphan and is not carried over
    expect(migrateMailbox({ password: 'fake-pw' }, 'id1')).toEqual({ list: { accounts: [], defaultId: '' }, secrets: {} })
    expect(migrateMailbox({ ...full, address: '   ' }, 'id1').list.accounts).toEqual([])
    const long = `${'x'.repeat(50)}@example.com`
    const cut = migrateMailbox({ ...full, address: long }, 'id1').list.accounts[0]
    expect(cut.label).toBe(long.slice(0, MAIL_LABEL_MAX))
    expect(cut.address).toBe(long)
  })
})
