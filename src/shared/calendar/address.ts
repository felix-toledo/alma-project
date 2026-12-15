import { isPrivateHost } from '../private-host'
import { MAX_ENABLED_CALENDARS, type CalendarEntry } from './types'

export type AddressError = 'not-url' | 'not-https' | 'private-host' | 'credentials-in-url'

export function isFetchableCalendarUrl(raw: string): { ok: true; url: URL } | { ok: false; error: AddressError } {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return { ok: false, error: 'not-url' }
  }
  if (url.protocol !== 'https:') return { ok: false, error: 'not-https' }
  if (url.username || url.password) return { ok: false, error: 'credentials-in-url' }
  if (isPrivateHost(url.hostname)) return { ok: false, error: 'private-host' }
  return { ok: true, url }
}

/** The duplicate test (AC-1.6): URL parsing already lower-cases the host and drops a default port. */
export function addressKey(url: URL): string {
  const path = url.pathname.replace(/\/+$/, '')
  return `${url.protocol}//${url.host}${path}${url.search}`
}

export function canAdd(list: readonly CalendarEntry[], candidateKey: string, existingKeys: readonly string[]): 'ok' | 'duplicate' | 'ceiling' {
  if (existingKeys.includes(candidateKey)) return 'duplicate'
  if (list.filter((entry) => entry.enabled).length >= MAX_ENABLED_CALENDARS) return 'ceiling'
  return 'ok'
}
