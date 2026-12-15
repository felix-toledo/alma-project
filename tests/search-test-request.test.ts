import { afterEach, describe, expect, it, vi } from 'vitest'
import { SearchState } from '../src/coordinator/tools/search/state'
import { testSearchKey } from '../src/coordinator/tools/search/probe'

const KEY = 'test-key-not-real'
const signal = new AbortController().signal
const seen: string[] = []
const stub = (response: () => Response) =>
  vi.stubGlobal('fetch', async (url: string) => {
    seen.push(new URL(url).host)
    return response()
  })
afterEach(() => {
  vi.unstubAllGlobals()
  seen.length = 0
})

describe('Probar (044)', () => {
  it('AC-3.4 (044) Probar with a rejected key reports rejected, records it and stores nothing new', async () => {
    for (const status of [401, 403]) {
      const state = new SearchState()
      stub(() => new Response(`no ${KEY}`, { status }))
      const result = await testSearchKey('tavily', KEY, state, 'es', signal)
      expect(result).toEqual({ ok: false, kind: 'rejected' })
      expect(JSON.stringify(result)).not.toContain(KEY)
      expect(state.resting('tavily', KEY)).toBe(true)
    }
  })

  it('AC-3.4 (044) a working key reports ok and lifts an earlier rejection; a spent quota says quota', async () => {
    const state = new SearchState()
    state.mark('brave', KEY, 'rejected')
    // the rest is ignored by the test itself: the request is sent
    stub(() => Response.json({ web: { results: [{ title: 'E', url: 'https://e.example/' }] } }))
    expect(await testSearchKey('brave', KEY, state, 'en', signal)).toEqual({ ok: true })
    expect(state.resting('brave', KEY)).toBe(false)
    stub(() => new Response('', { status: 402 }))
    expect(await testSearchKey('brave', KEY, state, 'en', signal)).toEqual({ ok: false, kind: 'quota' })
    stub(() => Response.json({ web: { results: [] } }))
    expect(await testSearchKey('brave', KEY, state, 'en', signal)).toEqual({ ok: true })
  })

  it('AC-3.4 (044) no key saved gives ok false with no request sent', async () => {
    stub(() => new Response('', { status: 200 }))
    expect(await testSearchKey('brave', '', new SearchState(), 'es', signal)).toEqual({ ok: false })
    expect(await testSearchKey('tavily', '   ', new SearchState(), 'es', signal)).toEqual({ ok: false })
    expect(seen).toEqual([])
  })
})
