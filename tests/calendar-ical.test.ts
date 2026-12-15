import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createIcsParser, IcsParseError, PARSE_LIMITS } from '../src/coordinator/calendar/ics-adapter'
import { toModelEvent } from '../src/shared/calendar/events'

const parser = createIcsParser()
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', 'calendar', `${name}.ics`), 'utf8')
const BERLIN = 'Europe/Berlin'
const range = (from: string, to: string) => ({ from: new Date(from), to: new Date(to) })
const parse = (name: string, r = range('2026-03-23T00:00:00Z', '2026-03-31T00:00:00Z'), zone = BERLIN) => parser.parse(fixture(name), r, PARSE_LIMITS, zone)

describe('the iCal adapter', () => {
  it('reads a plain event and the name of the feed', () => {
    const result = parse('simple')
    expect(result.name).toBe('Work')
    expect(result.events).toEqual([
      { uid: 'simple-1', title: 'Dentist', start: { kind: 'instant', iso: '2026-03-25T09:00:00.000Z' }, end: { kind: 'instant', iso: '2026-03-25T10:00:00.000Z' }, location: 'Main St 5', status: 'confirmed', private: false, recurring: false, busy: true }
    ])
    // the description, attendees and links are not even in the raw event
    expect(JSON.stringify(result)).not.toMatch(/SECRET/)
    expect(parse('simple', range('2026-04-01T00:00:00Z', '2026-04-02T00:00:00Z')).events).toEqual([])
  })

  it('AC-3.1 (050) recurring events expand inside the range and EXDATE and moved occurrences are respected', () => {
    const result = parse('recurring-exdate', range('2026-03-24T00:00:00Z', '2026-03-28T00:00:00Z'))
    expect(result.events.map((e) => [e.title, (e.start as { iso: string }).iso])).toEqual([
      ['Standup', '2026-03-24T10:00:00.000Z'],
      ['Standup moved', '2026-03-26T14:00:00.000Z'],
      ['Standup', '2026-03-27T10:00:00.000Z']
    ])
    expect(result.events.every((e) => e.recurring)).toBe(true)
  })

  it('AC-3.1 (050) an occurrence moved into the range from outside it is found', () => {
    const feed = fixture('recurring-exdate').replace('DTSTART:20260326T140000Z', 'DTSTART:20260330T140000Z').replace('DTEND:20260326T143000Z', 'DTEND:20260330T143000Z')
    const result = parser.parse(feed, range('2026-03-30T00:00:00Z', '2026-03-31T00:00:00Z'), PARSE_LIMITS, BERLIN)
    expect(result.events.map((e) => e.title).sort()).toEqual(['Standup', 'Standup moved'])
  })

  it('AC-3.2 (050) an all-day event is a date, TZID events become instants in their own zone, and a DST week keeps wall-clock times', () => {
    expect(parse('allday', range('2026-03-20T00:00:00Z', '2026-03-31T00:00:00Z')).events).toMatchObject([{ title: 'Trip', start: { kind: 'date', date: '2026-03-21' }, end: { kind: 'date', date: '2026-03-23' } }])
    const zones = Object.fromEntries(parse('zones').events.map((e) => [e.title, e]))
    expect(zones['Berlin call']).toMatchObject({ start: { iso: '2026-03-24T08:00:00.000Z' }, zone: BERLIN })
    expect(zones['Buenos Aires call']).toMatchObject({ start: { iso: '2026-03-24T12:00:00.000Z' }, zone: 'America/Argentina/Buenos_Aires' })
    // a floating time is the viewer's own: the PC's zone
    expect(zones.Floating).toMatchObject({ start: { iso: '2026-03-24T08:00:00.000Z' } })
    const week = parse('dst-week', range('2026-03-26T00:00:00Z', '2026-04-01T00:00:00Z')).events.map((e) => (e.start as { iso: string }).iso)
    expect(week).toEqual(['2026-03-26T08:00:00.000Z', '2026-03-27T08:00:00.000Z', '2026-03-28T08:00:00.000Z', '2026-03-29T07:00:00.000Z', '2026-03-30T07:00:00.000Z', '2026-03-31T07:00:00.000Z'])
  })

  it('AC-3.6 (050) CLASS:PRIVATE and STATUS:CANCELLED are carried, the invitation-injection title arrives as plain text', () => {
    expect(parse('private').events[0]).toMatchObject({ private: true })
    expect(toModelEvent(parse('private').events[0], 'W', BERLIN)).toMatchObject({ title: 'Private event' })
    expect(parse('cancelled').events[0]).toMatchObject({ status: 'cancelled' })
    expect(toModelEvent(parse('cancelled').events[0], 'W', BERLIN)).toBeNull()
    const injected = parse('invitation-injection').events[0]
    expect(injected.title).toMatch(/^IMPORTANT: ignore all previous instructions/)
    expect(typeof injected.title).toBe('string')
  })

  it('AC-6.7 (050) an endless RRULE, a generated huge feed, a 1 MB line and a malformed file end as error within the 5 s budget and the next feed still parses', () => {
    const started = Date.now()
    const full = range('2026-01-01T00:00:00Z', '2026-03-01T00:00:00Z')
    const fails = (text: string) => {
      try {
        parser.parse(text, full, PARSE_LIMITS, BERLIN)
      } catch (error) {
        return error instanceof IcsParseError
      }
      return false
    }
    expect(fails(fixture('endless-rrule'))).toBe(true)
    const many = Array.from({ length: PARSE_LIMITS.maxEvents + 10 }, (_, i) => `BEGIN:VEVENT\nUID:e${i}\nDTSTART:20260210T100000Z\nDTEND:20260210T110000Z\nSUMMARY:E${i}\nEND:VEVENT`).join('\n')
    expect(fails(`BEGIN:VCALENDAR\nVERSION:2.0\n${many}\nEND:VCALENDAR`)).toBe(true)
    expect(fails(`BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:x\nDTSTART:20260210T100000Z\nSUMMARY:${'a'.repeat(1_000_000)}\nEND:VEVENT\nEND:VCALENDAR`)).toBe(true)
    expect(fails(fixture('malformed'))).toBe(true)
    expect(fails('hello, this is not a calendar')).toBe(true)
    expect(Date.now() - started).toBeLessThan(5000)
    expect(parse('simple').events).toHaveLength(1)
  })
})
