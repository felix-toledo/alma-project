// What the greeting and the heartbeat read of the calendars (spec 050 group 5). Both check the source switch themselves: off reads nothing (AC-5.1, BR-6).
import { greetingEventsLine, snapshotEvents } from '../../shared/calendar/greeting'
import { dayBounds, endOfNextDay } from '../../shared/calendar/range'
import { translate } from '../../shared/i18n/messages'
import type { Language } from '../../shared/i18n/language'
import type { CalendarService } from './service'

export interface CalendarFeedsDeps {
  service: Pick<CalendarService, 'eventsBetween' | 'zone'>
  source(): boolean
  language(): Language
  now(): Date
}

export function calendarFeeds(deps: CalendarFeedsDeps) {
  return {
    /** From now to the end of the next day; an unreachable calendar is skipped (AC-5.5). */
    async snapshotEvents(): Promise<ReturnType<typeof snapshotEvents>> {
      if (!deps.source()) return []
      const now = deps.now()
      const zone = deps.service.zone()
      const read = await deps.service.eventsBetween({ from: now, to: endOfNextDay(zone, now) })
      return snapshotEvents(read.events, now, zone)
    },
    /** Today's events as one line in the app language, built by code; null when off or when no calendar could be read (never "nothing today" on a failure). */
    async greetingLine(): Promise<string | null> {
      if (!deps.source()) return null
      const zone = deps.service.zone()
      const read = await deps.service.eventsBetween(dayBounds('today', zone, deps.now()))
      if (!read.sources.length) return null
      const line = greetingEventsLine(read.events, zone)
      return translate(deps.language(), line.key, line.params as never)
    }
  }
}
