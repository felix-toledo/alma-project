// Google calendar accounts (spec 053). No token and no client secret is ever in these types.

/** Q21: «Read only» is the default; «Read and edit» adds the event write scope. */
export type GoogleAccess = 'read' | 'edit'

/** One Google sign-in. `address` is shown to tell accounts apart. */
export interface GoogleAccount {
  id: string
  address: string
  access: GoogleAccess
}

/** The person's own Google app (Q3): the id is not a secret, the secret lives sealed in the credential store. */
export interface GoogleSettings {
  clientId: string
  accounts: GoogleAccount[]
}

/** One calendar of an account, as the connect step lists it. */
export interface GoogleCalendarChoice {
  remoteId: string
  /** Already one of the person's calendars (a reconnect or a refresh): stays as it is. */
  chosen?: boolean
  name: string
  primary: boolean
  readOnly: boolean
}

export type ConnectError = 'denied' | 'timed-out' | 'cancelled' | 'port-busy' | 'invalid-client' | 'duplicate' | 'ceiling' | 'offline' | 'no-secure-storage' | 'no-client' | 'wrong-account' | 'error'

export type SaveClientError = 'malformed-id' | 'empty-secret' | 'no-secure-storage'

/** The raw calendar of Google's `calendarList` that the adapter reads. */
export interface GoogleCalendarRaw {
  id: string
  summary?: string
  summaryOverride?: string
  primary?: boolean
  accessRole?: 'freeBusyReader' | 'reader' | 'writer' | 'owner'
  timeZone?: string
}

/** The subset of Google's event resource that Alma reads. Anything else is never copied. */
export interface GoogleEventRaw {
  id: string
  status?: 'confirmed' | 'tentative' | 'cancelled'
  summary?: string
  location?: string
  visibility?: 'default' | 'public' | 'private' | 'confidential'
  transparency?: 'opaque' | 'transparent'
  recurringEventId?: string
  start?: { date?: string; dateTime?: string; timeZone?: string }
  end?: { date?: string; dateTime?: string; timeZone?: string }
}

/** What Alma sends when it writes: no attendees, reminders, conference data or attachments exist here (Q7). */
export interface GoogleEventBody {
  summary: string
  location?: string
  start: { date: string } | { dateTime: string; timeZone: string }
  end: { date: string } | { dateTime: string; timeZone: string }
}
