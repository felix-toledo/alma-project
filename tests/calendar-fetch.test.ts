import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchCalendarText, FETCH_LIMITS } from '../src/coordinator/calendar/fetch'

const ICS = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n'
const SENTINEL = 'https://sentinel.example.com/private/SENTINELKEY/basic.ics'
const ok = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, headers: { 'content-type': 'text/calendar' }, ...init })
const redirect = (to: string, status = 302) => new Response(null, { status, headers: { location: to } })

afterEach(() => vi.useRealTimers())

describe('fetching a calendar address', () => {
  it('returns the text of a calendar', async () => {
    const fetch = vi.fn(async () => ok(ICS))
    expect(await fetchCalendarText(SENTINEL, { fetch })).toEqual({ ok: true, text: ICS })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('AC-1.2 (050) redirects are re-checked on every hop (max 3) and a hop to a private host is refused', async () => {
    const hops = ['https://b.example.com/x.ics', 'https://c.example.com/x.ics', 'https://d.example.com/x.ics']
    let n = 0
    const chain = vi.fn(async () => (n < hops.length ? redirect(hops[n++]) : ok(ICS)))
    expect(await fetchCalendarText('https://a.example.com/x.ics', { fetch: chain })).toEqual({ ok: true, text: ICS })
    n = 0
    const four = vi.fn(async () => redirect(`https://h${n++}.example.com/x.ics`))
    expect(await fetchCalendarText('https://a.example.com/x.ics', { fetch: four })).toEqual({ ok: false, reason: 'unreachable' })
    expect(four).toHaveBeenCalledTimes(4)
    const toPrivate = vi.fn(async () => redirect('https://192.168.0.5/x.ics'))
    expect(await fetchCalendarText('https://a.example.com/x.ics', { fetch: toPrivate })).toEqual({ ok: false, reason: 'private-host' })
    expect(toPrivate).toHaveBeenCalledTimes(1)
    const toHttp = vi.fn(async () => redirect('http://b.example.com/x.ics'))
    expect(await fetchCalendarText('https://a.example.com/x.ics', { fetch: toHttp })).toEqual({ ok: false, reason: 'not-https' })
    const relative = vi.fn(async (url: string) => (url.endsWith('/next.ics') ? ok(ICS) : redirect('/next.ics')))
    expect(await fetchCalendarText('https://a.example.com/x.ics', { fetch: relative as never })).toEqual({ ok: true, text: ICS })
    expect(await fetchCalendarText('https://127.0.0.1/x.ics', { fetch: vi.fn() })).toEqual({ ok: false, reason: 'private-host' })
  })

  it('AC-1.2 (050) a 500, a timeout and an offline fetch map to unreachable and offline and never repeat the address', async () => {
    const results = [
      await fetchCalendarText(SENTINEL, { fetch: async () => new Response('boom', { status: 500 }) }),
      await fetchCalendarText(SENTINEL, {
        fetch: async () => {
          throw new TypeError(`fetch failed: ${SENTINEL}`)
        }
      }),
      await fetchCalendarText(SENTINEL, { fetch: async () => ok('<html>login</html>', { headers: { 'content-type': 'text/html' } }) }),
      await fetchCalendarText(SENTINEL, { fetch: async () => new Response('gone', { status: 404 }) })
    ]
    expect(results).toEqual([
      { ok: false, reason: 'unreachable' },
      { ok: false, reason: 'offline' },
      { ok: false, reason: 'not-a-calendar' },
      { ok: false, reason: 'not-found' }
    ])
    expect(JSON.stringify(results)).not.toContain('SENTINELKEY')
    vi.useFakeTimers()
    const hung = fetchCalendarText(SENTINEL, { fetch: (_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))) })
    await vi.advanceTimersByTimeAsync(FETCH_LIMITS.timeoutMs + 10)
    expect(await hung).toEqual({ ok: false, reason: 'unreachable' })
  })

  it('AC-6.7 (050) a response over 5 MiB stops being read', async () => {
    let pulled = 0
    const chunk = new Uint8Array(1024 * 1024).fill(65)
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++
        controller.enqueue(chunk)
      }
    })
    const result = await fetchCalendarText(SENTINEL, { fetch: async () => new Response(stream, { status: 200 }) })
    expect(result).toEqual({ ok: false, reason: 'too-large' })
    expect(pulled).toBeLessThanOrEqual(8)
    const declared = await fetchCalendarText(SENTINEL, { fetch: async () => ok(ICS, { headers: { 'content-length': String(FETCH_LIMITS.maxBytes + 1) } }) })
    expect(declared).toEqual({ ok: false, reason: 'too-large' })
  })

  it('a caller that aborts gets an unreachable result and no throw', async () => {
    const controller = new AbortController()
    controller.abort()
    const fetch = (_url: string, init?: RequestInit) => (init?.signal?.aborted ? Promise.reject(new DOMException('aborted', 'AbortError')) : Promise.resolve(ok(ICS)))
    expect(await fetchCalendarText(SENTINEL, { fetch: fetch as never, signal: controller.signal })).toEqual({ ok: false, reason: 'unreachable' })
  })
})
