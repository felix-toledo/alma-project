import { describe, expect, it } from 'vitest'
import { tokenSlot } from '../src/coordinator/calendar/google/auth'
import { googleHarness } from './support/google-harness'
import { GOOGLE_CLIENT_ID, GOOGLE_SECRET, REFRESH } from './support/google-fake'

describe('the Google client (spec 053 group 1)', () => {
  it('AC-1.4 (053) client id and secret are validated, stored sealed and the secret is masked toward the window', async () => {
    const h = googleHarness()
    expect(await h.accounts.saveClient('nope', GOOGLE_SECRET)).toEqual({ ok: false, error: 'malformed-id' })
    expect(await h.accounts.saveClient(GOOGLE_CLIENT_ID, '   ')).toEqual({ ok: false, error: 'empty-secret' })
    expect(h.settings.google.clientId).toBe('')
    expect(h.host.slots.size).toBe(0)
    expect(await h.accounts.saveClient(` ${GOOGLE_CLIENT_ID} `, ` ${GOOGLE_SECRET} `)).toEqual({ ok: true })
    // the id is settings data; the secret is only in the sealed store and never in the settings the window gets
    expect(h.settings.google.clientId).toBe(GOOGLE_CLIENT_ID)
    expect(JSON.stringify(h.settings)).not.toContain(GOOGLE_SECRET)
    expect([...h.host.slots.values()].some((v) => v.includes(GOOGLE_SECRET))).toBe(true)
    h.persistent.value = false
    expect(await h.accounts.saveClient(GOOGLE_CLIENT_ID, GOOGLE_SECRET)).toEqual({ ok: true, sessionOnly: true })
  })

  it('AC-1.5 (053) a saved client skips the guide and replacing it keeps the old secret until the new pair is saved', async () => {
    const h = googleHarness()
    expect(await h.auth.hasClient()).toBe(false)
    await h.accounts.saveClient(GOOGLE_CLIENT_ID, 'OLD-SECRET')
    expect(await h.auth.hasClient()).toBe(true)
    const before = [...h.host.slots.entries()]
    expect(await h.accounts.saveClient('broken', 'NEW-SECRET')).toMatchObject({ ok: false })
    expect([...h.host.slots.entries()]).toEqual(before)
    expect(h.settings.google.clientId).toBe(GOOGLE_CLIENT_ID)
    await h.accounts.saveClient('456-def.apps.googleusercontent.com', 'NEW-SECRET')
    expect([...h.host.slots.values()].join('')).toContain('NEW-SECRET')
    expect([...h.host.slots.values()].join('')).not.toContain('OLD-SECRET')
  })
})

describe('signing in (spec 053 group 2)', () => {
  it('AC-2.1 (053) connect lists every calendar, pre-selects only the primary and stores the tokens sealed', async () => {
    const h = googleHarness()
    h.fake.calendars.push({ id: 'team@group.calendar.google.com', summary: 'Team', accessRole: 'reader' }, { id: 'es.ar#holiday@group.v.calendar.google.com', summary: 'Holidays', accessRole: 'reader' })
    await h.accounts.saveClient(GOOGLE_CLIENT_ID, GOOGLE_SECRET)
    const reply = await h.accounts.connect('read')
    expect(reply).toMatchObject({ ok: true, account: { address: 'ana@example.com', access: 'read' } })
    if (!reply.ok) return
    expect(reply.calendars.map((c) => [c.name, c.primary, c.readOnly])).toEqual([['ana@example.com', true, false], ['Team', false, true], ['Holidays', false, true]])
    expect(h.settings.google.accounts).toEqual([reply.account])
    // nothing is enabled until the person ticks: the connect step only lists
    expect(h.settings.list).toEqual([])
    expect(h.host.slots.get(tokenSlot('ana@example.com'))).toContain(REFRESH)
    await h.accounts.choose(reply.account.id, [{ remoteId: 'ana@example.com', label: 'Me' }, { remoteId: 'team@group.calendar.google.com' }])
    expect(h.settings.list.map((e) => [e.label, e.enabled, e.readOnly, e.kind, e.remoteId])).toEqual([['Me', true, true, 'google', 'ana@example.com'], ['Team', true, true, 'google', 'team@group.calendar.google.com']])
    expect(JSON.stringify(h.settings)).not.toMatch(/SENTINEL/)
    expect(h.fake.calls.some((c) => c.includes('gmail'))).toBe(false)
  })

  it('AC-2.2 (053) denied, closed, timed out and port busy save nothing and leave the previous account as it was', async () => {
    for (const reason of ['denied', 'cancelled', 'timed-out'] as const) {
      const h = googleHarness({ authorize: async () => ({ ok: false, reason }) })
      await h.accounts.saveClient(GOOGLE_CLIENT_ID, GOOGLE_SECRET)
      expect(await h.accounts.connect('read'), reason).toEqual({ ok: false, error: reason })
      expect(h.settings.google.accounts).toEqual([])
      expect([...h.host.slots.keys()].filter((k) => k.startsWith('google:'))).toEqual([])
    }
    const busy = googleHarness()
    busy.host.listen = async () => ({ ok: false, reason: 'port-busy' })
    await busy.accounts.saveClient(GOOGLE_CLIENT_ID, GOOGLE_SECRET)
    expect(await busy.accounts.connect('read')).toEqual({ ok: false, error: 'port-busy' })
    // an abandoned second sign-in leaves the first account untouched
    const h = googleHarness()
    const account = await h.signIn('read')
    const slots = [...h.host.slots.entries()]
    h.host.authorize = async () => ({ ok: false, reason: 'denied' })
    await h.accounts.connect('edit', account.id)
    expect(h.settings.google.accounts).toEqual([account])
    expect([...h.host.slots.entries()]).toEqual(slots)
  })

  it('BR-5 (053) no refresh failure and no tool starts a sign-in', async () => {
    const h = googleHarness()
    const account = await h.signIn()
    h.clock.now += 2 * 3600_000
    h.fake.mode.token = 'invalid_grant'
    const before = h.host.calls.filter((c) => c === 'authorize').length
    expect(await h.auth.accessToken(account)).toEqual({ ok: false, reason: 'invalid_grant' })
    expect(h.host.calls.filter((c) => c === 'authorize').length).toBe(before)
    expect(h.host.calls.filter((c) => c === 'listen').length).toBe(1)
  })

  it('AC-2.3 (053) the same account twice is refused as a duplicate and the ceiling counts every enabled calendar', async () => {
    const h = googleHarness()
    await h.signIn()
    expect(await h.accounts.connect('read')).toEqual({ ok: false, error: 'duplicate' })
    const full = googleHarness()
    full.settings = { ...full.settings, list: Array.from({ length: 50 }, (_, i) => ({ id: `i${i}`, kind: 'ical' as const, label: `c${i}`, color: 'accent' as const, enabled: true, readOnly: true })) }
    await full.accounts.saveClient(GOOGLE_CLIENT_ID, GOOGLE_SECRET)
    const reply = await full.accounts.connect('read')
    expect(reply.ok).toBe(true)
    if (reply.ok) expect(await full.accounts.choose(reply.account.id, [{ remoteId: 'ana@example.com' }])).toEqual({ ok: false, error: 'ceiling' })
  })

  it('AC-1.6 (053) invalid_client shows the plain error and stores nothing', async () => {
    const h = googleHarness()
    await h.accounts.saveClient(GOOGLE_CLIENT_ID, GOOGLE_SECRET)
    h.fake.mode.token = 'invalid_client'
    expect(await h.accounts.connect('read')).toEqual({ ok: false, error: 'invalid-client' })
    expect(h.settings.google.accounts).toEqual([])
    expect([...h.host.slots.keys()].filter((k) => k.startsWith('google:ana'))).toEqual([])
    h.fake.mode.token = undefined
    const none = googleHarness()
    expect(await none.accounts.connect('read')).toEqual({ ok: false, error: 'no-client' })
  })

  it('AC-2.7 (053) Reconnect with editing is a click-started sign-in with the write scope and an abandoned one leaves the account read-only', async () => {
    const h = googleHarness()
    const account = await h.signIn('read')
    const urls: string[] = []
    h.host.authorize = async (input) => (urls.push(input.url), { ok: false, reason: 'cancelled' })
    await h.accounts.connect('edit', account.id)
    expect(new URL(urls[0]).searchParams.get('scope')).toContain('calendar.events')
    expect(h.settings.google.accounts[0].access).toBe('read')
    expect(h.settings.list[0].readOnly).toBe(true)
    h.host.authorize = async () => ({ ok: true, code: 'code-2' })
    expect(await h.accounts.connect('edit', account.id)).toMatchObject({ ok: true, account: { access: 'edit' } })
    expect(h.settings.google.accounts[0].access).toBe('edit')
    expect(h.settings.list[0].readOnly).toBe(false)
    // a different Google account cannot take the place of the one being reconnected
    h.fake.calendars = [{ id: 'bo@example.com', primary: true, accessRole: 'owner' }]
    expect(await h.accounts.connect('edit', account.id)).toEqual({ ok: false, error: 'wrong-account' })
  })

  it('AC-2.6 (053) refreshing the list keeps the chosen calendars and their labels', async () => {
    const h = googleHarness()
    const account = await h.signIn()
    h.accounts['deps'].saveRegistry(h.settings.list.map((e) => ({ ...e, label: 'Mine', color: 'warm' as const, enabled: false })))
    h.fake.calendars.push({ id: 'new@group.calendar.google.com', summary: 'New', accessRole: 'owner' })
    const reply = await h.accounts.refreshList(account.id)
    expect(reply).toMatchObject({ ok: true })
    if (reply.ok) expect(reply.calendars.map((c) => [c.name, c.chosen])).toEqual([['ana@example.com', true], ['New', false]])
    expect(h.settings.list.map((e) => [e.label, e.color, e.enabled])).toEqual([['Mine', 'warm', false]])
  })
})

describe('tokens (spec 053 group 3)', () => {
  it('AC-3.5 (053) ten concurrent calls with an expired token send one refresh', async () => {
    const h = googleHarness()
    const account = await h.signIn()
    h.clock.now += 2 * 3600_000
    h.fake.delay = 20
    const results = await Promise.all(Array.from({ length: 10 }, () => h.auth.accessToken(account)))
    expect(results.every((r) => r.ok)).toBe(true)
    expect(h.fake.refreshes).toBe(1)
  })

  it('AC-3.2 (053) invalid_grant drops the access token and reports invalid_grant, a 5xx keeps the tokens', async () => {
    const h = googleHarness()
    const account = await h.signIn()
    h.clock.now += 2 * 3600_000
    h.fake.mode.token = '500'
    expect(await h.auth.accessToken(account)).toEqual({ ok: false, reason: 'network' })
    expect(h.host.slots.get(tokenSlot(account.address))).toContain('accessToken')
    h.fake.mode.token = 'offline'
    expect(await h.auth.accessToken(account)).toEqual({ ok: false, reason: 'network' })
    h.fake.mode.token = 'invalid_grant'
    expect(await h.auth.accessToken(account)).toEqual({ ok: false, reason: 'invalid_grant' })
    expect(h.host.slots.get(tokenSlot(account.address))).not.toContain('accessToken')
    expect(h.host.slots.get(tokenSlot(account.address))).toContain(REFRESH)
    // a valid token is not refreshed
    h.fake.mode.token = undefined
    expect(await h.auth.accessToken(account)).toMatchObject({ ok: true })
    const refreshes = h.fake.refreshes
    expect(await h.auth.accessToken(account)).toMatchObject({ ok: true })
    expect(h.fake.refreshes).toBe(refreshes)
  })

  it('AC-3.1 (053) disconnect deletes the tokens locally, asks Google to revoke, still deletes offline and keeps the client', async () => {
    const h = googleHarness()
    const account = await h.signIn()
    expect(await h.accounts.disconnect(account.id)).toEqual({ ok: true, revoked: 'revoked' })
    expect(h.fake.calls).toContain('POST https://oauth2.googleapis.com/revoke')
    expect(h.host.slots.has(tokenSlot(account.address))).toBe(false)
    expect(h.settings.google.accounts).toEqual([])
    expect(h.settings.list).toEqual([])
    expect(h.settings.google.clientId).toBe(GOOGLE_CLIENT_ID)
    expect(await h.auth.hasClient()).toBe(true)
    const off = googleHarness()
    const second = await off.signIn()
    off.fake.mode.revoke = 'offline'
    expect(await off.accounts.disconnect(second.id)).toEqual({ ok: true, revoked: 'local-only' })
    expect(off.host.slots.has(tokenSlot(second.address))).toBe(false)
  })

  it('AC-3.3 (053) reconnecting restores labels, colors and switches', async () => {
    const h = googleHarness()
    const account = await h.signIn('read')
    h.accounts['deps'].saveRegistry(h.settings.list.map((e) => ({ ...e, label: 'Mine', color: 'warm' as const, enabled: false })))
    h.fake.mode.token = undefined
    expect(await h.accounts.connect(undefined, account.id)).toMatchObject({ ok: true })
    expect(h.settings.list.map((e) => [e.label, e.color, e.enabled])).toEqual([['Mine', 'warm', false]])
    expect(h.settled).toContain(account.id)
  })

  it('AC-6.1 (053) with no secure storage the sign-in says so and the tokens are held for the session only', async () => {
    const h = googleHarness()
    h.persistent.value = false
    await h.accounts.saveClient(GOOGLE_CLIENT_ID, GOOGLE_SECRET)
    expect(await h.accounts.connect('read')).toMatchObject({ ok: true, sessionOnly: true })
  })
})
