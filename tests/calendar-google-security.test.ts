import { describe, expect, it, vi } from 'vitest'
import { formatListResult } from '../src/shared/calendar/format'
import { ACCESS, GOOGLE_CLIENT_ID, GOOGLE_SECRET, REFRESH } from './support/google-fake'
import { googleServiceHarness } from './support/google-harness'

const SECRETS = [GOOGLE_SECRET, REFRESH, ACCESS]
const RANGE = { from: new Date('2026-03-10T00:00:00Z'), to: new Date('2026-03-12T00:00:00Z') }

describe('Google secrets stay where they belong (spec 053 AC-6.2)', () => {
  it('AC-6.2 (053) planted tokens and the client secret appear in no tool result, status, error, log, audit, thread, prompt or window payload', async () => {
    const logs: string[] = []
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void logs.push(args.map(String).join(' ')))
    const h = googleServiceHarness()
    const out: string[] = []
    const account = await h.signIn()
    h.fake.events.set('ana@example.com', [{ id: 'e', summary: 'A', start: { dateTime: '2026-03-10T09:00:00+01:00' }, end: { dateTime: '2026-03-10T10:00:00+01:00' } }])
    const collect = async (): Promise<void> => {
      const result = await h.service.eventsBetween(RANGE)
      out.push(JSON.stringify(result), formatListResult(result, RANGE, 'Europe/Berlin').text, JSON.stringify(h.service.list()), JSON.stringify(h.settings), JSON.stringify(h.audits))
    }
    await collect()
    for (const token of ['invalid_grant', 'invalid_client', '500', 'offline'] as const) {
      h.clock.now += 2 * 3600_000
      h.fake.mode.token = token
      await collect()
      out.push(JSON.stringify(await h.accounts.refreshList(account.id)), JSON.stringify(await h.accounts.connect('edit', account.id)))
    }
    h.fake.mode.token = undefined
    for (const mode of ['401', '403', '500', 'offline'] as const) {
      h.fake.mode.api = mode
      h.clock.now += 2 * 3600_000
      await collect()
      out.push(JSON.stringify(await h.accounts.refreshList(account.id)))
      await h.api.listCalendars(ACCESS).catch((error: Error) => out.push(error.message, String(error.stack)))
    }
    h.fake.mode.api = undefined
    out.push(JSON.stringify(await h.accounts.disconnect(account.id)), JSON.stringify(h.audits), ...logs)
    vi.restoreAllMocks()
    for (const text of out) for (const secret of SECRETS) expect(text).not.toContain(secret)
    // the id is not a secret but it is not needed in any audit line either
    expect(JSON.stringify(h.audits)).not.toContain(GOOGLE_CLIENT_ID)
  })

  it('AC-2.5 (053) the view carries only label, color, kind, enabled, status, readOnly and the account address', async () => {
    const h = googleServiceHarness()
    await h.signIn()
    const view = h.service.list()[0]
    expect(Object.keys(view).sort()).toEqual(['account', 'accountAddress', 'color', 'enabled', 'id', 'kind', 'label', 'readOnly', 'remoteId', 'status'])
    expect(view.accountAddress).toBe('ana@example.com')
    expect(JSON.stringify(view)).not.toMatch(/SENTINEL/)
  })

  it('AC-4.4 (053) no audit line holds an event title, a location or an address of a calendar', async () => {
    const h = googleServiceHarness()
    await h.signIn()
    expect(h.audits.length).toBeGreaterThan(0)
    for (const line of h.audits.map((a) => JSON.stringify(a))) expect(line).not.toMatch(/SENTINEL|REFRESH/)
  })
})
