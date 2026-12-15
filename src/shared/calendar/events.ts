import { addDays, formatInZone, startOfDay } from './range'

/** What the parser hands over (spec 050 plan §3.2). Anything else in the feed is dropped by the adapter; `toModelEvent` is the second gate. */
export interface RawEvent {
  uid: string
  title: string
  start: { kind: 'instant'; iso: string } | { kind: 'date'; date: string }
  end: { kind: 'instant'; iso: string } | { kind: 'date'; date: string }
  /** The calendar's zone for this event (IANA), when known. */
  zone?: string
  location?: string
  status: 'confirmed' | 'tentative' | 'cancelled'
  private: boolean
  recurring: boolean
  busy: boolean
}

/** BR-13: the only fields the model ever sees. */
export interface ModelEvent {
  id: string
  calendar: string
  title: string
  start: string
  end: string
  zone: string
  /** Only when the event's own zone differs from the PC's (BR-14). */
  eventZone?: string
  allDay: boolean
  location?: string
  recurring: boolean
  busy: boolean
  private: boolean
}

const MAX_TITLE = 300
const MAX_LOCATION = 200

export function toModelEvent(raw: RawEvent, label: string, zone: string): ModelEvent | null {
  if (raw.status === 'cancelled') return null
  const allDay = raw.start.kind === 'date'
  let start: string
  let end: string
  if (raw.start.kind === 'date') {
    start = raw.start.date
    // iCal's all-day end is the day after the last one; the model reads the last day.
    const last = raw.end.kind === 'date' ? addDays(raw.end.date, -1) : start
    end = last < start ? start : last
  } else {
    start = formatInZone(new Date(raw.start.iso), zone)
    end = formatInZone(new Date(raw.end.kind === 'instant' ? raw.end.iso : raw.start.iso), zone)
  }
  const event: ModelEvent = {
    id: `${raw.uid}@${start}`,
    calendar: label,
    title: raw.private ? 'Private event' : raw.title.trim().slice(0, MAX_TITLE),
    start,
    end,
    zone,
    allDay,
    recurring: raw.recurring,
    busy: raw.busy,
    private: raw.private
  }
  if (raw.zone && raw.zone !== zone) event.eventZone = raw.zone
  if (!raw.private && raw.location?.trim()) event.location = raw.location.trim().slice(0, MAX_LOCATION)
  return event
}

/** The instant an event starts, for ordering: an all-day event starts at the first moment of its day in the zone. */
export const startMs = (event: ModelEvent, zone: string): number => (event.allDay ? startOfDay(event.start, zone).getTime() : Date.parse(event.start))
export const endMs = (event: ModelEvent, zone: string): number => (event.allDay ? startOfDay(addDays(event.end, 1), zone).getTime() : Date.parse(event.end))

export function mergeEvents(groups: { label: string; events: ModelEvent[] }[], limit: number, zone: string): { events: ModelEvent[]; truncated: boolean } {
  const all = groups.flatMap((group) => group.events.map((event) => ({ event: { ...event, calendar: group.label }, at: startMs(event, zone) })))
  all.sort((a, b) => a.at - b.at) // Array#sort is stable: ties keep calendar order
  return { events: all.slice(0, limit).map((x) => x.event), truncated: all.length > limit }
}
