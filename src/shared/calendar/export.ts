import type { CalendarSettings } from './settings'

/** What «Exportar mis datos» holds of the calendars (AC-6.9): the registry, field by field, so nothing else can slip in. Never an address. */
export function calendarExport(calendars: CalendarSettings): {
  source: boolean
  calendars: { label: string; kind: string; color: string; enabled: boolean; readOnly: boolean }[]
  googleAccounts: { address: string; access: string }[]
} {
  return {
    source: calendars.source,
    calendars: calendars.list.map(({ label, kind, color, enabled, readOnly }) => ({ label, kind, color, enabled, readOnly })),
    // The address of each signed-in account and what it may do; never a token, the client secret or the client id (spec 053 plan §4).
    googleAccounts: calendars.google.accounts.map(({ address, access }) => ({ address, access }))
  }
}
