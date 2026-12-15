import type { RawEvent } from '../../shared/calendar/events'
import type { CalendarAddError, CalendarEntry } from '../../shared/calendar/types'
import { fetchCalendarText, type FetchDeps, type FetchFailure } from './fetch'
import { IcsParseError, PARSE_LIMITS, type IcsParser } from './ics-adapter'

export type ProbeResult = { ok: true; name?: string } | { ok: false; error: Extract<CalendarAddError, 'unreachable' | 'offline' | 'not-a-calendar' | 'too-large' | 'not-url' | 'not-https' | 'private-host' | 'credentials-in-url'> }
export type SourceOutcome = { ok: true; events: RawEvent[]; fetchedAt: number; name?: string } | { ok: false; reason: 'offline' | 'error' | 'needs-reconnect' }

/** One strategy per kind (plan §3.2): spec 053 adds `google` next to this one. The service owns the address and passes it in. */
export interface CalendarSource {
  /** Download once and check it is a calendar (AC-1.1). */
  probe(address: string): Promise<ProbeResult>
  fetch(entry: CalendarEntry, address: string, range: { from: Date; to: Date }, signal: AbortSignal): Promise<SourceOutcome>
}

export interface IcalSourceDeps {
  fetch: FetchDeps['fetch']
  parser: IcsParser
  zone(): string
  now(): Date
}

export function createIcalSource(deps: IcalSourceDeps): CalendarSource {
  const text = (address: string, signal?: AbortSignal) => fetchCalendarText(address, { fetch: deps.fetch, signal })
  const parse = (feed: string, range: { from: Date; to: Date }) => deps.parser.parse(feed, range, PARSE_LIMITS, deps.zone())
  return {
    async probe(address) {
      const got = await text(address)
      if (!got.ok) return { ok: false, error: got.reason === 'not-found' ? 'unreachable' : got.reason }
      try {
        const now = deps.now()
        return { ok: true, name: parse(got.text, { from: now, to: new Date(now.getTime() + 86_400_000) }).name }
      } catch (error) {
        return { ok: false, error: error instanceof IcsParseError && error.kind === 'limits' ? 'too-large' : 'not-a-calendar' }
      }
    },
    async fetch(_entry, address, range, signal) {
      const got = await text(address, signal)
      if (!got.ok) return { ok: false, reason: got.reason === 'offline' ? 'offline' : 'error' }
      try {
        const parsed = parse(got.text, range)
        return { ok: true, events: parsed.events, fetchedAt: deps.now().getTime(), name: parsed.name }
      } catch {
        return { ok: false, reason: 'error' }
      }
    }
  }
}

export type { FetchFailure }
