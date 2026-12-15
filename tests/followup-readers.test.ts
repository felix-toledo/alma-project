import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings } from '../src/shared/defaults'
import { searchWeb } from '../src/coordinator/followup/readers'
import { mailBody, mailHeadersSince, mailRepliesSince } from '../src/coordinator/tools/email'
import { ToolError } from '../src/coordinator/tools/types'
import { webSearchTool } from '../src/coordinator/tools/web'
import type { Settings } from '../src/shared/types'
import { personalView } from '../src/shared/mail/view'

// A fake mailbox: the library is replaced, so nothing here touches a network.
const mailbox = vi.hoisted(() => ({
  fail: null as null | Error,
  searched: [] as unknown[],
  fetched: [] as unknown[],
  messages: [] as { uid: number; internalDate: Date; envelope: { subject?: string; from: { name?: string; address: string }[] }; source?: Buffer }[],
  sent: 0
}))
vi.mock('imapflow', () => ({
  ImapFlow: class {
    // The real client is an EventEmitter: the gateway listens for 'error' (spec 056 AC-4.1).
    on() {
      return this
    }
    async connect() {
      if (mailbox.fail) throw mailbox.fail
    }
    async list() {
      return []
    }
    async getMailboxLock() {
      return { release() {} }
    }
    async search(criteria: unknown) {
      mailbox.searched.push(criteria)
      return mailbox.messages.map((m) => m.uid)
    }
    async *fetch(_range: unknown, query: unknown) {
      mailbox.fetched.push(query)
      for (const message of mailbox.messages) yield message
    }
    async fetchOne(uid: string) {
      return mailbox.messages.find((m) => String(m.uid) === uid)
    }
    async logout() {}
    close() {}
  }
}))

const configured = (): Settings => {
  const settings = defaultSettings()
  return { ...settings, mailAccounts: [{ id: 'a', label: 'me@example.com', address: 'me@example.com', imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 }], mailDefaultId: 'a', mailSecrets: { a: 'pw' } }
}

const account = () => personalView(configured()).accounts[0]

beforeEach(() => {
  mailbox.fail = null
  mailbox.searched = []
  mailbox.fetched = []
  mailbox.messages = []
})

describe('follow-up mail reads (spec 035 T35)', () => {
  it('AC-8.4 (035) mailRepliesSince lists headers from one address since a time', async () => {
    mailbox.messages = [{ uid: 7, internalDate: new Date(5_000), envelope: { from: [{ name: 'Juan', address: 'juan@example.com' }] } }]
    const found = await mailRepliesSince(account(), 'juan@example.com', 1_000)
    expect(found).toEqual([{ uid: 7, date: 5_000, from: 'Juan <juan@example.com>' }])
    // The search is for that one sender, since a date: nothing else is asked of the mailbox.
    expect(mailbox.searched[0]).toMatchObject({ from: 'juan@example.com', since: new Date(1_000) })
  })

  it('AC-8.4 (035) mailBody reads one message and says so when it is gone', async () => {
    mailbox.messages = [{ uid: 7, internalDate: new Date(5_000), envelope: { from: [] }, source: Buffer.from('From: juan@example.com\r\nSubject: Re: match\r\n\r\nYes, I will watch it.') }]
    expect(await mailBody(account(), 7)).toContain('Yes, I will watch it.')
    await expect(mailBody(account(), 8)).rejects.toThrow(/did not find/i)
  })

  it('AC-8.12 (035) the read helpers send nothing and failures keep the tool.email errors', async () => {
    mailbox.fail = Object.assign(new Error('Invalid credentials'), { responseText: '535 auth failed' })
    await expect(mailRepliesSince(account(), 'a@b.com', 0)).rejects.toThrow(/rejected|auth|credentials/i)
    mailbox.fail = new Error('ECONNREFUSED')
    await expect(mailRepliesSince(account(), 'a@b.com', 0)).rejects.toThrow(/connect/i)
  })
})

describe('follow-up web reader (spec 035 T34)', () => {
  const ask = () => searchWeb({ settings: configured() }, 'tickets for the match', 'en', new AbortController().signal)

  it('AC-8.4 (035) searchWeb returns outcome results, none or blocked', async () => {
    const run = vi.spyOn(webSearchTool, 'run')
    run.mockImplementationOnce(async (_input, ctx) => {
      ctx.reportText?.({ key: 'tool.web.results', params: { query: 'q', data: '' } })
      return ['Web results for q:', '1. Title A', '   https://a.example/1', '   snippet', '2. Title B', '   https://b.example/2', 'Results from Bing.'].join(String.fromCharCode(10))
    })
    expect(await ask()).toMatchObject({ outcome: 'results', urls: ['https://a.example/1', 'https://b.example/2'] })
    run.mockImplementationOnce(async (_input, ctx) => {
      ctx.reportText?.({ key: 'tool.web.noResults', params: { query: 'q' } })
      return 'No results for q.'
    })
    expect(await ask()).toMatchObject({ outcome: 'none', urls: [] })
    // Every engine resting or failing is blocked, which is not "no change" (AC-8.8).
    run.mockImplementationOnce(async () => {
      throw new ToolError('tool.web.allFailed', { tried: 'Bing: blocked' })
    })
    expect(await ask()).toMatchObject({ outcome: 'blocked', urls: [] })
    // An abort is not swallowed as a block.
    const controller = new AbortController()
    controller.abort()
    run.mockImplementationOnce(async () => {
      throw new DOMException('aborted', 'AbortError')
    })
    await expect(searchWeb({ settings: configured() }, 'q', 'en', controller.signal)).rejects.toThrow()
    run.mockRestore()
  })
})

describe('mail headers for the heartbeat (spec 035 T61)', () => {
  it('AC-2.7 (035) lists headers since the last check: sender, subject, date, never a body', async () => {
    mailbox.messages = [{ uid: 9, internalDate: new Date(7_000), envelope: { subject: 'Invoice due', from: [{ name: 'Ana', address: 'ana@example.com' }] }, source: Buffer.from(['Subject: Invoice due', '', 'SECRET BODY'].join(String.fromCharCode(10))) }]
    const headers = await mailHeadersSince(account(), 1_000)
    expect(headers).toEqual([{ from: 'Ana <ana@example.com>', subject: 'Invoice due', date: 7_000 }])
    expect(mailbox.searched[0]).toMatchObject({ since: new Date(1_000) })
    // Only the envelope and the date are asked of the mailbox; the message source is never fetched.
    expect(mailbox.fetched[0]).toEqual({ envelope: true, internalDate: true })
    expect(JSON.stringify(headers)).not.toContain('SECRET BODY')
  })

  it('AC-2.7 (035) no account or a failed login fail with the tool.email errors', async () => {
    mailbox.fail = Object.assign(new Error('Invalid credentials'), { responseText: '535 auth failed' })
    await expect(mailHeadersSince(account(), 0)).rejects.toThrow(/rejected|auth|credentials/i)
  })
})
