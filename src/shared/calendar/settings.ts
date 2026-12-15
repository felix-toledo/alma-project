// The calendar registry (spec 050): labels, colors and switches. No address is ever in it; those live sealed (AC-6.1).
import { z } from 'zod'
import type { GoogleSettings } from './google/types'
import { CalendarEntrySchema, MAX_ENABLED_CALENDARS, type CalendarEntry } from './types'

export interface CalendarSettings {
  list: CalendarEntry[]
  /** Q11: the greeting and the heartbeat may read the calendars. Off by default. */
  source: boolean
  /** The person's own Google app and the accounts signed in with it (spec 053). The secret and the tokens are sealed elsewhere. */
  google: GoogleSettings
}

export const defaultCalendarSettings = (): CalendarSettings => ({ list: [], source: false, google: { clientId: '', accounts: [] } })

const MAX_LISTED = MAX_ENABLED_CALENDARS * 4
const MAX_ACCOUNTS = 20

const GoogleAccountSchema = z.object({ id: z.string().min(1).max(80), address: z.string().trim().min(3).max(200), access: z.enum(['read', 'edit']) })

function sanitizeGoogle(stored: unknown): GoogleSettings {
  const record = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {}
  const seen = new Set<string>()
  const accounts = []
  for (const candidate of Array.isArray(record.accounts) ? record.accounts : []) {
    const parsed = GoogleAccountSchema.safeParse(candidate)
    if (!parsed.success || seen.has(parsed.data.id) || accounts.length >= MAX_ACCOUNTS) continue
    seen.add(parsed.data.id)
    accounts.push(parsed.data)
  }
  return { clientId: typeof record.clientId === 'string' ? record.clientId.trim().slice(0, 200) : '', accounts }
}

/** From disk or an older version: a missing section is the default and each broken entry is dropped. */
export function sanitizeCalendarSettings(stored: unknown): CalendarSettings {
  const record = typeof stored === 'object' && stored !== null ? (stored as Record<string, unknown>) : {}
  const seen = new Set<string>()
  const list: CalendarEntry[] = []
  for (const candidate of Array.isArray(record.list) ? record.list : []) {
    const parsed = CalendarEntrySchema.safeParse(candidate)
    if (!parsed.success || seen.has(parsed.data.id) || list.length >= MAX_LISTED) continue
    seen.add(parsed.data.id)
    list.push(parsed.data)
  }
  return { list, source: record.source === true, google: sanitizeGoogle(record.google) }
}
