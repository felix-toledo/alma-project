import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MailSource } from '../src/coordinator/initiative/sources'
import { InitiativeStore } from '../src/coordinator/initiative/store'
import { ToolError } from '../src/coordinator/tools/types'
import { defaultSettings } from '../src/shared/defaults'
import type { MailAccount } from '../src/shared/mail/accounts'
import { personalView } from '../src/shared/mail/view'

const HOUR = 3_600_000
const acct = (id: string, label: string): MailAccount => ({ id, label, address: `${id}-private@example.com`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 })
const noon = new Date(2026, 10, 10, 12, 0, 0)

function rig(over: { accounts?: MailAccount[]; secrets?: Record<string, string>; fail?: Record<string, Error>; now?: Date } = {}) {
  const clock = { now: over.now ?? noon }
  const logs: string[] = []
  const listed: { id: string; since: number }[] = []
  const accounts = over.accounts ?? [acct('a', 'Work'), acct('b', 'Home')]
  const secrets = over.secrets ?? Object.fromEntries(accounts.map((a) => [a.id, 'pw']))
  const store = new InitiativeStore(join(mkdtempSync(join(tmpdir(), 'alma-mail-source-')), 'state.json'), (line) => logs.push(line))
  const initiatives = { ...defaultSettings().initiatives, enabled: true, sources: { ...defaultSettings().initiatives.sources, mail: true } }
  const current = { accounts, secrets }
  const source = new MailSource({
    settings: () => ({ ...defaultSettings(), initiatives }),
    now: () => clock.now,
    focus: () => 'unknown',
    view: () => personalView({ mailAccounts: current.accounts, mailDefaultId: current.accounts[0]?.id ?? '', mailSecrets: current.secrets }),
    online: async () => true,
    list: async (account, since) => {
      listed.push({ id: account.id, since })
      const failure = over.fail?.[account.id]
      if (failure) throw failure
      return [{ from: 'ana@example.com', subject: `SECRET-SUBJECT-${account.id}`, date: clock.now.getTime() - 60_000 }]
    },
    store,
    log: (line) => logs.push(line)
  })
  return { source, store, logs, listed, clock, current }
}

describe('the mail source over accounts (spec 049)', () => {
  it('AC-5.1 lists headers per account since its own last check, tagged, as untrusted data', async () => {
    const r = rig()
    await r.source.tick()
    expect(r.listed.map((l) => l.id)).toEqual(['a', 'b'])
    expect(r.listed.every((l) => l.since === noon.getTime() - 3 * HOUR)).toBe(true)
    const held = r.source.headers()
    expect(held.map((h) => h.account)).toEqual(['Work', 'Home'])
    // an account that was never tried keeps looking back; the next check reads from each one's own last success
    r.clock.now = new Date(noon.getTime() + 3 * HOUR)
    await r.source.tick()
    expect(r.listed.slice(2).map((l) => l.since)).toEqual([noon.getTime(), noon.getTime()])
  })

  it('AC-5.1 an incomplete account is not read', async () => {
    const r = rig({ secrets: { a: 'pw', b: '' } })
    await r.source.tick()
    expect(r.listed.map((l) => l.id)).toEqual(['a'])
  })

  it('AC-5.2 a failing account is retried at the next check and the others are listed', async () => {
    const r = rig({ fail: { a: new ToolError('tool.email.authRejected', { error: 'x', account: 'Work' }) } })
    await r.source.tick()
    expect(r.source.headers().map((h) => h.account)).toEqual(['Home'])
    expect(r.source.status()).toMatchObject({ blockedBy: 'login' })
    // its marker did not move, so the next check asks from the same point
    r.clock.now = new Date(noon.getTime() + 3 * HOUR)
    await r.source.tick()
    const again = r.listed.filter((l) => l.id === 'a')
    expect(again[1].since).toBe(again[0].since)
  })

  it('AC-5.3 a new account looks back one interval and a removed one loses its marker', async () => {
    const r = rig()
    await r.source.tick()
    expect(Object.keys(r.store.state.mail.accounts).sort()).toEqual(['a', 'b'])
    r.current.accounts = [acct('a', 'Work'), acct('c', 'New')]
    r.current.secrets = { a: 'pw', c: 'pw' }
    r.clock.now = new Date(noon.getTime() + 3 * HOUR)
    await r.source.tick()
    expect(Object.keys(r.store.state.mail.accounts).sort()).toEqual(['a', 'c'])
    const fresh = r.listed.filter((l) => l.id === 'c')
    expect(fresh[0].since).toBe(r.clock.now.getTime() - 3 * HOUR)
  })

  it('AC-5.3 the marker of the single old mailbox moves to the default account', async () => {
    const r = rig({ accounts: [acct('a', 'Work')] })
    r.store.update((s) => ({ ...s, mail: { ...s.mail, lastOkAt: noon.getTime() - HOUR } }))
    await r.source.tick()
    expect(r.listed[0].since).toBe(noon.getTime() - HOUR)
  })

  it('AC-5.6 logs and state carry counters and ids, never an address, label or subject', async () => {
    const r = rig({ fail: { b: new Error('boom private'), a: new ToolError('tool.email.authRejected', { error: 'PW-HINT', account: 'Work' }) } })
    await r.source.tick()
    const everything = `${r.logs.join('\n')}${JSON.stringify(r.store.state)}`
    for (const secret of ['private@example.com', 'Work', 'Home', 'SECRET-SUBJECT', 'PW-HINT', 'boom']) expect(everything).not.toContain(secret)
  })
})
