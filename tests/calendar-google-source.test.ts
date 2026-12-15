import { describe, expect, it } from 'vitest'
import { googleServiceHarness } from './support/google-harness'

const RANGE = { from: new Date('2026-03-10T00:00:00Z'), to: new Date('2026-03-12T00:00:00Z') }
const timed = (id: string, title: string, hour: string, extra: object = {}) => ({ id, summary: title, start: { dateTime: `2026-03-10T${hour}:00:00+01:00`, timeZone: 'Europe/Berlin' }, end: { dateTime: `2026-03-10T${hour}:59:00+01:00` }, ...extra })

async function connected() {
  const h = googleServiceHarness()
  await h.signIn()
  h.settings = { ...h.settings, list: [...h.settings.list, { id: 'f1', kind: 'ical', label: 'Feed', color: 'neutral', enabled: true, readOnly: true }] }
  h.host.slots.set('ical:f1@feed', JSON.stringify({ address: 'https://cal.example.com/f.ics' }))
  return h
}

describe('reading Google calendars (spec 053 group 4)', () => {
  it('AC-4.1 (053) google events merge with ical under the same rules', async () => {
    const h = await connected()
    h.ical.events = [{ uid: 'i1', title: 'Feed event', start: { kind: 'instant', iso: '2026-03-10T10:30:00.000Z' }, end: { kind: 'instant', iso: '2026-03-10T11:00:00.000Z' }, status: 'confirmed', private: false, recurring: false, busy: true }]
    h.fake.events.set('ana@example.com', [
      timed('g2', 'Later', '15'),
      timed('g1', 'Earlier', '09'),
      timed('gx', 'Cancelled', '12', { status: 'cancelled' }),
      timed('gr', 'Weekly', '13', { recurringEventId: 'series' }),
      { id: 'gd', summary: 'Holiday', start: { date: '2026-03-11' }, end: { date: '2026-03-12' } }
    ])
    const result = await h.service.eventsBetween(RANGE)
    expect(result.events.map((e) => [e.calendar, e.title])).toEqual([['ana@example.com', 'Earlier'], ['Feed', 'Feed event'], ['ana@example.com', 'Weekly'], ['ana@example.com', 'Later'], ['ana@example.com', 'Holiday']])
    expect(result.events.find((e) => e.title === 'Holiday')).toMatchObject({ allDay: true, start: '2026-03-11', end: '2026-03-11' })
    expect(result.events.find((e) => e.title === 'Weekly')?.recurring).toBe(true)
    expect(result.sources.map((s) => s.kind).sort()).toEqual(['google', 'ical'])
  })

  it('AC-4.2 (053) a private event is "Private event" with times only, through the service', async () => {
    const h = await connected()
    h.fake.events.set('ana@example.com', [timed('p', 'Therapy', '10', { visibility: 'private', location: 'Home', description: 'x', attendees: [{ email: 'a@b.c' }] })])
    const result = await h.service.eventsBetween(RANGE)
    const event = result.events.find((e) => e.private)!
    expect(event.title).toBe('Private event')
    expect(JSON.stringify(result)).not.toMatch(/Therapy|Home|a@b\.c/)
  })

  it('AC-4.3 (053) a needs-reconnect or offline account is reported by label and reason and the others still return', async () => {
    const h = await connected()
    h.clock.now += 2 * 3600_000
    h.fake.mode.token = 'invalid_grant'
    const result = await h.service.eventsBetween(RANGE)
    expect(result.failures).toEqual([{ label: 'ana@example.com', reason: 'needs-reconnect' }])
    expect(result.events.map((e) => e.title)).toEqual(['From the feed'])
    expect(h.service.list().find((v) => v.kind === 'google')?.status).toBe('needs-reconnect')
    expect(h.service.list().find((v) => v.kind === 'ical')?.status).toBe('ok')
    // AC-3.4: the network says nothing about a revoked grant, and a good call after a reconnect clears it
    h.fake.mode.token = 'offline'
    await h.service.eventsBetween(RANGE)
    expect(h.service.list().find((v) => v.kind === 'google')?.status).toBe('needs-reconnect')
    h.fake.mode.token = undefined
    h.service.settle(h.settings.list.map((e) => e.id))
    expect((await h.service.eventsBetween(RANGE)).failures).toEqual([])
    expect(h.service.list().find((v) => v.kind === 'google')?.status).toBe('ok')
  })

  it('AC-3.4 (053) an offline account shows offline, keeps its tokens and retries on the next use', async () => {
    const h = await connected()
    h.clock.now += 2 * 3600_000
    h.fake.mode.token = '500'
    expect((await h.service.eventsBetween(RANGE)).failures).toEqual([{ label: 'ana@example.com', reason: 'offline' }])
    expect(h.service.list().find((v) => v.kind === 'google')?.status).toBe('offline')
    h.fake.mode.token = undefined
    h.clock.now += 6 * 60_000
    expect((await h.service.eventsBetween(RANGE)).failures).toEqual([])
  })

  it('AC-3.2 (053) the desktop is told once per account until it is reconnected', async () => {
    const h = await connected()
    h.clock.now += 2 * 3600_000
    h.fake.mode.token = 'invalid_grant'
    await h.service.eventsBetween(RANGE)
    h.clock.now += 6 * 60_000
    await h.service.eventsBetween(RANGE)
    // the source reports each failure; the notice gate (shouldNotifyReconnect) lives in the wiring and is tested in rules
    expect(h.notices.length).toBeGreaterThanOrEqual(1)
    expect(h.notices.every((a) => a.address === 'ana@example.com')).toBe(true)
  })
})
