// The only file that imports `ical.js` (ADR 0030). It turns text into raw events inside a range and nothing else:
// the description, attendees, links and attachments of the feed are never read into a RawEvent.
import ICAL from 'ical.js'
import type { RawEvent } from '../../shared/calendar/events'
import { addDays, dateOf, startOfDay, wallToInstant } from '../../shared/calendar/range'

export interface ParseLimits {
  /** Occurrences of one series inside the range. */
  maxOccurrencesPerSeries: number
  /** VEVENTs in the feed and events returned. */
  maxEvents: number
  /** Steps of one recurrence iterator, counting those before the range. */
  maxIteratorSteps: number
  /** Longest accepted line of the feed, in characters. */
  maxLineLength: number
  budgetMs: number
}

/** Plan §9 item 2 (and ADR 0030). */
export const PARSE_LIMITS: ParseLimits = { maxOccurrencesPerSeries: 1000, maxEvents: 5000, maxIteratorSteps: 20_000, maxLineLength: 100_000, budgetMs: 5000 }

export interface IcsParser {
  /** `defaultZone` is the PC's zone: where a time with no zone is read. Throws `IcsParseError`. */
  parse(text: string, range: { from: Date; to: Date }, limits: ParseLimits, defaultZone: string): { name?: string; events: RawEvent[] }
}

export class IcsParseError extends Error {
  constructor(readonly kind: 'malformed' | 'limits') {
    super(kind === 'limits' ? 'calendar feed is over a limit' : 'calendar feed is not valid')
  }
}

const validZone = (zone: string | undefined): zone is string => {
  if (!zone) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

const wall = (t: ICAL.Time) => ({ y: t.year, m: t.month, d: t.day, h: t.hour, mi: t.minute, s: t.second })

/** The instant of an ICAL.Time: UTC as is, a named IANA zone through Intl, a zone only the file defines through the library, otherwise the PC's zone. */
function instantOf(t: ICAL.Time, tzid: string | undefined, defaultZone: string): Date {
  if (t.zone === ICAL.Timezone.utcTimezone) return new Date(Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second))
  if (validZone(tzid)) return wallToInstant(wall(t), tzid)
  if (t.zone && t.zone !== ICAL.Timezone.localTimezone && t.zone.tzid !== 'floating') return t.toJSDate()
  return wallToInstant(wall(t), defaultZone)
}

const textOf = (component: ICAL.Component, name: string): string | undefined => {
  const value = component.getFirstPropertyValue(name)
  return typeof value === 'string' ? value : undefined
}

const tzidOf = (component: ICAL.Component, name: string): string | undefined => {
  const value = component.getFirstProperty(name)?.getParameter('tzid')
  return typeof value === 'string' ? value : undefined
}

export function createIcsParser(): IcsParser {
  return {
    parse(text, range, limits, defaultZone) {
      const deadline = Date.now() + limits.budgetMs
      const overrun = () => {
        if (Date.now() > deadline) throw new IcsParseError('limits')
      }
      for (const line of text.split('\n')) if (line.length > limits.maxLineLength) throw new IcsParseError('limits')
      let root: ICAL.Component
      try {
        root = new ICAL.Component(ICAL.parse(text))
      } catch {
        throw new IcsParseError('malformed')
      }
      if (root.name !== 'vcalendar') throw new IcsParseError('malformed')
      const vevents = root.getAllSubcomponents('vevent')
      if (vevents.length > limits.maxEvents) throw new IcsParseError('limits')
      for (const tz of root.getAllSubcomponents('vtimezone')) {
        try {
          ICAL.TimezoneService.register(tz)
        } catch {
          // a broken VTIMEZONE only costs the library's own reading of that zone
        }
      }
      const name = textOf(root, 'x-wr-calname')?.trim() || undefined

      const dayStart = (date: string) => startOfDay(date, defaultZone)
      const events: RawEvent[] = []
      const push = (raw: RawEvent) => {
        const startsAt = raw.start.kind === 'date' ? dayStart(raw.start.date) : new Date(raw.start.iso)
        const endsAt = raw.end.kind === 'date' ? dayStart(raw.end.date) : new Date(raw.end.iso)
        const overlaps = endsAt.getTime() > startsAt.getTime() ? startsAt < range.to && endsAt > range.from : startsAt >= range.from && startsAt < range.to
        if (!overlaps) return
        events.push(raw)
        if (events.length > limits.maxEvents) throw new IcsParseError('limits')
      }

      const build = (vevent: ICAL.Component, start: ICAL.Time, end: ICAL.Time | null, recurring: boolean): RawEvent => {
        const uid = textOf(vevent, 'uid') ?? ''
        const startZone = tzidOf(vevent, 'dtstart')
        const status = (textOf(vevent, 'status') ?? '').toUpperCase()
        const klass = (textOf(vevent, 'class') ?? '').toUpperCase()
        const base = {
          uid,
          title: textOf(vevent, 'summary') ?? '',
          status: status === 'CANCELLED' ? 'cancelled' : status === 'TENTATIVE' ? 'tentative' : 'confirmed',
          // CONFIDENTIAL is treated like PRIVATE: it is the stricter reading
          private: klass === 'PRIVATE' || klass === 'CONFIDENTIAL',
          recurring,
          busy: (textOf(vevent, 'transp') ?? '').toUpperCase() !== 'TRANSPARENT'
        } as const
        const location = textOf(vevent, 'location')
        const optional = location ? { location } : {}
        if (start.isDate) {
          const first = dateOf({ y: start.year, m: start.month, d: start.day })
          const last = end ? dateOf({ y: end.year, m: end.month, d: end.day }) : addDays(first, 1)
          return { ...base, ...optional, start: { kind: 'date', date: first }, end: { kind: 'date', date: last > first ? last : addDays(first, 1) } }
        }
        const from = instantOf(start, startZone, defaultZone)
        const to = end ? instantOf(end, tzidOf(vevent, 'dtend') ?? startZone, defaultZone) : from
        return { ...base, ...optional, ...(validZone(startZone) ? { zone: startZone } : {}), start: { kind: 'instant', iso: from.toISOString() }, end: { kind: 'instant', iso: to.toISOString() } }
      }

      // Moved or changed occurrences: their own event, and the series skips the original slot.
      const replaced = new Map<string, Set<number>>()
      const masters: ICAL.Component[] = []
      const overrides: ICAL.Component[] = []
      for (const vevent of vevents) (vevent.hasProperty('recurrence-id') ? overrides : masters).push(vevent)
      for (const vevent of overrides) {
        const id = vevent.getFirstPropertyValue('recurrence-id') as ICAL.Time | null
        const uid = textOf(vevent, 'uid') ?? ''
        if (!id) continue
        const slots = replaced.get(uid) ?? new Set<number>()
        slots.add(instantOf(id, tzidOf(vevent, 'recurrence-id'), defaultZone).getTime())
        replaced.set(uid, slots)
      }

      try {
        for (const vevent of [...masters, ...overrides]) {
          overrun()
          const event = new ICAL.Event(vevent)
          if (!event.startDate) continue
          const isOverride = vevent.hasProperty('recurrence-id')
          if (isOverride || !event.isRecurring()) {
            push(build(vevent, event.startDate, vevent.hasProperty('dtend') || vevent.hasProperty('duration') ? event.endDate : null, isOverride))
            continue
          }
          const skip = replaced.get(event.uid)
          const iterator = event.iterator()
          const startZone = tzidOf(vevent, 'dtstart')
          let steps = 0
          let inside = 0
          for (;;) {
            const next = iterator.next()
            if (!next) break
            if (++steps > limits.maxIteratorSteps) throw new IcsParseError('limits')
            if (steps % 200 === 0) overrun()
            const begins = instantOf(next, startZone, defaultZone)
            if (begins >= range.to) break
            if (skip?.has(begins.getTime())) continue
            const details = event.getOccurrenceDetails(next)
            const finish = event.startDate.isDate ? details.endDate : vevent.hasProperty('dtend') || vevent.hasProperty('duration') ? details.endDate : null
            const raw = build(vevent, details.startDate, finish, true)
            const before = events.length
            push(raw)
            if (events.length > before && ++inside > limits.maxOccurrencesPerSeries) throw new IcsParseError('limits')
          }
        }
      } catch (error) {
        if (error instanceof IcsParseError) throw error
        throw new IcsParseError('malformed')
      }
      events.sort((a, b) => (a.start.kind === 'date' ? dayStart(a.start.date).getTime() : Date.parse(a.start.iso)) - (b.start.kind === 'date' ? dayStart(b.start.date).getTime() : Date.parse(b.start.iso)))
      return { name, events }
    }
  }
}
