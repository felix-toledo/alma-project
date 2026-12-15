import { isFetchableCalendarUrl } from '../../shared/calendar/address'
import type { CalendarAddError } from '../../shared/calendar/types'

/** Technical safety bounds (plan §9 item 2): constants in one place. */
export const FETCH_LIMITS = { timeoutMs: 15_000, maxBytes: 5 * 1024 * 1024, maxRedirects: 3 } as const

/** `not-found` is a 404 or 410: the secret address was reset (AC-6.5). Never carries the address. */
export type FetchFailure = Exclude<CalendarAddError, 'duplicate' | 'ceiling' | 'no-secure-storage'> | 'not-found'
export type FetchResult = { ok: true; text: string } | { ok: false; reason: FetchFailure }

export interface FetchDeps {
  fetch(url: string, init?: RequestInit): Promise<Response>
  signal?: AbortSignal
}

async function readCapped(response: Response): Promise<string | null> {
  const declared = Number(response.headers.get('content-length') ?? 0)
  if (declared > FETCH_LIMITS.maxBytes) {
    await response.body?.cancel().catch(() => {})
    return null
  }
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > FETCH_LIMITS.maxBytes) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks))
}

/** One guarded download: https, no private host on any hop, at most 3 redirects, a size cap while streaming and a time cap (AC-1.2, AC-6.7). */
export async function fetchCalendarText(address: string, deps: FetchDeps): Promise<FetchResult> {
  const timer = new AbortController()
  const timeout = setTimeout(() => timer.abort(), FETCH_LIMITS.timeoutMs)
  const signal = deps.signal ? AbortSignal.any([timer.signal, deps.signal]) : timer.signal
  try {
    let target = address
    for (let hop = 0; hop <= FETCH_LIMITS.maxRedirects; hop++) {
      const checked = isFetchableCalendarUrl(target)
      if (!checked.ok) return { ok: false, reason: checked.error }
      const response = await deps.fetch(checked.url.href, { redirect: 'manual', signal, headers: { accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1' } })
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        await response.body?.cancel().catch(() => {})
        if (!location) return { ok: false, reason: 'unreachable' }
        try {
          target = new URL(location, checked.url).href
        } catch {
          return { ok: false, reason: 'unreachable' }
        }
        continue
      }
      if (response.status === 404 || response.status === 410) return { ok: false, reason: 'not-found' }
      if (!response.ok) return { ok: false, reason: 'unreachable' }
      const text = await readCapped(response)
      if (text === null) return { ok: false, reason: 'too-large' }
      if (!text.trimStart().startsWith('BEGIN:VCALENDAR')) return { ok: false, reason: 'not-a-calendar' }
      return { ok: true, text }
    }
    return { ok: false, reason: 'unreachable' }
  } catch (error) {
    // A time-out or an abort is "unreachable"; any other failure to connect is "offline". The error text is dropped: it can hold the address.
    const aborted = signal.aborted || (error instanceof DOMException && error.name === 'AbortError')
    return { ok: false, reason: aborted ? 'unreachable' : 'offline' }
  } finally {
    clearTimeout(timeout)
  }
}
