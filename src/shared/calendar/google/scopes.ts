import type { GoogleAccess } from './types'

export const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
export const GOOGLE_API_BASE = 'https://www.googleapis.com/calendar/v3'
/** What `isAllowedOAuthUrl` is given as the server: Google's endpoints are public https. */
export const GOOGLE_ORIGIN = 'https://accounts.google.com'

/** Q21: least privilege. `calendar.readonly` also lists the account's calendars; the full `calendar` scope and anything of Gmail are never asked (AC-2.4). */
export const GOOGLE_SCOPES: Record<GoogleAccess, readonly string[]> = {
  read: ['https://www.googleapis.com/auth/calendar.readonly'],
  edit: ['https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/calendar.events']
}

export const scopesFor = (access: GoogleAccess): string[] => [...GOOGLE_SCOPES[access]]

/** `access_type=offline` and `prompt=consent` make Google return a refresh token every time, also on a reconnect. */
export function authorizationUrl(i: { clientId: string; redirectUrl: string; state: string; challenge: string; access: GoogleAccess; loginHint?: string }): string {
  const url = new URL(GOOGLE_AUTH_URL)
  const q = url.searchParams
  q.set('client_id', i.clientId)
  q.set('redirect_uri', i.redirectUrl)
  q.set('response_type', 'code')
  q.set('scope', scopesFor(i.access).join(' '))
  q.set('state', i.state)
  q.set('code_challenge', i.challenge)
  q.set('code_challenge_method', 'S256')
  q.set('access_type', 'offline')
  q.set('prompt', 'consent')
  if (i.loginHint) q.set('login_hint', i.loginHint)
  return url.toString()
}
