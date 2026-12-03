import { describe, expect, it } from 'vitest'
import type { MailAccount } from '../src/shared/mail/accounts'
import { accountForRead, accountForSend, accountsForSearch, mergeSearch } from '../src/shared/mail/choose'
import { personalView } from '../src/shared/mail/view'

const acct = (id: string, label: string, over: Partial<MailAccount> = {}): MailAccount => ({ id, label, address: `${id}@Example.com`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465, ...over })
const many = personalView({ mailAccounts: [acct('a', 'Work'), acct('b', 'Home'), acct('c', 'Half')], mailDefaultId: 'a', mailSecrets: { a: 'pw', b: 'pw', c: '' } })
const one = personalView({ mailAccounts: [acct('a', 'Work')], mailDefaultId: 'a', mailSecrets: { a: 'pw' } })
const none = personalView({ mailAccounts: [], mailDefaultId: '', mailSecrets: {} })

describe('choosing the account', () => {
  it('AC-3.6 unknown or incomplete account lists the usable labels before connecting', () => {
    expect(accountsForSearch(many, 'Nope')).toEqual({ ok: false, usable: ['Work', 'Home'], reason: 'unknown' })
    expect(accountsForSearch(many, 'half')).toEqual({ ok: false, usable: ['Work', 'Home'], reason: 'incomplete' })
    expect(accountForRead(many, 'Half')).toMatchObject({ ok: false, reason: 'incomplete' })
    expect(accountForSend(many, 'Nope', false)).toMatchObject({ ok: false, reason: 'unknown', usable: ['Work', 'Home'] })
    // by label ignoring case and spaces, and by address
    expect(accountForRead(many, '  hOME ')).toMatchObject({ ok: true, value: { id: 'b' } })
    expect(accountForRead(many, 'B@example.COM')).toMatchObject({ ok: true, value: { id: 'b' } })
  })

  it('AC-3.5 read needs an account when there are several', () => {
    expect(accountForRead(many)).toEqual({ ok: false, usable: ['Work', 'Home'], reason: 'required' })
    expect(accountForRead(one)).toMatchObject({ ok: true, value: { id: 'a' } })
    expect(accountForRead(none)).toEqual({ ok: false, usable: [], reason: 'none' })
  })

  it('AC-3.3 and AC-3.9 search covers every complete account, or only the named one', () => {
    const all = accountsForSearch(many)
    expect(all.ok && all.value.map((a) => a.id)).toEqual(['a', 'b'])
    const named = accountsForSearch(many, 'home')
    expect(named.ok && named.value.map((a) => a.id)).toEqual(['b'])
    expect(accountsForSearch(none)).toEqual({ ok: false, usable: [], reason: 'none' })
  })

  it('AC-4.2 no account uses the default; an incomplete default fails with the labels', () => {
    expect(accountForSend(many, undefined, false)).toMatchObject({ ok: true, value: { id: 'a' } })
    expect(accountForSend(one, undefined, false)).toMatchObject({ ok: true, value: { id: 'a' } })
    expect(accountForSend(none, undefined, false)).toEqual({ ok: false, usable: [], reason: 'none' })
    const badDefault = personalView({ mailAccounts: [acct('a', 'Work'), acct('b', 'Home'), acct('c', 'Third')], mailDefaultId: 'a', mailSecrets: { a: '', b: 'pw', c: 'pw' } })
    expect(accountForSend(badDefault, undefined, false)).toEqual({ ok: false, usable: ['Home', 'Third'], reason: 'incomplete' })
    const noDefault = personalView({ mailAccounts: [acct('b', 'Home'), acct('c', 'Third')], mailDefaultId: '', mailSecrets: { b: 'pw', c: 'pw' } })
    expect(accountForSend(noDefault, undefined, false)).toMatchObject({ ok: false, reason: 'incomplete' })
    expect(accountForSend(many, 'home', false)).toMatchObject({ ok: true, value: { id: 'b' } })
  })

  it('AC-4.5 a reply without account fails when several exist', () => {
    expect(accountForSend(many, undefined, true)).toEqual({ ok: false, usable: ['Work', 'Home'], reason: 'required' })
    expect(accountForSend(many, 'Home', true)).toMatchObject({ ok: true, value: { id: 'b' } })
    expect(accountForSend(one, undefined, true)).toMatchObject({ ok: true, value: { id: 'a' } })
  })

  it('AC-4.6 unknown or incomplete send account fails before the card', () => {
    expect(accountForSend(many, 'half', false)).toMatchObject({ ok: false, reason: 'incomplete' })
  })
})

describe('mergeSearch', () => {
  const line = (uid: number, date: number) => ({ uid, date, from: 'x', subject: `s${uid}`, unread: false })
  it('AC-3.2 merges newest first and applies limit to the merged list', () => {
    const per = [
      { label: 'Work', lines: [line(1, 100), line(2, 300)] },
      { label: 'Home', lines: [line(7, 200), line(8, 300)] }
    ]
    const merged = mergeSearch(per, 50)
    expect(merged.map((l) => `${l.account}:${l.uid}`)).toEqual(['Work:2', 'Home:8', 'Home:7', 'Work:1'])
    expect(mergeSearch(per, 1).map((l) => `${l.account}:${l.uid}`)).toEqual(['Work:2'])
    expect(mergeSearch(per, 3)).toHaveLength(3)
    expect(mergeSearch([], 5)).toEqual([])
  })
})
