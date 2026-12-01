// Independent verification of spec 044 (web search providers): written from the spec, trying to break the implementation.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sdk = vi.hoisted(() => ({ create: vi.fn() }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: sdk.create }
  }
}))
vi.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '93.184.216.34', family: 4 }] }))

import { SearchSpendStore } from '../src/coordinator/tools/search/spend'
import { SearchState } from '../src/coordinator/tools/search/state'
import type { SearchHost } from '../src/coordinator/tools/search/types'
import { ToolError, shownError, type ToolContext } from '../src/coordinator/tools/types'
import { resetEnginePauses, webSearchTool } from '../src/coordinator/tools/web'
import { REST_MS } from '../src/shared/search/rules'

type Slot = 'tavily' | 'exa' | 'brave'
const DDG = '<div class="result web-result"><a class="result__a" href="https://ddg.example/x">D</a></div>'
const LITE = `<a rel="nofollow" href="https://lite.example/a" class='result-link'>Lite A</a></td></tr><tr><td class='result-snippet'>S</td></tr>`
const tavilyOk = () => Response.json({ results: [{ title: 'T', url: 'https://t.example/', content: 'c' }] })
const exaOk = () => Response.json({ results: [{ title: 'E', url: 'https://e.example/', highlights: ['h'] }] })

let answers: Record<string, (init?: RequestInit) => Response | Promise<Response>> = {}
let seen: { url: string; init?: RequestInit }[] = []
const calls = () => seen.map((s) => new URL(s.url).host)
const stub = () =>
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    seen.push({ url: String(input), init })
    // like undici: an invalid header value throws a TypeError that quotes the value
    new Headers(init?.headers as ConstructorParameters<typeof Headers>[0])
    const answer = answers[new URL(String(input)).host]
    return answer ? answer(init) : new Response('', { status: 500 })
  })

beforeEach(() => {
  answers = {}
  seen = []
  sdk.create.mockReset()
  stub()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
  resetEnginePauses()
})

const signal = new AbortController().signal
const settings = (keys: Partial<Record<Slot, string>>, search = { native: { enabled: false, capUsd: 2 } }, anthropic = '') => ({
  providers: { tavily: { apiKey: keys.tavily ?? '' }, exa: { apiKey: keys.exa ?? '' }, brave: { apiKey: keys.brave ?? '' }, anthropic: { apiKey: anthropic } },
  search
})
const ctx = (keys: Partial<Record<Slot, string>>, extra: Record<string, unknown> = {}) => ({ signal, language: 'en', settings: settings(keys), ...extra }) as unknown as ToolContext
const host = (state = new SearchState(), keyRejected = vi.fn()): SearchHost => ({ state, spend: { read: () => 0, add: () => undefined }, keyRejected })

describe('chain order and fallbacks (044)', () => {
  for (const status of [401, 402, 403, 404, 429, 432, 433, 500, 503]) {
    it(`AC-2.1 AC-2.2 (044) every keyed provider answering ${status} falls through Tavily, Exa, Brave, then DuckDuckGo`, async () => {
      for (const h of ['api.tavily.com', 'api.exa.ai', 'api.search.brave.com']) answers[h] = () => new Response('', { status })
      answers['html.duckduckgo.com'] = () => new Response(DDG)
      const out = await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'k1', exa: 'k2', brave: 'k3' }))
      expect(calls()).toEqual(['api.tavily.com', 'api.exa.ai', 'api.search.brave.com', 'html.duckduckgo.com'])
      expect(out).toContain('https://ddg.example/x')
    })
  }

  it('AC-2.1 (044) only the configured keys are tried: Brave alone, then the keyless chain down to Bing', async () => {
    answers['api.search.brave.com'] = () => new Response('', { status: 500 })
    answers['html.duckduckgo.com'] = () => new Response('', { status: 202 })
    answers['lite.duckduckgo.com'] = () => new Response('', { status: 202 })
    answers['www.bing.com'] = () => new Response('<li class="b_algo"><h2><a href="https://bing.example/z">Z</a></h2></li>')
    const out = await webSearchTool.run({ query: 'q' }, ctx({ brave: 'k3' }))
    expect(calls()).toEqual(['api.search.brave.com', 'html.duckduckgo.com', 'lite.duckduckgo.com', 'www.bing.com'])
    expect(out).toContain('Results from Bing.')
  })

  it('AC-2.1 (044) slots that are empty, whitespace or missing are not keys: no request goes to a keyed host', async () => {
    answers['html.duckduckgo.com'] = () => new Response(DDG)
    const noSlots = { signal, language: 'en', settings: { providers: { tavily: { apiKey: '   ' }, exa: {} } } } as unknown as ToolContext
    await webSearchTool.run({ query: 'q' }, noSlots)
    expect(calls()).toEqual(['html.duckduckgo.com'])
  })

  it('AC-3.3 (044) a key pasted with surrounding whitespace is sent trimmed', async () => {
    answers['api.tavily.com'] = tavilyOk
    await webSearchTool.run({ query: 'q' }, ctx({ tavily: '  tvly-abc \n' }))
    expect(((seen[0].init?.headers ?? {}) as Record<string, string>).Authorization).toBe('Bearer tvly-abc')
  })

  it('AC-2.3 (044) an honest empty answer from the first key ends the chain: no later provider, no keyless call', async () => {
    answers['api.tavily.com'] = () => Response.json({ results: [] })
    answers['api.exa.ai'] = exaOk
    await expect(webSearchTool.run({ query: 'q' }, ctx({ tavily: 'k1', exa: 'k2' }))).resolves.toBe('No results for “q”.')
    expect(calls()).toEqual(['api.tavily.com'])
  })

  it('AC-1.6 (044) odd bodies are failures, not "no results": null, a string, an object without results, an array, a non-JSON page, an empty body', async () => {
    for (const body of ['null', '"x"', '{}', '{"results":null}', '{"results":{}}', '[]', '<html>oops</html>', '']) {
      seen = []
      answers['api.tavily.com'] = () => new Response(body, { status: 200 })
      answers['api.exa.ai'] = exaOk
      const out = await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'k1', exa: 'k2' }))
      expect(out, body).toContain('Results from Exa.')
      expect(calls(), body).toEqual(['api.tavily.com', 'api.exa.ai'])
    }
  })

  it('AC-1.5 (044) hostile items are dropped one by one: nulls, numbers, javascript: and data: URLs, relative URLs, missing fields', async () => {
    answers['api.tavily.com'] = () =>
      Response.json({
        results: [null, 7, 'x', [], {}, { url: 'javascript:alert(1)', title: 'j' }, { url: 'data:text/html,hi', title: 'd' }, { url: '/relative', title: 'r' }, { url: 'ftp://f.example/', title: 'f' }, { url: 'https://ok.example/', title: 'ok' }, { url: 'HTTP://UP.example/', title: 'up' }]
      })
    const out = await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'k1' }))
    expect(out).toContain('https://ok.example/')
    expect(out).toContain('HTTP://UP.example/')
    for (const bad of ['javascript:', 'data:', '/relative', 'ftp://']) expect(out).not.toContain(bad)
  })

  it('AC-1.5 (044) a huge answer (5000 results) is cut to max_results and the numbering is 1..max', async () => {
    answers['api.tavily.com'] = () => Response.json({ results: Array.from({ length: 5000 }, (_, i) => ({ title: `T${i}`, url: `https://h${i}.example/`, content: 'c' })) })
    const out = await webSearchTool.run({ query: 'q', max_results: 3 }, ctx({ tavily: 'k1' }))
    expect(out).toContain('3. T2')
    expect(out).not.toContain('4. ')
    expect(out).not.toContain('T3')
  })

  it('AC-1.5 (044) default max is 6 and Brave/Exa/Tavily receive it', async () => {
    answers['api.tavily.com'] = () => new Response('', { status: 500 })
    answers['api.exa.ai'] = () => new Response('', { status: 500 })
    answers['api.search.brave.com'] = () => new Response('', { status: 500 })
    await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'a', exa: 'b', brave: 'c' })).catch(() => undefined)
    expect(JSON.parse(String(seen[0].init?.body)).max_results).toBe(6)
    expect(JSON.parse(String(seen[1].init?.body)).numResults).toBe(6)
    expect(new URL(seen[2].url).searchParams.get('count')).toBe('6')
  })

  // Real bug found 2026-12-01: decodeEntities (src/coordinator/tools/search/text.ts:6) throws RangeError on an out-of-range numeric entity, so one odd result
  // makes the whole provider "malformed" (AC-1.6 reserves that for bad JSON or a missing array). `it.fails` keeps the suite green; flip to `it` when fixed.
  it('AC-1.4 (044) a hostile numeric entity (out of the Unicode range) does not turn a good answer into a provider failure', async () => {
    answers['api.tavily.com'] = () =>
      Response.json({ results: [{ title: 'A &#1114112; B', url: 'https://one.example/', content: 'x &#xFFFFFFFF; y' }, { title: 'Fine', url: 'https://two.example/', content: 'ok' }] })
    answers['api.exa.ai'] = exaOk
    const out = await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'k1', exa: 'k2' }))
    expect(out).toContain('Results from Tavily.')
    expect(out).toContain('https://two.example/')
  })

  it('AC-2.4 (044) with every step failing and keys stored, the error lists each provider with a short cause and no addKeyHint', async () => {
    answers['api.tavily.com'] = () => new Response('', { status: 401 })
    answers['api.exa.ai'] = () => new Response('', { status: 429 })
    answers['html.duckduckgo.com'] = () => new Response('', { status: 202 })
    answers['lite.duckduckgo.com'] = () => new Response('', { status: 500 })
    answers['www.bing.com'] = () => new Response('', { status: 503 })
    const error = (await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'k1', exa: 'k2' })).catch((e: Error) => e)) as ToolError
    expect(error).toBeInstanceOf(ToolError)
    expect(error.text.key).toBe('tool.web.allFailed')
    expect(error.text.params?.tried).toBe('Tavily: 401, Exa: 429, DuckDuckGo: blocked, DuckDuckGo lite: 500, Bing: 503')
  })

  it('AC-2.6 (044) a run cancelled while the first provider is in flight aborts it and tries nothing else', async () => {
    const ac = new AbortController()
    answers['api.tavily.com'] = () => {
      ac.abort()
      throw new DOMException('aborted', 'AbortError')
    }
    answers['api.exa.ai'] = exaOk
    await expect(webSearchTool.run({ query: 'q' }, { ...ctx({ tavily: 'k1', exa: 'k2' }), signal: ac.signal } as ToolContext)).rejects.toThrow()
    expect(calls()).toEqual(['api.tavily.com'])
  })

  it('AC-2.6 (044) an already cancelled run sends no request at all', async () => {
    const ac = new AbortController()
    ac.abort()
    await expect(webSearchTool.run({ query: 'q' }, { ...ctx({ tavily: 'k1' }), signal: ac.signal } as ToolContext)).rejects.toThrow()
    expect(seen).toEqual([])
  })

  it('AC-2.2 (044) a timeout on a keyed provider moves on (the request is aborted by its own timer)', async () => {
    answers['api.tavily.com'] = () => {
      throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })
    }
    answers['api.exa.ai'] = exaOk
    expect(await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'k1', exa: 'k2' }))).toContain('Results from Exa.')
  })
})

describe('a wrong key is reported once and skipped (044 AC-2.5)', () => {
  it('AC-2.5 (044) a 401 notifies once, later searches skip that key without a request, a replaced key is tried again', async () => {
    const keyRejected = vi.fn()
    const search = host(new SearchState(), keyRejected)
    answers['api.tavily.com'] = () => new Response('', { status: 401 })
    answers['api.exa.ai'] = exaOk
    for (let i = 0; i < 3; i++) await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'bad', exa: 'k2' }, { search }))
    expect(keyRejected).toHaveBeenCalledTimes(1)
    expect(keyRejected).toHaveBeenCalledWith('tavily')
    expect(calls().filter((h) => h === 'api.tavily.com')).toHaveLength(1)
    // replaced by another bad key: tried once more, and reported again
    await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'bad2', exa: 'k2' }, { search }))
    expect(calls().filter((h) => h === 'api.tavily.com')).toHaveLength(2)
    expect(keyRejected).toHaveBeenCalledTimes(2)
    // replaced by a good key: answers, and a later 401 would be news again
    answers['api.tavily.com'] = tavilyOk
    expect(await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'good', exa: 'k2' }, { search }))).toContain('Results from Tavily.')
  })

  it('AC-2.5 (044) 403 counts like 401; a 429 or 500 is not a rejection and never raises the notice', async () => {
    const keyRejected = vi.fn()
    answers['api.tavily.com'] = () => new Response('', { status: 403 })
    answers['api.exa.ai'] = () => new Response('', { status: 429 })
    answers['api.search.brave.com'] = () => new Response('', { status: 500 })
    answers['html.duckduckgo.com'] = () => new Response(DDG)
    await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'a', exa: 'b', brave: 'c' }, { search: host(new SearchState(), keyRejected) }))
    expect(keyRejected.mock.calls).toEqual([['tavily']])
  })

  it('AC-2.5 (044) two rejected providers are each reported once; the rejection of one does not hide the other', async () => {
    const keyRejected = vi.fn()
    const search = host(new SearchState(), keyRejected)
    answers['api.tavily.com'] = () => new Response('', { status: 401 })
    answers['api.exa.ai'] = () => new Response('', { status: 403 })
    answers['html.duckduckgo.com'] = () => new Response(DDG)
    for (let i = 0; i < 2; i++) await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'a', exa: 'b' }, { search }))
    expect(keyRejected.mock.calls).toEqual([['tavily'], ['exa']])
  })

  it('AC-2.5 (044) when every key is resting the keyless engines still answer (BR-3)', async () => {
    const search = host()
    answers['api.tavily.com'] = () => new Response('', { status: 401 })
    answers['html.duckduckgo.com'] = () => new Response(DDG)
    await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'a' }, { search }))
    seen = []
    expect(await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'a' }, { search }))).toContain('Results from DuckDuckGo.')
    expect(calls()).toEqual(['html.duckduckgo.com'])
  })

  it('Q15 (044) a 429 rests the provider 30 minutes (skipped at 29:59, tried at 30:00); a rejected key is not time based', async () => {
    let now = 1_000_000
    const search = host(new SearchState(() => now))
    answers['api.tavily.com'] = () => new Response('', { status: 429 })
    answers['api.exa.ai'] = exaOk
    const run = () => webSearchTool.run({ query: 'q' }, ctx({ tavily: 'a', exa: 'b' }, { search }))
    await run()
    seen = []
    now += REST_MS - 1
    await run()
    expect(calls()).toEqual(['api.exa.ai'])
    seen = []
    now += 1
    await run()
    expect(calls()).toEqual(['api.tavily.com', 'api.exa.ai'])
  })
})

describe('a key never appears anywhere (044 BR-2, AC-3.1)', () => {
  const KEY = 'SECRET-KEY-do-not-leak-0123456789'
  const scenarios: [string, (h: string) => Response | Promise<Response>][] = [
    ['401 echoing the key in the body', () => new Response(`bad key ${KEY}`, { status: 401 })],
    ['500 echoing the key', () => new Response(`oops ${KEY}`, { status: 500 })],
    ['200 malformed JSON echoing the key', () => new Response(`{"results": ${KEY}`)],
    ['200 JSON with the key in an unrelated field', () => Response.json({ echo: KEY, results: null })],
    [
      'a network error whose message quotes the key',
      () => {
        throw new TypeError(`fetch failed for ${KEY}`)
      }
    ]
  ]
  for (const [name, answer] of scenarios) {
    it(`BR-2 (044) ${name}: not in the error, its params, the shown text, any log, any URL or any body`, async () => {
      const logs = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
      for (const h of ['api.tavily.com', 'api.exa.ai', 'api.search.brave.com']) answers[h] = answer as never
      const error = (await webSearchTool.run({ query: 'q' }, ctx({ tavily: KEY, exa: KEY, brave: KEY })).catch((e: Error) => e)) as ToolError
      expect(error).toBeInstanceOf(ToolError)
      const text = [error.message, JSON.stringify(error.text), shownError(error, 'es'), shownError(error, 'en'), String(error.cause ?? ''), JSON.stringify(Object.getOwnPropertyNames(error).map((p) => String((error as never)[p])))].join('\n')
      expect(text).not.toContain(KEY)
      for (const spy of logs) expect(JSON.stringify(spy.mock.calls)).not.toContain(KEY)
      for (const s of seen) {
        expect(s.url).not.toContain(KEY)
        expect(String(s.init?.body ?? '')).not.toContain(KEY)
      }
    })
  }

  it('BR-2 (044) a key with a newline inside (a bad paste) fails that step quietly, the chain goes on, and the key is not quoted', async () => {
    answers['api.tavily.com'] = tavilyOk
    answers['html.duckduckgo.com'] = () => new Response(DDG)
    const out = await webSearchTool.run({ query: 'q' }, ctx({ tavily: 'abc\ndef-SECRETPART' }))
    expect(out).toContain('Results from DuckDuckGo.')
    expect(out).not.toContain('SECRETPART')
  })

  it('BR-2 (044) a result that happens to contain the key text is data, but the via and error lines never add it', async () => {
    answers['api.exa.ai'] = () => new Response('', { status: 401 })
    answers['html.duckduckgo.com'] = () => new Response('', { status: 202 })
    answers['lite.duckduckgo.com'] = () => new Response('', { status: 202 })
    answers['www.bing.com'] = () => new Response('', { status: 202 })
    const error = (await webSearchTool.run({ query: `find ${KEY}` }, ctx({ exa: KEY })).catch((e: Error) => e)) as ToolError
    // the query is the model's own text; the key must still not be in the cause list
    expect(String(error.text.params?.tried)).not.toContain(KEY)
  })
})

describe('blocked keyless engine pause (044 precondition, BR-3)', () => {
  it('AC-2.8 (044) a 202 pauses DuckDuckGo html for 30 minutes (skipped at 29:59, asked again after)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-01T10:00:00Z'))
    answers['html.duckduckgo.com'] = () => new Response('', { status: 202 })
    answers['lite.duckduckgo.com'] = () => new Response(LITE)
    const run = () => webSearchTool.run({ query: 'q' }, ctx({}))
    await run()
    seen = []
    vi.setSystemTime(new Date('2026-12-01T10:29:59Z'))
    await run()
    expect(calls()).toEqual(['lite.duckduckgo.com'])
    seen = []
    vi.setSystemTime(new Date('2026-12-01T10:30:01Z'))
    await run()
    expect(calls()).toEqual(['html.duckduckgo.com', 'lite.duckduckgo.com'])
  })

  it('AC-2.8 (044) 403, 429 and a captcha page also pause; a plain 500 does not', async () => {
    for (const [status, body, paused] of [[403, '', true], [429, '', true], [200, '<form class="captcha">', true], [500, '', false]] as const) {
      resetEnginePauses()
      seen = []
      answers['html.duckduckgo.com'] = () => new Response(body, { status })
      answers['lite.duckduckgo.com'] = () => new Response(LITE)
      await webSearchTool.run({ query: 'q' }, ctx({}))
      seen = []
      await webSearchTool.run({ query: 'q' }, ctx({}))
      expect(calls().includes('html.duckduckgo.com'), `${status}`).toBe(!paused)
    }
  })

  it('AC-2.8 (044) a paused engine is not hit by another run, and a good page on a recovered engine clears nothing it should not', async () => {
    answers['html.duckduckgo.com'] = () => new Response('', { status: 202 })
    answers['lite.duckduckgo.com'] = () => new Response('', { status: 202 })
    answers['www.bing.com'] = () => new Response('', { status: 202 })
    const first = (await webSearchTool.run({ query: 'q' }, ctx({})).catch((e: Error) => e)) as ToolError
    expect(first.text.key).toBe('tool.web.addKeyHint')
    seen = []
    const second = (await webSearchTool.run({ query: 'q' }, ctx({})).catch((e: Error) => e)) as ToolError
    // all three are resting: no request leaves, the same message returns at once
    expect(seen).toEqual([])
    expect(second.text.key).toBe('tool.web.addKeyHint')
    expect(second.text.params?.tried).toBe('DuckDuckGo: blocked, DuckDuckGo lite: blocked, Bing: blocked')
  })
})

describe('the spend cap stops the native paid search (044 AC-4.5, Q5)', () => {
  let dir = ''
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'alma-verify-044-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const hit = { type: 'web_search_result', title: 'A', url: 'https://a.example/', page_age: null, encrypted_content: 'E' }
  const answer = () => ({ content: [{ type: 'web_search_tool_result', tool_use_id: 's', content: [hit] }], usage: { input_tokens: 1000, output_tokens: 100 } })
  const nativeCtx = (spend: SearchSpendStore, capUsd: number) =>
    ({
      signal,
      language: 'en',
      search: { state: new SearchState(), spend, keyRejected: () => undefined },
      settings: settings({}, { native: { enabled: true, capUsd } }, 'ant-key')
    }) as unknown as ToolContext

  it('AC-4.5 (044) with a real spend file the cap is crossed after a few searches and then no request goes to the model provider', async () => {
    answers['html.duckduckgo.com'] = () => new Response(DDG)
    sdk.create.mockImplementation(async () => answer())
    const spend = new SearchSpendStore(join(dir, 'search-spend.json'))
    const c = nativeCtx(spend, 0.03)
    const outs: string[] = []
    for (let i = 0; i < 5; i++) outs.push(await webSearchTool.run({ query: 'q' }, c))
    expect(sdk.create).toHaveBeenCalledTimes(2)
    expect(outs[0]).toContain('Results from Anthropic.')
    expect(outs[1]).toContain('Results from Anthropic.')
    for (const late of outs.slice(2)) {
      expect(late).toContain('monthly cap')
      expect(late).toContain('Results from DuckDuckGo.')
    }
  })

  it('AC-4.5 (044) a cap of 0 never lets the paid step run', async () => {
    answers['html.duckduckgo.com'] = () => new Response(DDG)
    sdk.create.mockImplementation(async () => answer())
    await webSearchTool.run({ query: 'q' }, nativeCtx(new SearchSpendStore(join(dir, 's.json')), 0))
    expect(sdk.create).not.toHaveBeenCalled()
  })

  it('AC-4.5 (044) a failed native step costs nothing and does not count toward the cap', async () => {
    answers['html.duckduckgo.com'] = () => new Response(DDG)
    sdk.create.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }))
    const spend = new SearchSpendStore(join(dir, 's.json'))
    await webSearchTool.run({ query: 'q' }, nativeCtx(spend, 2))
    expect(spend.read(new Date().toISOString().slice(0, 7))).toBe(0)
  })

  it('AC-4.3 (044) native on but no Anthropic key and none in the environment: no request, no cap note', async () => {
    answers['html.duckduckgo.com'] = () => new Response(DDG)
    const prev = process.env.ANTHROPIC_API_KEY
    delete process.env.ANTHROPIC_API_KEY
    try {
      const c = { ...nativeCtx(new SearchSpendStore(join(dir, 's.json')), 2), settings: settings({}, { native: { enabled: true, capUsd: 2 } }, '') } as unknown as ToolContext
      const out = await webSearchTool.run({ query: 'q' }, c)
      expect(sdk.create).not.toHaveBeenCalled()
      expect(out).not.toContain('cap')
    } finally {
      if (prev !== undefined) process.env.ANTHROPIC_API_KEY = prev
    }
  })

  it('AC-4.4 (044) the paid step failing with a status leaves a key-free cause and DuckDuckGo answers', async () => {
    answers['html.duckduckgo.com'] = () => new Response(DDG)
    sdk.create.mockRejectedValue(Object.assign(new Error('401 ant-key'), { status: 401 }))
    const out = await webSearchTool.run({ query: 'q' }, nativeCtx(new SearchSpendStore(join(dir, 's.json')), 2))
    expect(out).toContain('Results from DuckDuckGo.')
    expect(out).not.toContain('ant-key')
  })
})
