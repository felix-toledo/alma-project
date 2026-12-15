import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { harness, raw, SENTINEL } from './support/calendar'

const RANGE = { from: new Date('2026-03-10T00:00:00Z'), to: new Date('2026-03-11T00:00:00Z') }
const A = 'https://cal.example.com/a/secretA.ics'
const B = 'https://cal.example.com/b/secretB.ics'

describe('adding a calendar', () => {
  it('AC-1.1 (050) a valid address is checked once, saved with a default label (feed name, else host), enabled and the address sealed in the slot ical:<id>@…', async () => {
    const h = harness()
    const probe = vi.spyOn(h.probes, 'get')
    const result = await h.service.add({ address: A })
    expect(result).toEqual({ ok: true, id: 'id1' })
    expect(probe).toHaveBeenCalledTimes(1)
    expect(h.registry).toEqual([{ id: 'id1', kind: 'ical', label: 'Feed name', color: 'accent', enabled: true, readOnly: true }])
    expect([...h.slots.keys()]).toEqual(['ical:id1@feed'])
    expect(JSON.parse(h.slots.get('ical:id1@feed') ?? '')).toEqual({ address: A })
    h.probes.set(B, { ok: true })
    await h.service.add({ address: B })
    expect(h.registry[1].label).toBe('cal.example.com')
    h.probes.set('https://cal.example.com/c.ics', { ok: true, name: 'Feed' })
    await h.service.add({ address: 'https://cal.example.com/c.ics', label: '  My own  ' })
    expect(h.registry[2].label).toBe('My own')
    expect(h.audits.map((a) => a.action)).toEqual(['calendar.add', 'calendar.add', 'calendar.add'])
  })

  it('AC-1.2 (050) every failure saves nothing and the error omits the address', async () => {
    const h = harness()
    for (const [address, error] of [
      ['not a url', 'not-url'],
      ['http://cal.example.com/a.ics', 'not-https'],
      ['https://192.168.0.2/a.ics', 'private-host'],
      [`https://u:p@cal.example.com/${'SENTINELKEY123'}.ics`, 'credentials-in-url']
    ] as const) {
      expect(await h.service.add({ address })).toEqual({ ok: false, error })
    }
    for (const error of ['unreachable', 'offline', 'not-a-calendar', 'too-large'] as const) {
      h.probes.set(SENTINEL, { ok: false, error })
      expect(await h.service.add({ address: SENTINEL })).toEqual({ ok: false, error })
    }
    expect(h.registry).toEqual([])
    expect(h.slots.size).toBe(0)
    expect(JSON.stringify(h.audits)).not.toContain('SENTINELKEY123')
  })

  it('AC-6.1 (050) with no secure storage the address lives in memory and the person is told', async () => {
    const h = harness()
    h.persistent.value = false
    expect(await h.service.add({ address: A })).toEqual({ ok: true, id: 'id1', sessionOnly: true })
    expect(h.registry).toHaveLength(1)
  })

  it('AC-1.6 (050) a duplicate is refused after normalization and nothing changes', async () => {
    const h = harness()
    await h.service.add({ address: A })
    const saved = h.saved
    expect(await h.service.add({ address: 'HTTPS://CAL.example.com:443/a/secretA.ics#x' })).toEqual({ ok: false, error: 'duplicate' })
    expect(h.registry).toHaveLength(1)
    expect(h.saved).toBe(saved)
  })

  it('AC-1.7 (050) the 51st enabled calendar is refused and a disabled one does not count', async () => {
    const h = harness()
    for (let i = 0; i < 50; i++) expect((await h.service.add({ address: `https://cal.example.com/${i}.ics` })).ok).toBe(true)
    expect(await h.service.add({ address: 'https://cal.example.com/extra.ics' })).toEqual({ ok: false, error: 'ceiling' })
    h.service.update('id1', { enabled: false })
    expect((await h.service.add({ address: 'https://cal.example.com/extra.ics' })).ok).toBe(true)
    expect(h.service.update('id1', { enabled: true })).toEqual({ ok: false, error: 'ceiling' })
  })
})

describe('managing calendars', () => {
  it('AC-2.1 (050) label, color and switch persist and an empty label is refused', async () => {
    const h = harness()
    await h.service.add({ address: A })
    expect(h.service.update('id1', { label: ' Work ', color: 'danger', enabled: false })).toEqual({ ok: true })
    expect(h.registry[0]).toMatchObject({ label: 'Work', color: 'danger', enabled: false })
    expect(h.service.update('id1', { label: '   ' })).toEqual({ ok: false, error: 'label' })
    expect(h.service.update('id1', { color: 'purple' as never }).ok).toBe(true)
    expect(h.registry[0].color).toBe('danger')
    expect(h.service.update('nope', {})).toEqual({ ok: false, error: 'unknown' })
  })

  it('AC-2.2 (050) a switched-off calendar is never fetched or listed', async () => {
    const h = harness()
    await h.service.add({ address: A })
    h.service.update('id1', { enabled: false })
    const result = await h.service.eventsBetween(RANGE)
    expect(h.fetchCalls).toEqual([])
    expect(result).toMatchObject({ events: [], sources: [], calendarsConnected: 1, calendarsConsidered: 0 })
    h.service.update('id1', { enabled: true })
    expect((await h.service.eventsBetween(RANGE)).events).toHaveLength(1)
  })

  it('AC-2.3 (050) removing deletes the sealed address and the cache', async () => {
    const h = harness()
    await h.service.add({ address: A })
    await h.service.eventsBetween(RANGE)
    await h.service.remove('id1')
    expect(h.slots.size).toBe(0)
    expect(h.registry).toEqual([])
    expect(h.audits.at(-1)).toMatchObject({ action: 'calendar.remove', target: 'id1' })
    expect((await h.service.eventsBetween(RANGE)).calendarsConnected).toBe(0)
  })

  it('AC-1.5 (050) calendars are independent: removing or breaking one leaves the others', async () => {
    const h = harness()
    await h.service.add({ address: A, label: 'One' })
    await h.service.add({ address: B, label: 'Two' })
    h.answers.set(A, { ok: false, reason: 'error' })
    const broken = await h.service.eventsBetween(RANGE)
    expect(broken.failures).toEqual([{ label: 'One', reason: 'error' }])
    expect(broken.sources.map((s) => s.label)).toEqual(['Two'])
    await h.service.remove('id1')
    expect((await h.service.eventsBetween(RANGE)).events).toHaveLength(1)
    expect(h.registry.map((e) => e.label)).toEqual(['Two'])
  })

  it('AC-6.5 (050) a feed that now answers 404 or another content type shows error and replacing the address keeps label, color and switch', async () => {
    const h = harness()
    await h.service.add({ address: A, label: 'Mine' })
    h.service.update('id1', { color: 'warm' })
    h.answers.set(A, { ok: false, reason: 'error' })
    await h.service.eventsBetween(RANGE)
    expect(h.service.list()[0].status).toBe('error')
    expect(JSON.stringify(h.service.list())).not.toContain('secretA')
    expect(await h.service.replaceAddress('id1', 'https://cal.example.com/new/secretNEW.ics')).toEqual({ ok: true, id: 'id1' })
    expect(h.registry[0]).toMatchObject({ label: 'Mine', color: 'warm', enabled: true })
    expect(JSON.parse(h.slots.get('ical:id1@feed') ?? '').address).toContain('secretNEW')
    expect(h.service.list()[0].status).toBe('ok')
    // the old address is kept when the new one fails the checks
    h.probes.set(B, { ok: false, error: 'not-a-calendar' })
    expect(await h.service.replaceAddress('id1', B)).toEqual({ ok: false, error: 'not-a-calendar' })
    expect(JSON.parse(h.slots.get('ical:id1@feed') ?? '').address).toContain('secretNEW')
    expect(await h.service.replaceAddress('id1', 'http://x.example.com/a.ics')).toEqual({ ok: false, error: 'not-https' })
  })
})

describe('reading events', () => {
  it('AC-3.4 (050) a failing calendar is reported with its reason and the others still return', async () => {
    const h = harness()
    await h.service.add({ address: A, label: 'Up' })
    await h.service.add({ address: B, label: 'Down' })
    h.answers.set(B, { ok: false, reason: 'offline' })
    const result = await h.service.eventsBetween(RANGE)
    expect(result.failures).toEqual([{ label: 'Down', reason: 'offline' }])
    expect(result.events.map((e) => [e.title, e.calendar])).toEqual([['Dentist', 'Up']])
    expect(h.service.list().map((c) => c.status)).toEqual(['ok', 'offline'])
  })

  it('AC-6.3 (050) an offline calendar is retried on the next use and no timer is scheduled', async () => {
    vi.useFakeTimers()
    try {
      const h = harness()
      await h.service.add({ address: A })
      h.answers.set(A, { ok: false, reason: 'offline' })
      await h.service.eventsBetween(RANGE)
      expect(vi.getTimerCount()).toBe(0)
      h.answers.delete(A)
      const again = await h.service.eventsBetween(RANGE)
      expect(h.fetchCalls).toHaveLength(2)
      expect(again.events).toHaveLength(1)
      expect(h.service.list()[0].status).toBe('ok')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('AC-3.1 (050) only the named calendars are read when the call names them (by label or id)', async () => {
    const h = harness()
    await h.service.add({ address: A, label: 'Work' })
    await h.service.add({ address: B, label: 'Home' })
    expect((await h.service.eventsBetween(RANGE, { calendars: ['home'] })).sources.map((s) => s.label)).toEqual(['Home'])
    expect((await h.service.eventsBetween(RANGE, { calendars: ['id1'] })).sources.map((s) => s.label)).toEqual(['Work'])
  })

  it('BR-15 (050) events are cached 5 minutes in memory per calendar, dropped on removal, switch-off, address replacement and quit, and nothing is written to disk', async () => {
    const h = harness()
    await h.service.add({ address: A })
    await h.service.eventsBetween(RANGE)
    await h.service.eventsBetween(RANGE)
    expect(h.fetchCalls).toHaveLength(1)
    h.clock.now = new Date(h.clock.now.getTime() + 299_000)
    await h.service.eventsBetween(RANGE)
    expect(h.fetchCalls).toHaveLength(1)
    h.clock.now = new Date(h.clock.now.getTime() + 2_000)
    await h.service.eventsBetween(RANGE)
    expect(h.fetchCalls).toHaveLength(2)
    h.service.update('id1', { enabled: false })
    h.service.update('id1', { enabled: true })
    await h.service.eventsBetween(RANGE)
    expect(h.fetchCalls).toHaveLength(3)
    await h.service.replaceAddress('id1', B)
    await h.service.eventsBetween(RANGE)
    expect(h.fetchCalls).toHaveLength(4)
    h.service.dispose()
    await h.service.eventsBetween(RANGE)
    expect(h.fetchCalls).toHaveLength(5)
    await h.service.eventsBetween({ from: new Date('2026-03-11T00:00:00Z'), to: new Date('2026-03-12T00:00:00Z') })
    expect(h.fetchCalls).toHaveLength(6)
    // nothing is written to disk: no file module in the whole calendar folder
    const folder = join(__dirname, '..', 'src', 'coordinator', 'calendar')
    for (const file of readdirSync(folder, { recursive: true }).map(String).filter((name) => name.endsWith('.ts'))) expect(readFileSync(join(folder, file), 'utf8'), file).not.toMatch(/node:fs|from 'fs'/)
  })

  it('AC-3.6 (050) a cancelled event is left out and a private one is "Private event"', async () => {
    const h = harness()
    await h.service.add({ address: A })
    h.answers.set(A, { ok: true, fetchedAt: 1, events: [raw({ status: 'cancelled' }), raw({ uid: 'p', private: true, title: 'Therapy' })] })
    const result = await h.service.eventsBetween(RANGE)
    expect(result.events.map((e) => e.title)).toEqual(['Private event'])
  })

  it('a calendar whose sealed address is gone (a session-only one after a restart) reads as error', async () => {
    const h = harness()
    await h.service.add({ address: A })
    h.slots.clear()
    expect((await h.service.eventsBetween(RANGE)).failures).toEqual([{ label: 'Feed name', reason: 'error' }])
  })
})
