import { neutral } from '../initiative/frame'
import { endOfNextDay, formatInZone } from './range'
import { endMs, startMs, type ModelEvent } from './events'

/** The code-built greeting line (AC-5.3): events are today's, already chosen by the caller. The text for the person is the dictionary's. */
export function greetingEventsLine(events: readonly ModelEvent[], zone: string): { key: 'calendar.greeting.today' | 'calendar.greeting.none'; params: Record<string, string> } {
  if (!events.length) return { key: 'calendar.greeting.none', params: {} }
  const items = events.map((event) => (event.allDay ? neutral(event.title) : `${formatInZone(new Date(event.start), zone).slice(11, 16)} ${neutral(event.title)}`))
  return { key: 'calendar.greeting.today', params: { events: items.join(', ') } }
}

/** AC-5.2: from now to the end of the next day, title, start, end and label only. */
export function snapshotEvents(events: readonly ModelEvent[], now: Date, zone: string): { title: string; start: string; end: string; calendar: string }[] {
  const limit = endOfNextDay(zone, now).getTime()
  return events
    .filter((event) => endMs(event, zone) > now.getTime() && startMs(event, zone) < limit)
    .sort((a, b) => startMs(a, zone) - startMs(b, zone))
    .map(({ title, start, end, calendar }) => ({ title, start, end, calendar }))
}
