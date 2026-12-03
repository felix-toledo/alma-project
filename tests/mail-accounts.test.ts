import { describe, expect, it } from 'vitest'
import { addAccount, chatMayChange, isComplete, MAIL_ACCOUNT_LIMIT, MAIL_LABEL_MAX, type MailAccount, type MailAccountInput, type MailAccountList, normalizeLabel, removeAccount, setDefault, updateAccount, validateLabel } from '../src/shared/mail/accounts'

const input = (label: string, over: Partial<MailAccountInput> = {}): MailAccountInput => ({ label, address: `${label.toLowerCase().replace(/\W/g, '')}@example.com`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465, ...over })
const acct = (id: string, label: string): MailAccount => ({ id, ...input(label) })
const empty: MailAccountList = { accounts: [], defaultId: '' }

function fill(n: number): MailAccountList {
  let list = empty
  for (let i = 1; i <= n; i++) {
    const r = addAccount(list, input(`Acc${i}`), `id${i}`)
    if (!r.ok) throw new Error(r.error)
    list = r.value
  }
  return list
}

describe('mail accounts: labels', () => {
  it('AC-1.3 refuses an empty, over-long or repeated label', () => {
    const accounts = [acct('a', 'Work')]
    expect(normalizeLabel('  WoRk ')).toBe('work')
    expect(validateLabel('', accounts)).toEqual({ ok: false, error: 'label.empty' })
    expect(validateLabel('   ', accounts)).toEqual({ ok: false, error: 'label.empty' })
    expect(validateLabel('x'.repeat(MAIL_LABEL_MAX + 1), accounts)).toEqual({ ok: false, error: 'label.tooLong' })
    expect(validateLabel('x'.repeat(MAIL_LABEL_MAX), accounts)).toEqual({ ok: true, value: 'x'.repeat(MAIL_LABEL_MAX) })
    expect(validateLabel(' work ', accounts)).toEqual({ ok: false, error: 'label.taken' })
    expect(validateLabel('WORK', accounts)).toEqual({ ok: false, error: 'label.taken' })
    // an account may keep its own label
    expect(validateLabel('Work', accounts, 'a')).toEqual({ ok: true, value: 'Work' })
    expect(validateLabel('  Home  ', accounts)).toEqual({ ok: true, value: 'Home' })
    const list = fill(1)
    const refused = addAccount(list, input(' work'.replace('work', 'acc1')), 'z')
    expect(refused).toEqual({ ok: false, error: 'label.taken' })
  })

  it('AC-1.3 an account missing a server or password is kept but incomplete', () => {
    const a = acct('a', 'Work')
    expect(isComplete(a, true)).toBe(true)
    expect(isComplete(a, false)).toBe(false)
    expect(isComplete({ ...a, address: '' }, true)).toBe(false)
    expect(isComplete({ ...a, imapHost: '' }, true)).toBe(false)
    expect(isComplete({ ...a, smtpHost: '' }, true)).toBe(false)
    const added = addAccount(empty, input('Half', { smtpHost: '' }), 'h')
    expect(added.ok && added.value.accounts).toHaveLength(1)
  })
})

describe('mail accounts: the list', () => {
  it('AC-1.4 refuses the sixth account and allows it after a removal', () => {
    const full = fill(MAIL_ACCOUNT_LIMIT)
    expect(MAIL_ACCOUNT_LIMIT).toBe(5)
    expect(addAccount(full, input('Sixth'), 'id6')).toEqual({ ok: false, error: 'limit' })
    expect(full.accounts).toHaveLength(5)
    const less = removeAccount(full, 'id3')
    const again = addAccount(less, input('Sixth'), 'id6')
    expect(again.ok && again.value.accounts.map((a) => a.id)).toEqual(['id1', 'id2', 'id4', 'id5', 'id6'])
  })

  it('AC-1.8 exactly one default', () => {
    const first = addAccount(empty, input('One'), 'a')
    expect(first.ok && first.value.defaultId).toBe('a')
    const list = fill(3)
    expect(list.defaultId).toBe('id1')
    const moved = setDefault(list, 'id3')
    expect(moved).toMatchObject({ ok: true, value: { defaultId: 'id3' } })
    expect(setDefault(list, 'nope')).toEqual({ ok: false, error: 'unknown' })
    expect(removeAccount(empty, 'x')).toEqual(empty)
  })

  it('AC-1.6 removing the default makes the oldest remaining the default', () => {
    const list = fill(3)
    expect(removeAccount(list, 'id1')).toEqual({ accounts: list.accounts.slice(1), defaultId: 'id2' })
    const nonDefault = setDefault(list, 'id3')
    if (!nonDefault.ok) throw new Error('x')
    expect(removeAccount(nonDefault.value, 'id3').defaultId).toBe('id1')
    expect(removeAccount(list, 'id2').defaultId).toBe('id1')
    const last = removeAccount(removeAccount(removeAccount(list, 'id1'), 'id2'), 'id3')
    expect(last).toEqual({ accounts: [], defaultId: '' })
    expect(removeAccount(list, 'nope')).toEqual(list)
  })

  it('AC-1.5 editing keeps the id and the other accounts', () => {
    const list = fill(2)
    const r = updateAccount(list, 'id2', input('Renamed', { smtpPort: 587 }))
    expect(r.ok && r.value.accounts[1]).toMatchObject({ id: 'id2', label: 'Renamed', smtpPort: 587 })
    expect(r.ok && r.value.accounts[0]).toEqual(list.accounts[0])
    expect(r.ok && r.value.defaultId).toBe('id1')
    expect(updateAccount(list, 'id2', input('acc1'))).toEqual({ ok: false, error: 'label.taken' })
    expect(updateAccount(list, 'id2', input('Acc2'))).toMatchObject({ ok: true })
    expect(updateAccount(list, 'zz', input('X'))).toEqual({ ok: false, error: 'unknown' })
  })
})

describe('mail accounts: what the chat may change', () => {
  it('AC-7.6 the chat may edit an account by field and move the default, never add or remove one', () => {
    // the label and the default move no secret; the connection fields would send the saved password elsewhere (spec 041 AC-3.7)
    expect(chatMayChange({ kind: 'field', id: 'a', field: 'label' })).toEqual({ ok: true, sensitive: false })
    expect(chatMayChange({ kind: 'default', id: 'a' })).toEqual({ ok: true, sensitive: false })
    for (const field of ['address', 'imapHost', 'imapPort', 'smtpHost', 'smtpPort'] as const) expect(chatMayChange({ kind: 'field', id: 'a', field }), field).toEqual({ ok: true, sensitive: true })
    for (const kind of ['add', 'remove', 'other'] as const) expect(chatMayChange({ kind, setting: 'x' }), kind).toEqual({ ok: false, error: 'forbidden', setting: 'x' })
  })
})
