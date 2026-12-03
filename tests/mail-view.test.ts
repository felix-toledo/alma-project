import { describe, expect, it } from 'vitest'
import type { MailAccount } from '../src/shared/mail/accounts'
import { companyMail, companyView, labelsOf, personalView, usable } from '../src/shared/mail/view'
import type { Company } from '../src/shared/types'

const acct = (id: string, label: string, over: Partial<MailAccount> = {}): MailAccount => ({ id, label, address: `${id}@example.com`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465, ...over })
const personal = { mailAccounts: [acct('a', 'Work'), acct('b', 'Home'), acct('c', 'Half', { smtpHost: '' })], mailDefaultId: 'a', mailSecrets: { a: 'pw-a', b: 'pw-b', c: 'pw-c' } }
const company = (address: string): Company =>
  ({ id: 'acme', name: 'Acme', mission: '', goals: '', vault: '', color: '', budgetUsd: 0, members: [], email: { address, imapHost: 'imap.acme.test', imapPort: 993, smtpHost: 'smtp.acme.test', smtpPort: 465 }, whatsapp: false, createdAt: 0 }) as Company

describe('mail view', () => {
  it('AC-3.8 offered with one complete account, none otherwise', () => {
    const view = personalView(personal)
    expect(view.defaultId).toBe('a')
    expect(view.accounts.map((a) => a.password)).toEqual(['pw-a', 'pw-b', 'pw-c'])
    expect(usable(view).accounts.map((a) => a.id)).toEqual(['a', 'b'])
    expect(labelsOf(usable(view))).toEqual(['Work', 'Home'])
    expect(usable(personalView({ ...personal, mailSecrets: { a: 'pw', b: '', c: 'x' } })).accounts.map((a) => a.id)).toEqual(['a'])
    expect(usable(personalView({ ...personal, mailSecrets: {} })).accounts).toEqual([])
    expect(usable(personalView({ mailAccounts: [], mailDefaultId: '', mailSecrets: {} })).accounts).toEqual([])
  })

  it('AC-6.1 a company with its own mailbox sees only it; address without password sees nothing', () => {
    const own = companyView(company('team@acme.test'), personal, 'co-pw')
    expect(own.accounts).toEqual([{ id: 'company:acme', label: 'team@acme.test', address: 'team@acme.test', imapHost: 'imap.acme.test', imapPort: 993, smtpHost: 'smtp.acme.test', smtpPort: 465, password: 'co-pw' }])
    expect(own.defaultId).toBe('company:acme')
    expect(companyView(company('team@acme.test'), personal, '').accounts).toEqual([])
    expect(usable(companyView(company('team@acme.test'), personal, '')).accounts).toEqual([])
  })

  it('AC-6.2 a company without a mailbox sees only the default account and cannot name another', () => {
    const view = companyView(company(''), personal, '')
    expect(view.accounts.map((a) => a.id)).toEqual(['a'])
    expect(view.defaultId).toBe('a')
    expect(companyView(company(''), { ...personal, mailAccounts: [], mailDefaultId: '' }, '').accounts).toEqual([])
    // an incomplete default is not usable and nothing else replaces it
    expect(usable(companyView(company(''), { ...personal, mailDefaultId: 'c' }, '')).accounts).toEqual([])
  })

  it('AC-6.3 the company mailbox is not in the list, and the settings it travels in hold no other secret', () => {
    const mail = companyMail(company('team@acme.test'), personal, 'co-pw')
    expect(personal.mailAccounts.map((a) => a.id)).toEqual(['a', 'b', 'c'])
    expect(mail.mailAccounts.map((a) => a.id)).toEqual(['company:acme'])
    expect(mail.mailSecrets).toEqual({ 'company:acme': 'co-pw' })
    expect(companyMail(company(''), personal, '').mailSecrets).toEqual({ a: 'pw-a' })
  })
})
