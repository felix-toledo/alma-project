import { MAX_RANGE_DAYS } from './types'

// Zone math with Intl only (BR-14): the zone is the PC's, passed in so tests can move it.
const formatters = new Map<string, Intl.DateTimeFormat>()
function formatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    formatters.set(zone, f)
  }
  return f
}

export interface Wall {
  y: number
  m: number
  d: number
  h: number
  mi: number
  s: number
}

export function wallOf(instant: Date, zone: string): Wall {
  const parts: Record<string, number> = {}
  for (const p of formatter(zone).formatToParts(instant)) if (p.type !== 'literal') parts[p.type] = Number(p.value)
  return { y: parts.year, m: parts.month, d: parts.day, h: parts.hour, mi: parts.minute, s: parts.second }
}

const wallMs = (w: Wall): number => Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s)
/** Offset of the zone at an instant, in ms (positive east of UTC). */
const offsetAt = (instant: number, zone: string): number => wallMs(wallOf(new Date(instant), zone)) - Math.floor(instant / 1000) * 1000

/** The instant at which the clocks of `zone` read this wall time; a time skipped by a clock change lands just after it. */
export function wallToInstant(w: Wall, zone: string): Date {
  const guess = wallMs(w)
  const first = offsetAt(guess, zone)
  let t = guess - first
  const second = offsetAt(t, zone)
  if (second !== first) t = guess - second
  return new Date(t)
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0')
export const dateOf = (w: Pick<Wall, 'y' | 'm' | 'd'>): string => `${pad(w.y, 4)}-${pad(w.m)}-${pad(w.d)}`

/** `2026-03-10T15:00:00+01:00`: the instant, written in the zone (an unambiguous instant the model can also read as local). */
export function formatInZone(instant: Date, zone: string): string {
  const w = wallOf(instant, zone)
  const offset = Math.round((wallMs(w) - Math.floor(instant.getTime() / 1000) * 1000) / 60000)
  const sign = offset < 0 ? '-' : '+'
  const abs = Math.abs(offset)
  return `${dateOf(w)}T${pad(w.h)}:${pad(w.mi)}:${pad(w.s)}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + days))
  return dateOf({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() })
}

export function startOfDay(date: string, zone: string): Date {
  const [y, m, d] = date.split('-').map(Number)
  return wallToInstant({ y, m, d, h: 0, mi: 0, s: 0 }, zone)
}

const todayOf = (zone: string, now: Date): string => dateOf(wallOf(now, zone))

export function dayBounds(day: 'today' | 'tomorrow', zone: string, now: Date): { from: Date; to: Date } {
  const date = addDays(todayOf(zone, now), day === 'tomorrow' ? 1 : 0)
  return { from: startOfDay(date, zone), to: startOfDay(addDays(date, 1), zone) }
}

/** The heartbeat snapshot reaches to here (AC-5.2): the start of the day after tomorrow. */
export function endOfNextDay(zone: string, now: Date): Date {
  return startOfDay(addDays(todayOf(zone, now), 2), zone)
}

export type RangeError = 'malformed' | 'inverted' | 'too-long' | 'nonexistent-date'

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/
const DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})?$/

function realDate(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
}

/** A date means the whole day (start of it for `from`, end of it for `to`); a date-time is exact. */
function bound(raw: string, edge: 'from' | 'to', zone: string, now: Date): Date | RangeError {
  const text = raw.trim()
  if (text === 'today' || text === 'tomorrow') {
    const b = dayBounds(text, zone, now)
    return edge === 'from' ? b.from : b.to
  }
  const day = DATE.exec(text)
  if (day) {
    const [y, m, d] = day.slice(1, 4).map(Number)
    if (!realDate(y, m, d)) return 'nonexistent-date'
    const date = dateOf({ y, m, d })
    return startOfDay(edge === 'from' ? date : addDays(date, 1), zone)
  }
  const time = DATETIME.exec(text)
  if (!time) return 'malformed'
  const [y, m, d, h, mi] = time.slice(1, 6).map(Number)
  const s = time[6] ? Number(time[6]) : 0
  if (!realDate(y, m, d) || h > 23 || mi > 59 || s > 59) return 'nonexistent-date'
  const zoneSuffix = time[7]
  if (!zoneSuffix) return wallToInstant({ y, m, d, h, mi, s }, zone)
  const offsetMs = zoneSuffix === 'Z' ? 0 : (zoneSuffix[0] === '-' ? -1 : 1) * (Number(zoneSuffix.slice(1, 3)) * 60 + Number(zoneSuffix.slice(4, 6))) * 60_000
  return new Date(Date.UTC(y, m - 1, d, h, mi, s) - offsetMs)
}

export function parseRange(input: { from: string; to: string }, zone: string, now: Date): { ok: true; from: Date; to: Date } | { ok: false; error: RangeError } {
  const from = bound(input.from, 'from', zone, now)
  if (typeof from === 'string') return { ok: false, error: from }
  const to = bound(input.to, 'to', zone, now)
  if (typeof to === 'string') return { ok: false, error: to }
  if (to.getTime() <= from.getTime()) return { ok: false, error: 'inverted' }
  // an hour of slack: a range of 62 whole days is 62 days plus or minus a clock change
  if (to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000 + 3_600_000) return { ok: false, error: 'too-long' }
  return { ok: true, from, to }
}
