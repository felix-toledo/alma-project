import { z } from 'zod'
import { addDays } from '../range'
import type { RawEvent } from '../events'
import type { GoogleEventBody, GoogleEventRaw } from './types'

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/

/** A date that exists (2026-02-30 does not). */
function realDate(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
}

type Parsed = { allDay: true; date: string } | { allDay: false; wall: string; offset: string | undefined; ms: number }

/** One event time as the person or the model wrote it: a date, or a date and time with or without an offset. */
function parseTime(text: string): Parsed | null {
  const day = DATE.exec(text)
  if (day) return realDate(+day[1], +day[2], +day[3]) ? { allDay: true, date: text } : null
  const dt = DATE_TIME.exec(text)
  if (!dt || !realDate(+dt[1], +dt[2], +dt[3]) || +dt[4] > 23 || +dt[5] > 59 || (dt[6] !== undefined && +dt[6] > 59)) return null
  const wall = `${dt[1]}-${dt[2]}-${dt[3]}T${dt[4]}:${dt[5]}:${dt[6] ?? '00'}`
  return { allDay: false, wall, offset: dt[7], ms: Date.parse(`${wall}${dt[7] ?? 'Z'}`) }
}

const Time = z.string().trim().min(1).max(40)

/** Returns what is wrong, as the field name, or null when start and end make sense together. */
function timesProblem(start: string | undefined, end: string | undefined, allDay: boolean | undefined): { path: 'start' | 'end' | 'allDay'; message: string } | null {
  const s = start === undefined ? undefined : parseTime(start)
  const e = end === undefined ? undefined : parseTime(end)
  if (s === null) return { path: 'start', message: 'start is not a real date or date and time (use 2026-03-10 or 2026-03-10T09:00)' }
  if (e === null) return { path: 'end', message: 'end is not a real date or date and time (use 2026-03-10 or 2026-03-10T09:00)' }
  for (const [path, p] of [['start', s], ['end', e]] as const) {
    if (p && allDay !== undefined && p.allDay !== allDay) return { path, message: allDay ? `${path} must be a date such as 2026-03-10 for an all-day event` : `${path} must include a time for a timed event` }
  }
  if (!s || !e) return null
  if (s.allDay !== e.allDay) return { path: 'end', message: 'start and end must both be dates or both have a time' }
  if (s.allDay && e.allDay) return e.date < s.date ? { path: 'end', message: 'end is before start' } : null
  if (!s.allDay && !e.allDay) {
    if ((s.offset === undefined) !== (e.offset === undefined)) return { path: 'end', message: 'start and end must both include a UTC offset or both leave it out' }
    if (e.ms <= s.ms) return { path: 'end', message: 'end must be after start' }
  }
  return null
}

const Title = z.string().trim().min(1).max(300)
const Place = z.string().trim().max(200)
const Calendar = z.string().trim().min(1).max(80)

/** AC-5.5, Q7: strict, so an `attendees`, `reminders`, `conferenceData` or `attachments` key is refused instead of ignored. */
export const EventInputSchema = z
  .strictObject({ calendar: Calendar, title: Title, start: Time, end: Time, allDay: z.boolean().optional(), location: Place.optional() })
  .superRefine((value, ctx) => {
    const problem = timesProblem(value.start, value.end, value.allDay)
    if (problem) ctx.addIssue({ code: 'custom', path: [problem.path], message: problem.message })
  })
export type EventInput = z.infer<typeof EventInputSchema>

export const EventScope = z.enum(['occurrence', 'series'])
export type EventScope = z.infer<typeof EventScope>

export const EventPatchSchema = z
  .strictObject({ calendar: Calendar, eventId: z.string().trim().min(1).max(1100), title: Title.optional(), start: Time.optional(), end: Time.optional(), allDay: z.boolean().optional(), location: Place.optional(), scope: EventScope.optional() })
  .superRefine((value, ctx) => {
    if (value.title === undefined && value.start === undefined && value.end === undefined && value.location === undefined) ctx.addIssue({ code: 'custom', path: ['title'], message: 'nothing to change: give a title, start, end or location' })
    const problem = timesProblem(value.start, value.end, value.allDay)
    if (problem) ctx.addIssue({ code: 'custom', path: [problem.path], message: problem.message })
  })
export type EventPatch = z.infer<typeof EventPatchSchema>

export const DeleteInputSchema = z.strictObject({ calendar: Calendar, eventId: z.string().trim().min(1).max(1100), scope: EventScope.optional() })
export type DeleteInput = z.infer<typeof DeleteInputSchema>

/** The id the model reads is `<google id>@<start>` (050's `toModelEvent`); Google's own id is what the API takes. */
export const googleEventId = (id: string): string => id.replace(/@\d{4}-\d{2}-\d{2}(?:T[\d:.+-]+)?$/, '')

const wallOf = (text: string): string => {
  const p = parseTime(text)
  return p && !p.allDay ? p.wall : text
}

function timeBody(text: string, zone: string, allDayEnd = false): GoogleEventBody['start'] {
  const parsed = parseTime(text)
  if (!parsed || parsed.allDay) return { date: allDayEnd && parsed?.allDay ? addDays(parsed.date, 1) : text }
  // With an offset the instant is exact; the zone only tells Google how to show it and how recurrences would repeat.
  return { dateTime: parsed.offset ? text : parsed.wall, timeZone: zone }
}

/** The body Google gets: an all-day end is the day after the last one (Google's convention), which the person never sees. */
export function toGoogleBody(input: Pick<EventInput, 'title' | 'start' | 'end' | 'location'>, zone: string): GoogleEventBody {
  const allDay = parseTime(input.start)?.allDay === true
  return {
    summary: input.title,
    ...(input.location ? { location: input.location } : {}),
    start: timeBody(input.start, zone),
    end: timeBody(input.end, zone, allDay)
  }
}

/** The body of a patch: only the fields that change. A time change sends both ends, which `EventPatchSchema` and the tool guarantee. */
export function toGooglePatch(patch: Pick<EventPatch, 'title' | 'start' | 'end' | 'location'>, zone: string): Partial<GoogleEventBody> {
  const allDay = patch.start !== undefined && parseTime(patch.start)?.allDay === true
  return {
    ...(patch.title !== undefined ? { summary: patch.title } : {}),
    ...(patch.location !== undefined ? { location: patch.location } : {}),
    ...(patch.start !== undefined ? { start: timeBody(patch.start, zone) } : {}),
    ...(patch.end !== undefined ? { end: timeBody(patch.end, zone, allDay) } : {})
  }
}

/** Google's event to 050's `RawEvent`: a cancelled one is null, private and confidential are one thing, nothing else is copied. */
export function fromGoogleEvent(raw: GoogleEventRaw, calendarZone?: string): RawEvent | null {
  if (raw.status === 'cancelled' || !raw.start || !raw.end) return null
  const side = (part: NonNullable<GoogleEventRaw['start']>): RawEvent['start'] | null => {
    if (part.date) return { kind: 'date', date: part.date }
    if (part.dateTime) {
      const ms = Date.parse(part.dateTime)
      return Number.isNaN(ms) ? null : { kind: 'instant', iso: new Date(ms).toISOString() }
    }
    return null
  }
  const start = side(raw.start)
  const end = side(raw.end)
  if (!start || !end) return null
  const zone = raw.start.timeZone ?? calendarZone
  return {
    uid: raw.id,
    title: raw.summary ?? '',
    start,
    end,
    ...(zone ? { zone } : {}),
    ...(raw.location ? { location: raw.location } : {}),
    status: raw.status ?? 'confirmed',
    private: raw.visibility === 'private' || raw.visibility === 'confidential',
    recurring: !!raw.recurringEventId,
    busy: raw.transparency !== 'transparent'
  }
}

// cyrb53: a small stable hash, enough to turn one tool call into one event id (no secret depends on it).
function cyrb53(text: string, seed: number): number {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

/** AC-5.6: Google event ids are 5 to 1024 characters of base32hex (0-9, a-v). The same call always gives the same id, so a retry after a lost reply hits a 409 instead of a second event. */
export function idempotencyKey(i: { callId: string; calendar: string; title: string; start: string; end?: string; location?: string }): string {
  const text = [i.callId, i.calendar, i.title, wallOf(i.start), wallOf(i.end ?? ''), i.location ?? ''].join('\u0000')
  return `alma${[1, 2, 3].map((seed) => cyrb53(text, seed).toString(32).padStart(11, '0')).join('')}`
}
