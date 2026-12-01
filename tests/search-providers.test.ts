import { afterEach, describe, expect, it, vi } from 'vitest'
import * as brave from '../src/coordinator/tools/search/brave'
import * as exa from '../src/coordinator/tools/search/exa'
import * as tavily from '../src/coordinator/tools/search/tavily'
import { Malformed, mapResults, resultsArray } from '../src/coordinator/tools/search/text'
import type { Step } from '../src/coordinator/tools/search/types'

describe('search result mapping (044)', () => {
  it('AC-1.4 (044) entities and tags in titles and snippets are decoded and stripped', () => {
    expect(mapResults([{ title: 'A &amp; <b>B</b> &#233; <i><u>x</u></i>', url: 'https://a.example/', snippet: '1 &lt; 2 <em>ok</em>&nbsp;fin' }], 5)).toEqual([
      { title: 'A & B é x', url: 'https://a.example/', snippet: '1 < 2 ok fin' }
    ])
  })

  it('AC-1.5 (044) only the first max_results are kept; results with no URL or a non-http(s) URL are dropped', () => {
    const items = [
      { title: 'js', url: 'javascript:alert(1)' },
      { title: 'file', url: 'file:///etc/passwd' },
      { title: 'empty', url: '' },
      { title: 'none' },
      { title: 'one', url: 'https://one.example/' },
      { title: 'two', url: 'http://two.example/' },
      { title: 'three', url: 'https://three.example/' }
    ]
    expect(mapResults(items, 2).map((r) => r.title)).toEqual(['one', 'two'])
    expect(mapResults(items, 10)).toHaveLength(3)
    expect(mapResults([{ title: 'x', url: 'https://x.example/' }], 3)[0].snippet).toBe('')
  })

  it('AC-1.6 (044) a missing results array or invalid JSON is a malformed failure, not "no results"', () => {
    for (const bad of [undefined, null, 'text', 3, {}, { results: 'no' }]) expect(() => resultsArray(bad, 'results')).toThrow(Malformed)
    expect(resultsArray({ results: [] }, 'results')).toEqual([])
    expect(resultsArray({ web: { results: [{ a: 1 }] } }, 'web.results')).toEqual([{ a: 1 }])
    expect(() => resultsArray({ web: {} }, 'web.results')).toThrow(Malformed)
  })
})

// Recorded from the shape in plan §10 (docs.tavily.com, 2026-11-28).
const TAVILY = {
  query: 'river',
  results: [
    { title: 'River &amp; <b>Plate</b>', url: 'https://t.example/a', content: 'Resumen &#233;', score: 0.9 },
    { title: 'Sin contenido', url: 'https://t.example/b' }
  ]
}
const KEY = 'test-key-not-real'
const fakeFetch = (response: () => Response | Promise<Response>) => {
  const seen: { url: string; init: RequestInit }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    seen.push({ url, init })
    return response()
  })
  return seen
}
const run = (step: Step, extra: Partial<{ max: number; language: 'es' | 'en'; signal: AbortSignal }> = {}) =>
  step.run('river', { max: 6, language: 'es', signal: new AbortController().signal, timeoutMs: 1000, ...extra })

describe('Tavily (044)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('AC-1.2 (044) Tavily request: POST, Bearer, query, max_results, basic depth, no answer requested; results mapped', () => {
    for (const [language, country] of [['es', 'argentina'], ['en', 'united states']] as const) {
      const { url, init } = tavily.request('river', { max: 10, language }, KEY)
      expect(url).toBe('https://api.tavily.com/search')
      expect(init.method).toBe('POST')
      expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`)
      expect(JSON.parse(String(init.body))).toEqual({ query: 'river', max_results: 10, search_depth: 'basic', country })
      expect(url + String(init.body)).not.toContain(KEY)
    }
    expect(tavily.parse(TAVILY, 6)).toEqual([
      { title: 'River & Plate', url: 'https://t.example/a', snippet: 'Resumen é' },
      { title: 'Sin contenido', url: 'https://t.example/b', snippet: '' }
    ])
    expect(tavily.parse(TAVILY, 1)).toHaveLength(1)
  })

  it('AC-1.6 (044) Tavily: a missing results array is malformed', async () => {
    expect(() => tavily.parse({}, 5)).toThrow(Malformed)
    fakeFetch(() => new Response('{"oops":1}'))
    expect(await run(tavily.step(KEY))).toEqual({ kind: 'failed', failure: 'malformed', status: 200 })
    fakeFetch(() => new Response('{"results": [tru'))
    expect(await run(tavily.step(KEY))).toMatchObject({ kind: 'failed', failure: 'malformed' })
  })

  it('AC-1.2 (044) Tavily step: results, empty, and statuses become failures that never carry the key', async () => {
    fakeFetch(() => Response.json(TAVILY))
    expect(await run(tavily.step(KEY))).toMatchObject({ kind: 'results' })
    fakeFetch(() => Response.json({ results: [] }))
    expect(await run(tavily.step(KEY))).toEqual({ kind: 'empty' })
    for (const [status, failure] of [[401, 'rejected'], [432, 'quota'], [429, 'quota'], [500, 'server']] as const) {
      fakeFetch(() => new Response(`bad key ${KEY}`, { status }))
      const result = await run(tavily.step(KEY))
      expect(result).toEqual({ kind: 'failed', failure, status })
      expect(JSON.stringify(result)).not.toContain(KEY)
    }
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed')
    })
    expect(await run(tavily.step(KEY))).toEqual({ kind: 'failed', failure: 'offline' })
    expect(tavily.step(KEY)).toMatchObject({ id: 'tavily', brand: 'Tavily', paid: false, emptyEndsChain: true })
  })
})

const BRAVE = { type: 'search', web: { results: [{ title: 'Brave &amp; <strong>one</strong>', url: 'https://b.example/1', description: 'Desc &#250;til' }, { title: 'Two', url: 'https://b.example/2' }] } }

describe('Brave (044)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('AC-1.1 (044) Brave request: GET, count, search_lang and country from the language, X-Subscription-Token; web.results mapped to the list', () => {
    for (const [language, lang, country] of [['es', 'es', 'AR'], ['en', 'en', 'US']] as const) {
      for (const max of [1, 10]) {
        const { url, init } = brave.request('río & más', { max, language }, KEY)
        const parsed = new URL(url)
        expect(`${parsed.origin}${parsed.pathname}`).toBe('https://api.search.brave.com/res/v1/web/search')
        expect(Object.fromEntries(parsed.searchParams)).toEqual({ q: 'río & más', count: String(max), search_lang: lang, country })
        expect(init.method ?? 'GET').toBe('GET')
        expect((init.headers as Record<string, string>)['X-Subscription-Token']).toBe(KEY)
        expect(url).not.toContain(KEY)
      }
    }
    expect(brave.parse(BRAVE, 6)).toEqual([
      { title: 'Brave & one', url: 'https://b.example/1', snippet: 'Desc útil' },
      { title: 'Two', url: 'https://b.example/2', snippet: '' }
    ])
    expect(brave.parse({ web: { results: [] } }, 6)).toEqual([])
  })

  it('AC-1.6 (044) Brave: no web key or no results array is malformed; the step maps statuses', async () => {
    expect(() => brave.parse({ type: 'search' }, 5)).toThrow(Malformed)
    fakeFetch(() => Response.json({ type: 'search' }))
    expect(await run(brave.step(KEY))).toMatchObject({ kind: 'failed', failure: 'malformed' })
    fakeFetch(() => Response.json(BRAVE))
    expect(await run(brave.step(KEY))).toMatchObject({ kind: 'results' })
    fakeFetch(() => new Response('', { status: 429 }))
    expect(await run(brave.step(KEY))).toEqual({ kind: 'failed', failure: 'quota', status: 429 })
    expect(brave.step(KEY)).toMatchObject({ id: 'brave', brand: 'Brave', paid: false, emptyEndsChain: true })
  })
})

const EXA = {
  requestId: 'r1',
  results: [
    { title: 'Exa &amp; <i>one</i>', url: 'https://e.example/1', highlights: ['First &#233;', 'second'], id: 'x' },
    { title: 'No highlights', url: 'https://e.example/2' },
    { title: 'Empty highlights', url: 'https://e.example/3', highlights: [] }
  ]
}

describe('Exa (044)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('AC-1.7 (044) Exa request: key header, query, max_results, short highlights only; results mapped', () => {
    const { url, init } = exa.request('river', { max: 7, language: 'es' }, KEY)
    expect(url).toBe('https://api.exa.ai/search')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>)['x-api-key']).toBe(KEY)
    const body = JSON.parse(String(init.body))
    expect(body).toEqual({ query: 'river', numResults: 7, contents: { highlights: { maxCharacters: 500 } } })
    expect(JSON.stringify(body)).not.toMatch(/"text"/)
    expect(url + String(init.body)).not.toContain(KEY)
    expect(exa.parse(EXA, 6)).toEqual([
      { title: 'Exa & one', url: 'https://e.example/1', snippet: 'First é second' },
      { title: 'No highlights', url: 'https://e.example/2', snippet: '' },
      { title: 'Empty highlights', url: 'https://e.example/3', snippet: '' }
    ])
  })

  it('AC-1.6 (044) Exa: a missing results array is malformed; 402 is a quota failure', async () => {
    expect(() => exa.parse({ requestId: 'r' }, 5)).toThrow(Malformed)
    fakeFetch(() => Response.json({}))
    expect(await run(exa.step(KEY))).toMatchObject({ kind: 'failed', failure: 'malformed' })
    fakeFetch(() => Response.json(EXA))
    expect(await run(exa.step(KEY))).toMatchObject({ kind: 'results' })
    fakeFetch(() => new Response('', { status: 402 }))
    expect(await run(exa.step(KEY))).toEqual({ kind: 'failed', failure: 'quota', status: 402 })
    expect(exa.step(KEY)).toMatchObject({ id: 'exa', brand: 'Exa', paid: false, emptyEndsChain: true })
  })
})

describe('keyed requests (044)', () => {
  it('a keyed request never follows a redirect, so the key header cannot reach another host', async () => {
    let init: RequestInit | undefined
    vi.stubGlobal('fetch', async (_url: string, i: RequestInit) => ((init = i), new Response('{}')))
    const { runKeyed } = await import('../src/coordinator/tools/search/keyed')
    await runKeyed({ url: 'https://k.example/', init: { headers: { 'x-api-key': 'k' } } }, { max: 3, language: 'en', signal: new AbortController().signal, timeoutMs: 1000 }, () => [])
    expect(init?.redirect).toBe('error')
    vi.unstubAllGlobals()
  })
})
