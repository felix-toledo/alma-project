import { describe, expect, it } from 'vitest'
import { emailReadTool, emailSearchTool, emailSendTool, emailTools, mailOptions, searchCriteria, sendPreview, sendThrough, testAccount, type MailGateway } from '../src/coordinator/tools/email'
import { ToolError } from '../src/coordinator/tools/types'
import type { ToolContext } from '../src/coordinator/tools/types'
import { defaultSettings } from '../src/shared/defaults'
import type { MailAccount } from '../src/shared/mail/accounts'

const PASSWORD = 'fake-app-password-123'
const account = (id: string, label: string, over: Partial<MailAccount> = {}): MailAccount => ({ id, label, address: `${label.toLowerCase()}@example.com`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465, ...over })
const MAIL = { uid: 7, from: 'Ana <ana@example.com>', to: 'me@example.com', cc: '', date: '2026-12-01 10:00', subject: 'Hola', messageId: '<m1@example.com>', attachments: '', text: 'cuerpo' }

interface Calls {
  search: string[]
  read: string[]
  send: { account: string; mail: Parameters<MailGateway['send']>[1] }[]
}

function rig(accounts: MailAccount[], opts: { defaultId?: string; passwords?: Record<string, string>; gateway?: Partial<MailGateway> } = {}) {
  const calls: Calls = { search: [], read: [], send: [] }
  const gateway: MailGateway = {
    search: async (a) => {
      calls.search.push(a.id)
      return { path: 'INBOX', total: 1, lines: [{ uid: 1, date: Date.parse('2026-12-01T10:00:00Z'), from: 'Ana <ana@example.com>', subject: `Hi ${a.label}`, unread: true }] }
    },
    read: async (a) => {
      calls.read.push(a.id)
      return MAIL
    },
    send: async (a, mail) => {
      calls.send.push({ account: a.id, mail })
      return { messageId: '<sent@example.com>' }
    },
    test: async () => undefined,
    headersSince: async () => [],
    repliesSince: async () => [],
    body: async () => '',
    recent: async () => [],
    ...opts.gateway
  }
  const passwords = opts.passwords ?? Object.fromEntries(accounts.map((a) => [a.id, PASSWORD]))
  const texts: unknown[] = []
  const ctx = {
    workspace: '',
    signal: new AbortController().signal,
    language: 'en',
    settings: { ...defaultSettings('en'), mailAccounts: accounts, mailDefaultId: opts.defaultId ?? accounts[0]?.id ?? '', mailSecrets: passwords },
    mail: gateway,
    reportText: (t: unknown) => void texts.push(t)
  } as unknown as ToolContext
  return { ctx, calls, texts }
}

describe('mail tools over accounts (spec 049)', () => {
  it('AC-3.1 one account behaves as before and tags the label', async () => {
    const { ctx, calls } = rig([account('a', 'Work')])
    const found = await emailSearchTool.run({}, ctx)
    expect(calls.search).toEqual(['a'])
    expect(found).toContain('Work')
    expect(found).toContain('uid 1')
    expect(found).toContain('Hi Work')
    const read = await emailReadTool.run({ uid: 7 }, ctx)
    expect(calls.read).toEqual(['a'])
    expect(read).toContain('Work')
    expect(read).toContain('Subject: Hola')
  })

  it('AC-4.1 one account sends as before', async () => {
    const { ctx, calls } = rig([account('a', 'Work')])
    const out = await emailSendTool.run({ to: 'x@y.z', subject: 's', body: 'b' }, ctx)
    expect(calls.send).toEqual([{ account: 'a', mail: { to: 'x@y.z', cc: undefined, subject: 's', body: 'b', inReplyTo: undefined } }])
    expect(out).toContain('x@y.z')
  })
})

const Work = account('a', 'Work')
const Home = account('b', 'Home', { address: 'home@gmail.com', imapHost: 'imap.gmail.com', smtpHost: 'smtp.gmail.com' })
const err = (run: () => Promise<unknown>): Promise<Error> => run().then(() => new Error('did not throw'), (e: Error) => e)

describe('email_search over several accounts', () => {
  it('AC-3.2 searches every complete account', async () => {
    const dates: Record<string, number> = { a: Date.parse('2026-12-01T10:00:00Z'), b: Date.parse('2026-12-02T10:00:00Z') }
    const { ctx, calls } = rig([Work, Home], {
      gateway: { search: async (a) => ({ path: 'INBOX', total: 1, lines: [{ uid: 1, date: dates[a.id], from: 'x', subject: `s-${a.label}`, unread: false }] }) }
    })
    const out = await emailSearchTool.run({}, ctx)
    expect(calls.search).toEqual([])
    expect(out.indexOf('s-Home')).toBeLessThan(out.indexOf('s-Work'))
    expect(out).toContain('[Home]')
    expect(out).toContain('[Work]')
    const one = await emailSearchTool.run({ limit: 1 }, ctx)
    expect(one).toContain('s-Home')
    expect(one).not.toContain('s-Work')
  })

  it('AC-3.3 searches only the named account', async () => {
    const { ctx, calls } = rig([Work, Home])
    await emailSearchTool.run({ account: ' home ' }, ctx)
    expect(calls.search).toEqual(['b'])
    await emailSearchTool.run({ account: 'WORK@example.com' }, ctx)
    expect(calls.search).toEqual(['b', 'a'])
  })

  it('AC-3.4 one failing account is reported and the others still answer', async () => {
    const { ctx } = rig([Work, Home], {
      gateway: {
        search: async (a) => {
          if (a.id === 'a') throw new ToolError('tool.email.authRejected', { error: `535 bad ${PASSWORD}`, account: a.label })
          return { path: 'INBOX', total: 1, lines: [{ uid: 1, date: 1, from: 'x', subject: 'still here', unread: false }] }
        }
      }
    })
    const out = await emailSearchTool.run({}, ctx)
    expect(out).toContain('still here')
    expect(out).toContain('Work')
    expect(out).toContain('rejected')
    expect(out).not.toContain(PASSWORD)
  })

  it('AC-3.4 every account failing fails the call, with no password in it', async () => {
    const { ctx } = rig([Work, Home], { gateway: { search: async (a) => Promise.reject(new Error(`boom ${PASSWORD} ${a.label}`)) } })
    const e = await err(() => emailSearchTool.run({}, ctx))
    expect(e.message).toContain('Work')
    expect(e.message).toContain('Home')
    expect(e.message).not.toContain(PASSWORD)
  })

  it('AC-3.7 each account is searched in its own way', () => {
    const q = { query: 'from:juan', unreadOnly: true, sinceDays: 2, limit: 15 }
    expect(searchCriteria('imap.gmail.com', q, 0)).toMatchObject({ gmraw: 'from:juan', seen: false })
    const other = searchCriteria('imap.example.com', q, 0)
    expect(other).toMatchObject({ or: [{ subject: 'from:juan' }, { from: 'from:juan' }, { body: 'from:juan' }], seen: false })
    expect(other).not.toHaveProperty('gmraw')
    expect(searchCriteria('imap.example.com', { limit: 15 }, 0)).toEqual({ all: true })
  })

  it("AC-3.7 a folder one account lacks is that account's line and does not hide the others", async () => {
    const { ctx } = rig([Work, Home], {
      gateway: {
        search: async (a) => {
          if (a.id === 'a') throw new ToolError('tool.email.noFolder', { path: 'Facturas', account: a.label })
          return { path: 'Facturas', total: 1, lines: [{ uid: 1, date: 1, from: 'x', subject: 'found it', unread: false }] }
        }
      }
    })
    const out = await emailSearchTool.run({ folder: 'Facturas' }, ctx)
    expect(out).toContain('found it')
    expect(out).toContain('Facturas')
    expect(out).toContain('Work')
  })

  it('AC-3.9 incomplete accounts are skipped without being failures', async () => {
    const { ctx, calls } = rig([Work, Home], { passwords: { a: PASSWORD } })
    const out = await emailSearchTool.run({}, ctx)
    expect(calls.search).toEqual(['a'])
    expect(out).toContain('Hi Work')
    expect(out).not.toContain('Home')
  })

  it('AC-3.8 fails not-configured when the last account goes mid-run', async () => {
    const { ctx, calls } = rig([])
    for (const run of [() => emailSearchTool.run({}, ctx), () => emailReadTool.run({ uid: 1 }, ctx), () => emailSendTool.run({ to: 'a@b.c', subject: 's', body: 'b' }, ctx)]) {
      const e = await err(run)
      expect(e.message).toBe('Email is not set up: enter the mailbox and the app password in Settings → Mail.')
    }
    expect(calls).toEqual({ search: [], read: [], send: [] })
  })
})

describe('email_read over several accounts', () => {
  it('AC-3.5 read fails with the labels when several accounts and none named', async () => {
    const { ctx, calls } = rig([Work, Home])
    const e = await err(() => emailReadTool.run({ uid: 3 }, ctx))
    expect(e.message).toContain('Work')
    expect(e.message).toContain('Home')
    expect(calls.read).toEqual([])
    expect(await emailReadTool.run({ uid: 3, account: 'home' }, ctx)).toContain('Home')
    expect(calls.read).toEqual(['b'])
  })

  it('AC-3.6 an unknown or incomplete account lists the usable labels before connecting', async () => {
    const { ctx, calls } = rig([Work, Home], { passwords: { a: PASSWORD } })
    for (const account of ['nope', 'Home']) {
      const e = await err(() => emailReadTool.run({ uid: 3, account }, ctx))
      expect(e.message).toContain('Work')
    }
    expect(calls.read).toEqual([])
  })
})

describe('email_send over accounts', () => {
  const input = { to: 'x@y.z', subject: 's', body: 'b' }

  it('AC-4.2 no account uses the default account', async () => {
    const { ctx, calls } = rig([Work, Home], { defaultId: 'b' })
    await emailSendTool.run(input, ctx)
    expect(calls.send.map((s) => s.account)).toEqual(['b'])
  })

  it("AC-4.3 sends through the named account's server and password", async () => {
    const { ctx, calls } = rig([Work, Home])
    await emailSendTool.run({ ...input, account: 'Home' }, ctx)
    expect(calls.send.map((s) => s.account)).toEqual(['b'])
    expect(mailOptions(Home, input).from).toBe('home@gmail.com')
  })

  it('AC-4.4 the approval preview starts with From label and address', async () => {
    const { ctx } = rig([Work, Home])
    const note = (await emailSendTool.preview!({ ...input, account: 'home' }, ctx))?.note
    expect(note?.startsWith('From: Home <home@gmail.com>\nTo: x@y.z')).toBe(true)
    const es = (await emailSendTool.preview!({ ...input }, { ...ctx, language: 'es' }))?.note
    expect(es?.startsWith('De: Work <work@example.com>\nPara:')).toBe(true)
    expect(sendPreview(Home, 'en', input)).toContain('From: Home <home@gmail.com>')
  })

  it('AC-4.5 a reply without an account fails when several exist, and no card is shown', async () => {
    const { ctx, calls } = rig([Work, Home])
    const e = await err(() => emailSendTool.validate!({ ...input, in_reply_to: '<m@x>' }, ctx))
    expect(e.message).toContain('Work')
    expect(calls.send).toEqual([])
    await expect(emailSendTool.validate!({ ...input, in_reply_to: '<m@x>', account: 'work' }, ctx)).resolves.toBeUndefined()
  })

  it('AC-4.5 headers carry In-Reply-To and References', () => {
    expect(mailOptions(Work, { ...input, inReplyTo: '<m@x>' })).toMatchObject({ inReplyTo: '<m@x>', references: '<m@x>' })
    expect(mailOptions(Work, input)).not.toHaveProperty('inReplyTo')
  })

  it('AC-4.6 an unknown or incomplete send account fails before the card', async () => {
    const { ctx } = rig([Work, Home], { passwords: { a: PASSWORD } })
    for (const account of ['nope', 'home']) {
      const e = await err(() => emailSendTool.validate!({ ...input, account }, ctx))
      expect(e.message).toContain('Work')
    }
  })

  it('AC-4.7 email_send keeps risk publish and the searches stay read', () => {
    expect(emailSendTool.risk).toBe('publish')
    expect(emailSearchTool.risk).toBe('read')
    expect(emailReadTool.risk).toBe('read')
    expect(emailTools).toHaveLength(3)
  })

  it('AC-4.8 a rejected send names the account label and closes the transport', async () => {
    let closed = 0
    const transport = { sendMail: async () => Promise.reject(Object.assign(new Error('535 auth failed'), { responseText: `535 bad ${PASSWORD}` })), close: () => void closed++ }
    const e = await err(() => sendThrough(transport as never, { ...Work, password: PASSWORD }, input))
    expect(closed).toBe(1)
    expect(e.message).toContain('Work')
    expect(e.message).not.toContain(PASSWORD)
  })

  it('AC-7.3 a planted password appears nowhere: send and read failures', async () => {
    const boom = async (): Promise<never> => Promise.reject(new Error(`login ${PASSWORD} failed`))
    const { ctx } = rig([Work], { gateway: { send: boom, read: boom } })
    for (const run of [() => emailSendTool.run(input, ctx), () => emailReadTool.run({ uid: 1 }, ctx)]) {
      const e = await err(run)
      expect(e.message).not.toContain(PASSWORD)
    }
  })
})

describe('testing one account', () => {
  const view = { accounts: [{ ...Work, password: PASSWORD }, { ...Home, password: PASSWORD }], defaultId: 'a' }

  it('AC-1.7 tests only the chosen account and reports login, connect or ok', async () => {
    const tested: string[] = []
    const okGateway = { test: async (a: { id: string }) => void tested.push(a.id) } as unknown as MailGateway
    const ok = await testAccount(view, 'b', 'en', okGateway)
    expect(ok).toMatchObject({ ok: true, kind: 'ok' })
    expect(ok.text).toContain('home@gmail.com')
    expect(tested).toEqual(['b'])
    const failing = (error: Error): MailGateway => ({ test: async () => Promise.reject(error) }) as unknown as MailGateway
    expect(await testAccount(view, 'a', 'en', failing(new ToolError('tool.email.authRejected', { error: '535', account: 'Work' })))).toMatchObject({ ok: false, kind: 'login' })
    expect(await testAccount(view, 'a', 'en', failing(new ToolError('tool.email.cannotConnect', { error: 'ENOTFOUND', account: 'Work' })))).toMatchObject({ ok: false, kind: 'connect' })
    expect(await testAccount(view, 'zzz', 'en', okGateway)).toMatchObject({ ok: false })
  })

  it('AC-8.7 the test answer carries a kind and never the password', async () => {
    const answer = await testAccount(view, 'a', 'es', { test: async () => Promise.reject(new Error(`ECONNRESET ${PASSWORD}`)) } as unknown as MailGateway)
    expect(answer.kind).toBe('connect')
    expect(JSON.stringify(answer)).not.toContain(PASSWORD)
  })
})
