import { z } from 'zod'

export const MAX_ENABLED_CALENDARS = 50
export const MAX_RANGE_DAYS = 62
export const MAX_EVENTS = 250
/** Events live in memory this long per calendar (BR-15); nothing is written to disk. */
export const CACHE_MS = 300_000

export const CALENDAR_COLORS = ['accent', 'warm', 'success', 'warning', 'danger', 'neutral'] as const
export type CalendarColor = (typeof CALENDAR_COLORS)[number]
export type CalendarKind = 'ical' | 'google'
/** 'needs-reconnect': a Google sign-in that no longer works (spec 053 AC-3.2). */
export type CalendarStatus = 'ok' | 'offline' | 'error' | 'needs-reconnect'

export interface CalendarEntry {
  id: string
  kind: CalendarKind
  label: string
  color: CalendarColor
  enabled: boolean
  readOnly: boolean
  /** Google only (spec 053): the account it belongs to and Google's own id for the calendar. */
  account?: string
  remoteId?: string
}

/** What the window gets: never an address (AC-2.4). */
export interface CalendarView extends CalendarEntry {
  status: CalendarStatus
  /** Google only: the account's address, to tell accounts apart (spec 053 AC-2.1). */
  accountAddress?: string
  fetchedAt?: number
}

export type CalendarAddError = 'not-url' | 'not-https' | 'private-host' | 'credentials-in-url' | 'unreachable' | 'offline' | 'not-a-calendar' | 'too-large' | 'duplicate' | 'ceiling' | 'no-secure-storage'

export const CalendarEntrySchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.enum(['ical', 'google']),
  label: z.string().trim().min(1).max(80),
  color: z.enum(CALENDAR_COLORS),
  enabled: z.boolean(),
  readOnly: z.boolean(),
  account: z.string().min(1).max(80).optional(),
  remoteId: z.string().min(1).max(300).optional()
})

export const CalendarListInputSchema = z.object({
  from: z.string().min(1).max(40),
  to: z.string().min(1).max(40),
  calendars: z.array(z.string().max(80)).max(MAX_ENABLED_CALENDARS).optional()
})
