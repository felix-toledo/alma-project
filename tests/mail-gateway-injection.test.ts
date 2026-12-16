import { describe, expect, it } from 'vitest'
import { productionReaders } from '../src/coordinator/followup/readers'
import { mailBody, mailHeadersSince, mailRecent, mailRepliesSince, type MailGateway } from '../src/coordinator/tools/email'
import type { ResolvedAccount } from '../src/shared/mail/view'

const account = { id: 'a', label: 'Work' } as ResolvedAccount

describe('spec 049/035 the background mail paths take their gateway', () => {
  it('AC-8.4 (035) headers, replies, body and recent go through the gateway they are given and never open a connection', async () => {
    const seen: string[] = []
    const gateway = {
      headersSince: async () => (seen.push('headers'), []),
      repliesSince: async () => (seen.push('replies'), []),
      body: async () => (seen.push('body'), 'the text'),
      recent: async () => (seen.push('recent'), [{ from: 'a', subject: 's', date: 1, body: 'b' }])
    } as unknown as MailGateway
    expect(await mailHeadersSince(account, 0, gateway)).toEqual([])
    expect(await mailRepliesSince(account, 'a@b.com', 0, gateway)).toEqual([])
    expect(await mailBody(account, 1, gateway)).toBe('the text')
    expect(await mailRecent(account, 5, 300, gateway)).toHaveLength(1)
    expect(seen).toEqual(['headers', 'replies', 'body', 'recent'])
  })

  it('AC-8.12 (035) the follow-up readers can be given the mailbox they read from', async () => {
    const readers = productionReaders({ settings: () => ({}) as never, mail: { mailRepliesSince: async () => [{ uid: 1, date: 2, from: 'x' }], mailBody: async () => 'fake' } })
    expect(await readers.mailBody(account, 1)).toBe('fake')
    expect(await readers.mailRepliesSince(account, 'x', 0)).toHaveLength(1)
  })
})
