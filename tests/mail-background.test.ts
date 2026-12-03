import { describe, expect, it } from 'vitest'
import type { MailAccount } from '../src/shared/mail/accounts'
import { followupAccount, mailCheckPlan, pruneMarkers } from '../src/shared/mail/background'
import { personalView } from '../src/shared/mail/view'

const acct = (id: string, label: string): MailAccount => ({ id, label, address: `${id}@example.com`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 })
const view = personalView({ mailAccounts: [acct('a', 'Work'), acct('b', 'Home'), acct('c', 'Half')], mailDefaultId: 'a', mailSecrets: { a: 'pw', b: 'pw', c: '' } })
const HOUR = 3_600_000

describe('mail background plan (pure)', () => {
  it('AC-5.1 each complete account is read since its own last successful check', () => {
    const plan = mailCheckPlan(view, { a: { lastOkAt: 5 * HOUR }, b: { lastOkAt: 2 * HOUR } }, 10 * HOUR, 3 * HOUR)
    expect(plan).toEqual([
      { accountId: 'a', since: 5 * HOUR },
      { accountId: 'b', since: 2 * HOUR }
    ])
  })

  it('AC-5.3 a new account looks back one interval and a removed one loses its marker', () => {
    expect(mailCheckPlan(view, { a: { lastOkAt: 9 * HOUR } }, 10 * HOUR, 3 * HOUR)).toEqual([
      { accountId: 'a', since: 9 * HOUR },
      { accountId: 'b', since: 7 * HOUR }
    ])
    expect(pruneMarkers({ a: { lastOkAt: 1 }, gone: { lastOkAt: 2 } }, view)).toEqual({ a: { lastOkAt: 1 } })
    expect(mailCheckPlan(personalView({ mailAccounts: [], mailDefaultId: '', mailSecrets: {} }), {}, 1, 1)).toEqual([])
  })

  it('AC-2.5 a follow-up without an account id uses the default account', () => {
    expect(followupAccount(view, undefined)).toMatchObject({ ok: true, value: { id: 'a' } })
    expect(followupAccount(view, 'b')).toMatchObject({ ok: true, value: { id: 'b' } })
    expect(followupAccount(personalView({ mailAccounts: [acct('a', 'Work')], mailDefaultId: '', mailSecrets: { a: 'pw' } }), undefined)).toMatchObject({ ok: false })
  })

  it('AC-5.5 a follow-up whose account is gone or incomplete is cannot, with no fallback', () => {
    expect(followupAccount(view, 'gone')).toMatchObject({ ok: false, reason: 'unknown' })
    expect(followupAccount(view, 'c')).toMatchObject({ ok: false, reason: 'incomplete' })
  })
})
