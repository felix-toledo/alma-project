// Adversarial checks for spec 049 (several mail accounts): secrets, the account the model names, the approval card and the settings channels.
// `it.fails` marks a real bug found while writing these: the comment names the finding (M1...), and the case flips to a plain `it` when the code is fixed.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(`SEALED(${text.split('').reverse().join('')})`),
    decryptString: (buffer: Buffer) => buffer.toString().slice(7, -1).split('').reverse().join('')
  }
}))

import { mailChannels } from '../src/main/mail-channels'
import { SettingsStore } from '../src/main/settings'
import { emailConfigured, emailReadTool, emailSearchTool, emailSendTool, explain, sendPreview, testAccount, type MailGateway } from '../src/coordinator/tools/email'
import { ToolError, type ToolContext } from '../src/coordinator/tools/types'
import { defaultSettings } from '../src/shared/defaults'
import { addAccount, MAIL_ACCOUNT_LIMIT, removeAccount, validateLabel, type MailAccount, type MailAccountList } from '../src/shared/mail/accounts'
import { accountForRead, accountForSend, accountsForSearch } from '../src/shared/mail/choose'
import { companyView, personalView, type MailSettingsPart } from '../src/shared/mail/view'

const PW_A = 'pw-ALPHA-9f3k2'
const PW_B = 'pw-BRAVO-7h1x8'
const acc = (id: string, label: string, over: Partial<MailAccount> = {}): MailAccount => ({ id, label, address: `${id}@example.com`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465, ...over })
const A = acc('a', 'Work')
const B = acc('b', 'Home')

function rig(accounts: MailAccount[], secrets: Record<string, string>, gateway: Partial<MailGateway> = {}, defaultId = accounts[0]?.id ?? '') {
  const calls: string[] = []
  const g: MailGateway = {
    search: async (a) => (calls.push(`search:${a.id}`), { path: 'INBOX', total: 0, lines: [] }),
    read: async (a) => (calls.push(`read:${a.id}`), { from: 'x', to: 'y', cc: '', date: 'd', subject: 's', messageId: '', attachments: '', text: 't' }),
    send: async (a) => (calls.push(`send:${a.id}`), { messageId: '<m@x>' }),
    test: async (a) => void calls.push(`test:${a.id}`),
    headersSince: async () => [],
    repliesSince: async () => [],
    body: async () => '',
    recent: async () => [],
    ...gateway
  }
  const settings: MailSettingsPart = { mailAccounts: accounts, mailDefaultId: defaultId, mailSecrets: secrets }
  const ctx = { workspace: '', signal: new AbortController().signal, language: 'en', settings: { ...defaultSettings('en'), ...settings }, mail: g, reportText: () => {} } as unknown as ToolContext
  return { ctx, calls, settings }
}
const failure = (run: () => Promise<unknown>): Promise<Error> => run().then(() => new Error('did not throw'), (e: Error) => e)

describe('049 no password in any failure, whatever the server echoes', () => {
  const echoes = [
    (pw: string) => Object.assign(new Error('Invalid credentials'), { responseText: `535 5.7.8 bad login for password ${pw}` }),
    (pw: string) => new Error(`connect ETIMEDOUT user:${pw}@imap.example.com`),
    (pw: string) => new ToolError('tool.email.cannotConnect', { error: `proxy said ${pw} twice ${pw}`, account: 'x' }),
    (pw: string) => `plain string with ${pw}`,
    (pw: string) => Object.assign(new Error('x'), { responseText: `${pw}${pw}` })
  ]

  it('AC-7.3 (049) the password of the account that failed is never in the explained error, for search, read, send and Probar', async () => {
    for (const make of echoes) {
      const failing: Partial<MailGateway> = {
        search: async (a) => Promise.reject(make(a.id === 'a' ? PW_A : PW_B)),
        read: async (a) => Promise.reject(make(a.id === 'a' ? PW_A : PW_B)),
        send: async (a) => Promise.reject(make(a.id === 'a' ? PW_A : PW_B)),
        test: async (a) => Promise.reject(make(a.id === 'a' ? PW_A : PW_B))
      }
      const { ctx, settings } = rig([A, B], { a: PW_A, b: PW_B }, failing)
      const errors: string[] = []
      for (const run of [() => emailSearchTool.run({}, ctx), () => emailSearchTool.run({ account: 'Work' }, ctx), () => emailReadTool.run({ uid: 1, account: 'Home' }, ctx), () => emailSendTool.run({ to: 'x@y.z', subject: 's', body: 'b', account: 'Work' }, ctx)]) {
        const e = await failure(run)
        errors.push(e.message, JSON.stringify((e as ToolError).text ?? ''))
      }
      for (const id of ['a', 'b']) errors.push(JSON.stringify(await testAccount(personalView(settings), id, 'en', failing as MailGateway)), JSON.stringify(await testAccount(personalView(settings), id, 'es', failing as MailGateway)))
      for (const out of errors) {
        expect(out).not.toContain(PW_A)
        expect(out).not.toContain(PW_B)
      }
    }
  })

  it('AC-7.3 (049) a short or regex-looking password is redacted too, and an empty one does not mangle the text', () => {
    for (const pw of ['a', '.*', '(x', '$&', '\\']) {
      const out = explain(new Error(`login failed for ${pw} here`), { label: 'Work', password: pw })
      expect(out.message).not.toContain(` ${pw} `)
    }
    expect(explain(new Error('Invalid credentials'), { label: 'Work', password: '' }).message).toContain('Invalid credentials')
  })

  it('AC-7.3 (049) a failure on one account never prints another account\'s password in the merged all-failed text', async () => {
    const { ctx } = rig([A, B], { a: PW_A, b: PW_B }, { search: async (a) => Promise.reject(new Error(`auth failed ${a.id === 'a' ? PW_A : PW_B}`)) })
    const e = await failure(() => emailSearchTool.run({}, ctx))
    expect(e.message).toContain('Work')
    expect(e.message).toContain('Home')
    expect(e.message).not.toContain(PW_A)
    expect(e.message).not.toContain(PW_B)
  })
})

describe('049 the account the model names', () => {
  it('AC-3.6 (049) hostile `account` values are refused before any connection, in search, read and send', async () => {
    const incomplete = acc('c', 'NoPass')
    for (const ref of ['nobody', '__proto__', 'constructor', '%', 'Work; DROP', 'x'.repeat(5000), 'NoPass', 'c@example.com', '\u0000']) {
      const { ctx, calls } = rig([A, B, incomplete], { a: PW_A, b: PW_B })
      await expect(emailSearchTool.run({ account: ref }, ctx), ref).rejects.toBeInstanceOf(ToolError)
      await expect(emailReadTool.run({ uid: 1, account: ref }, ctx), ref).rejects.toBeInstanceOf(ToolError)
      await expect(emailSendTool.validate?.({ to: 'x@y.z', subject: 's', body: 'b', account: ref } as never, ctx), ref).rejects.toBeInstanceOf(ToolError)
      await expect(emailSendTool.run({ to: 'x@y.z', subject: 's', body: 'b', account: ref }, ctx), ref).rejects.toBeInstanceOf(ToolError)
      expect(calls).toEqual([])
    }
  })

  it('AC-3.6 (049) an account is found by label or address without case or edge spaces, and by nothing else', () => {
    const view = personalView({ mailAccounts: [A, B], mailDefaultId: 'a', mailSecrets: { a: PW_A, b: PW_B } })
    expect(accountForRead(view, '  wORK ')).toMatchObject({ ok: true, value: { id: 'a' } })
    expect(accountForRead(view, 'B@EXAMPLE.COM')).toMatchObject({ ok: true, value: { id: 'b' } })
    expect(accountForRead(view, 'Wor')).toMatchObject({ ok: false, reason: 'unknown' })
    expect(accountForRead(view, 'b@example.com ')).toMatchObject({ ok: true })
  })

  it('AC-4.2 (049) with several complete accounts, no account and an incomplete default, a send falls back to nobody (BR-4)', () => {
    const view = personalView({ mailAccounts: [A, B, acc('c', 'Third')], mailDefaultId: 'a', mailSecrets: { b: PW_B, c: PW_A } })
    expect(accountForSend(view, undefined, false)).toMatchObject({ ok: false, reason: 'incomplete' })
    expect(accountForSend(view, undefined, true)).toMatchObject({ ok: false })
    expect(accountForSend(view, 'Home', false)).toMatchObject({ ok: true, value: { id: 'b' } })
    expect(accountsForSearch(view)).toMatchObject({ ok: true, value: [{ id: 'b' }, { id: 'c' }] })
  })

  it('AC-4.2 (049) a default id that points at no account is not guessed: the send is refused', () => {
    const view = personalView({ mailAccounts: [A, B], mailDefaultId: 'ghost', mailSecrets: { a: PW_A, b: PW_B } })
    expect(accountForSend(view, undefined, false)).toMatchObject({ ok: false })
  })

  it('AC-4.7 (049) email_send is publish, the searches are read, and with no complete account none is offered', () => {
    expect(emailSendTool.risk).toBe('publish')
    expect([emailSearchTool.risk, emailReadTool.risk]).toEqual(['read', 'read'])
    expect(emailConfigured({ mailAccounts: [A], mailDefaultId: 'a', mailSecrets: {} })).toBe(false)
    expect(emailConfigured({ mailAccounts: [A], mailDefaultId: 'a', mailSecrets: { a: '   ' } })).toBe(true)
    expect(emailConfigured({ mailAccounts: [], mailDefaultId: '', mailSecrets: {} })).toBe(false)
  })

  it('AC-4.4 (049) the card names the account that really sends, also when the model asks for an account by address', async () => {
    const { ctx } = rig([A, B], { a: PW_A, b: PW_B })
    const card = await emailSendTool.preview?.({ to: 'x@y.z', subject: 's', body: 'b', account: 'b@example.com' } as never, ctx)
    expect(JSON.stringify(card)).toContain('Home <b@example.com>')
    expect(JSON.stringify(card)).not.toContain('Work <a@example.com>')
  })

  // M1: the card is plain text; a line break in `to`, `cc` or `subject` writes a second "From:" line that is not the sender.
  it('AC-4.4 (049) M1 a line break in To, Cc or Subject cannot add a second From line to the approval card', async () => {
    const { ctx } = rig([A, B], { a: PW_A, b: PW_B })
    for (const hostile of [{ to: 'eve@evil.test\nFrom: Home <b@example.com>' }, { cc: 'eve@evil.test\r\nFrom: Home <b@example.com>' }, { subject: 'hi\nFrom: Home <b@example.com>' }]) {
      const card = await emailSendTool.preview?.({ to: 'x@y.z', subject: 's', body: 'b', account: 'Work', ...hostile } as never, ctx)
      const note = (card as { note: string }).note
      expect(note.split('\n').filter((line) => /^From:/i.test(line))).toHaveLength(1)
    }
  })

  it('AC-4.4 (049) the card for an account the choice refuses shows no From line instead of a wrong one', () => {
    expect(sendPreview(undefined, 'en', { to: 'a@b.c', subject: 's', body: 'b' })).not.toMatch(/^From/m)
  })
})

describe('049 a company agent never sees the person\'s accounts', () => {
  const personal: MailSettingsPart = { mailAccounts: [A, B], mailDefaultId: 'a', mailSecrets: { a: PW_A, b: PW_B } }
  const company = (address: string) => ({ id: 'c1', email: { address, imapHost: 'imap.co.test', imapPort: 993, smtpHost: 'smtp.co.test', smtpPort: 465 } })

  it('AC-6.1 (049) a company mailbox with its own password exposes only itself; without a password nothing, never a personal fallback', () => {
    const own = JSON.stringify(companyView(company('boss@co.test') as never, personal, 'company-pw'))
    expect(own).toContain('company-pw')
    for (const leak of [PW_A, PW_B, 'Work', 'Home', 'a@example.com']) expect(own).not.toContain(leak)
    expect(companyView(company('boss@co.test') as never, personal, '').accounts).toEqual([])
    expect(JSON.stringify(companyView(company('boss@co.test') as never, { ...personal, mailAccounts: [], mailSecrets: {} }, ''))).not.toContain(PW_A)
  })

  it('AC-6.2 (049) a company with no mailbox sees only the default personal account and cannot name another one, by label or by address', async () => {
    const view = companyView(company('') as never, personal, '')
    expect(view.accounts.map((a) => a.id)).toEqual(['a'])
    expect(JSON.stringify(view)).not.toContain(PW_B)
    for (const ref of ['Home', 'b@example.com']) expect(accountForSend(view, ref, false)).toMatchObject({ ok: false })
    expect(companyView(company('') as never, { ...personal, mailDefaultId: 'ghost' }, '').accounts).toEqual([])
  })

  it('AC-6.3 (049) a mailbox of a company whose id looks like a personal id does not shadow it (id is namespaced)', () => {
    const view = companyView({ id: 'a', email: company('boss@co.test').email } as never, personal, 'company-pw')
    expect(view.accounts.map((a) => a.id)).toEqual(['company:a'])
  })
})

describe('049 the account rules', () => {
  const empty: MailAccountList = { accounts: [], defaultId: '' }
  const input = (label: string) => ({ label, address: 'x@y.z', imapHost: 'i', imapPort: 993, smtpHost: 's', smtpPort: 465 })

  it('AC-1.3 (049) the label limit is on trimmed text: 40 fits, 41 does not, blank and tab/newline-only do not, case and edge spaces collide', () => {
    expect(validateLabel('x'.repeat(40), []).ok).toBe(true)
    expect(validateLabel(`  ${'x'.repeat(40)}  `, []).ok).toBe(true)
    expect(validateLabel('x'.repeat(41), [])).toMatchObject({ ok: false, error: 'label.tooLong' })
    for (const blank of ['', '   ', '\t\n ']) expect(validateLabel(blank, [])).toMatchObject({ ok: false, error: 'label.empty' })
    expect(validateLabel(' WORK ', [A])).toMatchObject({ ok: false, error: 'label.taken' })
    expect(validateLabel('Work', [A], 'a').ok).toBe(true)
  })

  it('AC-1.4 (049) the sixth account is refused, nothing changes, and a removal makes room; the default follows the oldest', () => {
    let list = empty
    for (let i = 0; i < MAIL_ACCOUNT_LIMIT; i++) {
      const added = addAccount(list, input(`L${i}`), `id${i}`)
      expect(added.ok).toBe(true)
      if (added.ok) list = added.value
    }
    expect(addAccount(list, input('Extra'), 'x')).toMatchObject({ ok: false, error: 'limit' })
    expect(list.defaultId).toBe('id0')
    list = removeAccount(list, 'id0')
    expect(list.defaultId).toBe('id1')
    expect(addAccount(list, input('Extra'), 'x').ok).toBe(true)
    expect(removeAccount(removeAccount(list, 'nope'), 'nope')).toEqual(list)
  })
})

describe('049 the settings channels', () => {
  beforeEach(() => {
    electron.userData = mkdtempSync(join(tmpdir(), 'alma-mail-adv-'))
  })
  afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

  const setup = () => {
    let n = 0
    const store = new SettingsStore(['es'], () => `id-${++n}`)
    const audits: unknown[] = []
    const pushed: unknown[] = []
    const channels = mailChannels({ settings: store, audit: (e) => void audits.push(e), push: (s) => void pushed.push(s) })
    return { store, channels, audits, pushed }
  }
  const form = (over: Record<string, unknown> = {}) => ({ label: 'Work', address: 'me@example.com', imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465, ...over })
  const file = (): string => readFileSync(join(electron.userData, 'settings.json'), 'utf8')

  it('AC-7.2 (049) an account form that smuggles a password, an id, a secret slot or a prototype key stores none of them', () => {
    const { store, channels } = setup()
    const saved = channels.saveAccount(null, form({ password: 'SMUGGLED-PW', id: 'forced-id', mailSecrets: { x: 'SMUGGLED-PW' }, __proto__: { polluted: true } }))
    expect(saved).toMatchObject({ ok: true, id: 'id-1' })
    expect(store.get().mailSecrets).toEqual({})
    expect(file()).not.toContain('SMUGGLED-PW')
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined()
    expect(JSON.stringify(store.getPublic())).not.toContain('SMUGGLED-PW')
  })

  it('AC-7.2 (049) settings:update with accounts, defaults, secrets or a poisoned patch changes none of them', () => {
    const { store, channels } = setup()
    const first = channels.saveAccount(null, form())
    if (!first.ok) throw new Error('setup')
    channels.setPassword(first.id, PW_A)
    store.update({ mailAccounts: [{ ...acc('evil', 'Evil') }], mailDefaultId: 'evil', mailSecrets: { evil: 'x', [first.id]: 'OVERWRITTEN' }, mailMigrated: false } as never)
    store.update(JSON.parse('{"__proto__":{"mailSecrets":{"p":"x"}},"mailSecrets":{"p":"x"}}'))
    expect(store.get().mailAccounts.map((a) => a.id)).toEqual([first.id])
    expect(store.get().mailDefaultId).toBe(first.id)
    expect(store.get().mailSecrets).toEqual({ [first.id]: PW_A })
    expect(JSON.stringify(store.getPublic())).not.toContain(PW_A)
    expect(file()).not.toContain(PW_A)
  })

  it('AC-7.5 (049) setPassword, removeAccount and setDefault with ids that are not strings or not accounts throw and change nothing', () => {
    const { store, channels, audits } = setup()
    channels.saveAccount(null, form())
    const before = file()
    for (const id of [undefined, null, 5, {}, ['id-1'], 'nope', '__proto__', 'company:c1']) {
      expect(() => channels.setPassword(id, PW_A)).toThrow()
      expect(() => channels.removeAccount(id)).toThrow()
      expect(() => channels.setDefault(id)).toThrow()
    }
    expect(() => channels.setPassword('id-1', 42)).toThrow()
    expect(file()).toBe(before)
    expect(store.get().mailSecrets).toEqual({})
    expect(audits).toHaveLength(1)
  })

  it('AC-7.4 (049) the audit trail holds ids and key names only, through add, edit, password, default and remove', () => {
    const { channels, audits } = setup()
    const first = channels.saveAccount(null, form({ label: 'PrivateLabel', address: 'private-addr@example.com' }))
    if (!first.ok) throw new Error('setup')
    channels.saveAccount(first.id, form({ label: 'PrivateLabel2', address: 'private-addr2@example.com' }))
    channels.setPassword(first.id, PW_A)
    channels.setPassword(first.id, '')
    channels.setDefault(first.id)
    channels.removeAccount(first.id)
    const trail = JSON.stringify(audits)
    for (const leak of ['PrivateLabel', 'private-addr', PW_A]) expect(trail).not.toContain(leak)
    expect(audits.map((a) => (a as { action: string }).action)).toEqual(['settings.update', 'settings.update', 'secret.set', 'secret.clear', 'settings.update', 'settings.update'])
  })

  it('AC-1.6 (049) a removed id is never handed out again and its password goes with it', () => {
    const { store, channels } = setup()
    const first = channels.saveAccount(null, form())
    if (!first.ok) throw new Error('setup')
    channels.setPassword(first.id, PW_A)
    channels.removeAccount(first.id)
    const second = channels.saveAccount(null, form({ label: 'Other' }))
    expect(second).toMatchObject({ ok: true })
    expect(second.ok && second.id).not.toBe(first.id)
    expect(store.get().mailSecrets).toEqual({})
    expect(file()).not.toContain('enc:')
  })

  it('AC-1.3 (049) a refused label (blank, too long, taken) saves nothing and does not touch the audit', () => {
    const { store, channels, audits } = setup()
    channels.saveAccount(null, form())
    const before = file()
    for (const label of ['', '   ', 'x'.repeat(41), ' work ']) expect(channels.saveAccount(null, form({ label }))).toMatchObject({ ok: false })
    for (const bad of [form({ imapPort: 0 }), form({ smtpPort: 70_000 }), form({ imapPort: 99.5 }), form({ imapPort: '993' }), form({ address: 5 }), null, 'x', []]) expect(() => channels.saveAccount(null, bad)).toThrow()
    expect(() => channels.saveAccount(7, form())).toThrow()
    expect(file()).toBe(before)
    expect(store.get().mailAccounts).toHaveLength(1)
    expect(audits).toHaveLength(1)
  })

  // M2: "missing its address, a host or a password" makes an account incomplete, but whitespace counts as present.
  it('AC-1.3 (049) M2 an account whose address and hosts are only spaces is incomplete and no mail tool is offered for it', () => {
    const { store, channels } = setup()
    const saved = channels.saveAccount(null, form({ address: '   ', imapHost: ' ', smtpHost: '\t' }))
    if (!saved.ok) throw new Error('setup')
    channels.setPassword(saved.id, PW_A)
    expect(emailConfigured(store.get())).toBe(false)
  })
})
