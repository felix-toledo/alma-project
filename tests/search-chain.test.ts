import { afterEach, describe, expect, it, vi } from 'vitest'
import { runChain } from '../src/coordinator/tools/search/chain'
import { searchKeyNotice } from '../src/coordinator/notices'
import type { SearchHost, Step, StepResult } from '../src/coordinator/tools/search/types'
import { SearchState } from '../src/coordinator/tools/search/state'
import { REST_MS, type FailureKind } from '../src/shared/search/rules'
import { ToolError, shownError, type ToolContext } from '../src/coordinator/tools/types'
import { resetEnginePauses, webSearchTool } from '../src/coordinator/tools/web'

vi.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '93.184.216.34', family: 4 }] }))

const LITE = `<a rel="nofollow" href="https://lite.example/a" class='result-link'>Lite A</a></td></tr><tr><td class='result-snippet'>Snippet A</td></tr>`
const answers: Record<string, () => Response> = {}
const calls: string[] = []
const stub = () =>
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const host = new URL(String(input)).host
    calls.push(host)
    return (answers[host] ?? (() => new Response('', { status: 500 })))()
  })
afterEach(() => {
  vi.unstubAllGlobals()
  for (const k of Object.keys(answers)) delete answers[k]
  calls.length = 0
  resetEnginePauses()
})

const bare = { signal: new AbortController().signal } as ToolContext
const emptySlots = { signal: bare.signal, settings: { providers: {} } } as unknown as ToolContext

// Characterization (T1): the keyless path already behaves this way, so these cannot fail first.
// Checked by temporarily reordering ENGINES and seeing them fail.
describe('keyless path stays as it is (044)', () => {
  for (const [name, ctx] of [['a context with only a signal', bare], ['settings with empty key slots', emptySlots]] as const) {
    it(`AC-2.8 (044) with no key and native off the call order and results equal the keyless path: ${name}`, async () => {
      stub()
      answers['html.duckduckgo.com'] = () => new Response('<html></html>', { status: 202 })
      answers['lite.duckduckgo.com'] = () => new Response(LITE)
      await expect(webSearchTool.run({ query: 'river' }, ctx)).resolves.toContain('https://lite.example/a')
      expect(calls).toEqual(['html.duckduckgo.com', 'lite.duckduckgo.com'])
      calls.length = 0
      await webSearchTool.run({ query: 'river' }, ctx)
      expect(calls).toEqual(['lite.duckduckgo.com'])
    })
  }

  it('BR-1 (044) web_search keeps its name, risk read, standalone, schema and description', () => {
    expect(webSearchTool.name).toBe('web_search')
    expect(webSearchTool.risk).toBe('read')
    expect(webSearchTool.standalone).toBe(true)
    expect(webSearchTool.description).toContain('Searches the internet and returns the first results')
    expect(webSearchTool.schema.safeParse({ query: 'x', max_results: 11 }).success).toBe(false)
    expect(webSearchTool.schema.safeParse({ query: 'x', max_results: 10 }).success).toBe(true)
    expect(webSearchTool.schema.safeParse({ query: '' }).success).toBe(false)
  })
})

describe('web_search through the chain with the keyless engines (044)', () => {
  it('AC-2.4 (044) every step failing is allFailed listing each cause, and addKeyHint when no key is stored', async () => {
    stub()
    answers['html.duckduckgo.com'] = () => new Response('', { status: 202 })
    answers['lite.duckduckgo.com'] = () => new Response('', { status: 503 })
    answers['www.bing.com'] = () => new Response('<script src="/anomaly.js"></script>')
    const error = await webSearchTool.run({ query: 'x' }, bare).catch((e: Error) => e)
    expect(error).toBeInstanceOf(ToolError)
    expect((error as ToolError).text.key).toBe('tool.web.addKeyHint')
    expect((error as ToolError).text.params?.tried).toBe('DuckDuckGo: blocked, DuckDuckGo lite: 503, Bing: blocked')
    expect(shownError(error as Error, 'es')).toContain('Agregá una key de Tavily o Exa')
  })

  it('AC-1.3 (044) a keyless answer ends with the via line naming the engine that answered', async () => {
    stub()
    answers['html.duckduckgo.com'] = () => new Response('', { status: 202 })
    answers['lite.duckduckgo.com'] = () => new Response(LITE)
    const out = await webSearchTool.run({ query: 'river' }, bare)
    // English like the rest of what the model reads (spec 025 AC-4.4)
    expect(out.trimEnd().endsWith('Results from DuckDuckGo lite.')).toBe(true)
  })
})

describe('keyed providers through web_search (044)', () => {
  const KEY = 'test-key-not-real'
  const settings = (keys: Partial<Record<'tavily' | 'exa' | 'brave', string>>) => ({ providers: { tavily: { apiKey: keys.tavily ?? '' }, exa: { apiKey: keys.exa ?? '' }, brave: { apiKey: keys.brave ?? '' } }, search: { native: { enabled: false, capUsd: 2 } } })
  const withKeys = (keys: Partial<Record<'tavily' | 'exa' | 'brave', string>>, extra: Partial<ToolContext> = {}) => ({ signal: bare.signal, language: 'en', settings: settings(keys), ...extra }) as unknown as ToolContext
  const tavilyOk = () => Response.json({ results: [{ title: 'T', url: 'https://t.example/', content: 'c' }] })
  const exaOk = () => Response.json({ results: [{ title: 'E', url: 'https://e.example/', highlights: ['h'] }] })
  const braveOk = () => Response.json({ web: { results: [{ title: 'B', url: 'https://b.example/', description: 'd' }] } })

  it('AC-1.3 (044) every provider answer is tool.web.results plus the via line, and Brave adds its attribution', async () => {
    stub()
    answers['api.tavily.com'] = tavilyOk
    answers['api.exa.ai'] = exaOk
    answers['api.search.brave.com'] = braveOk
    const t = await webSearchTool.run({ query: 'q' }, withKeys({ tavily: KEY, exa: KEY, brave: KEY }))
    expect(t).toContain('Web results for “q”')
    expect(t.trimEnd().endsWith('Results from Tavily.')).toBe(true)
    expect((await webSearchTool.run({ query: 'q' }, withKeys({ exa: KEY }))).trimEnd().endsWith('Results from Exa.')).toBe(true)
    const b = await webSearchTool.run({ query: 'q' }, withKeys({ brave: KEY }))
    expect(b.trimEnd().endsWith('Results from Brave.\nPowered by Brave')).toBe(true)
    expect(calls).toEqual(['api.tavily.com', 'api.exa.ai', 'api.search.brave.com'])
  })

  it('AC-2.1 (044) with keys, the order is Tavily, Exa, Brave, then the keyless engines; max_results still caps the list', async () => {
    stub()
    answers['html.duckduckgo.com'] = () => new Response('<div class="result web-result"><a class="result__a" href="https://a.example/x">T</a></div>')
    const ctx = withKeys({ tavily: KEY, exa: KEY, brave: KEY })
    await expect(webSearchTool.run({ query: 'q', max_results: 3 }, ctx)).resolves.toContain('Results from DuckDuckGo')
    expect(calls).toEqual(['api.tavily.com', 'api.exa.ai', 'api.search.brave.com', 'html.duckduckgo.com'])
  })

  it('AC-2.2 (044) a rejected Tavily key falls to Exa, and the result names Exa', async () => {
    stub()
    answers['api.tavily.com'] = () => new Response('', { status: 401 })
    answers['api.exa.ai'] = exaOk
    const out = await webSearchTool.run({ query: 'q' }, withKeys({ tavily: KEY, exa: KEY }))
    expect(out.trimEnd().endsWith('Results from Exa.')).toBe(true)
    expect(out).not.toContain('Tavily')
  })

  it('AC-2.4 (044) every step failing with a key stored says allFailed, not the add-a-key hint', async () => {
    stub()
    answers['api.tavily.com'] = () => new Response('', { status: 432 })
    for (const host of ['html.duckduckgo.com', 'lite.duckduckgo.com', 'www.bing.com']) answers[host] = () => new Response('', { status: 202 })
    const error = (await webSearchTool.run({ query: 'q' }, withKeys({ tavily: KEY })).catch((e: Error) => e)) as ToolError
    expect(error.text.key).toBe('tool.web.allFailed')
    expect(error.text.params?.tried).toBe('Tavily: 432, DuckDuckGo: blocked, DuckDuckGo lite: blocked, Bing: blocked')
  })

  it('BR-2 (044) no result, error text, console call or notice carries a key', async () => {
    const spies = (['log', 'warn', 'error', 'info'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    const notices: unknown[] = []
    const host = { state: new SearchState(), spend: { read: () => 0, add: () => undefined }, keyRejected: (p: unknown) => notices.push(p) }
    stub()
    answers['api.tavily.com'] = () => new Response(`unauthorized for ${KEY}`, { status: 401 })
    answers['api.exa.ai'] = () => Response.json({ results: [{ title: 'ok', url: 'https://e.example/' }] })
    const out = await webSearchTool.run({ query: 'q' }, withKeys({ tavily: KEY, exa: KEY }, { search: host }))
    expect(out).not.toContain(KEY)
    answers['api.exa.ai'] = () => new Response(`bad ${KEY}`, { status: 500 })
    for (const h of ['html.duckduckgo.com', 'lite.duckduckgo.com', 'www.bing.com']) answers[h] = () => new Response('', { status: 202 })
    const error = (await webSearchTool.run({ query: 'q' }, withKeys({ tavily: KEY, exa: KEY }, { search: host })).catch((e: Error) => e)) as Error
    expect(shownError(error, 'es') + error.message + JSON.stringify(notices) + JSON.stringify(spies.map((s) => s.mock.calls))).not.toContain(KEY)
    for (const spy of spies) spy.mockRestore()
  })
})

describe('rejected keys (044)', () => {
  const KEY = 'test-key-not-real'
  const make = () => {
    const told: string[] = []
    const host: SearchHost = { state: new SearchState(), spend: { read: () => 0, add: () => undefined }, keyRejected: (provider) => told.push(provider) }
    return { host, told }
  }
  const ctxWith = (key: string, host: SearchHost) =>
    ({ signal: bare.signal, language: 'en', search: host, settings: { providers: { tavily: { apiKey: key }, exa: { apiKey: '' }, brave: { apiKey: '' } } } }) as unknown as ToolContext
  const keyless = () => {
    answers['html.duckduckgo.com'] = () => new Response('<div class="result web-result"><a class="result__a" href="https://a.example/x">T</a></div>')
  }

  it('AC-2.5 (044) a 401 or 403 key is skipped until replaced or retested and the desktop is told once', async () => {
    const { host, told } = make()
    stub()
    keyless()
    answers['api.tavily.com'] = () => new Response('', { status: 403 })
    await webSearchTool.run({ query: 'q' }, ctxWith(KEY, host))
    await webSearchTool.run({ query: 'q' }, ctxWith(KEY, host))
    expect(calls.filter((c) => c === 'api.tavily.com')).toHaveLength(1)
    expect(told).toEqual(['tavily'])
    // replaced key: tried at once, and its own rejection is news again
    await webSearchTool.run({ query: 'q' }, ctxWith(`${KEY}-2`, host))
    expect(calls.filter((c) => c === 'api.tavily.com')).toHaveLength(2)
    expect(told).toEqual(['tavily', 'tavily'])
    expect(JSON.stringify(told)).not.toContain(KEY)
    // retested: clearing lifts the rest
    host.state.clear('tavily')
    answers['api.tavily.com'] = () => Response.json({ results: [{ title: 'T', url: 'https://t.example/' }] })
    await expect(webSearchTool.run({ query: 'q' }, ctxWith(`${KEY}-2`, host))).resolves.toContain('Results from Tavily')
  })

  it('AC-2.5 (044) a 429 is never "rejected": no notice, and it rests 30 minutes instead', async () => {
    const { host, told } = make()
    stub()
    keyless()
    answers['api.tavily.com'] = () => new Response('', { status: 429 })
    await webSearchTool.run({ query: 'q' }, ctxWith(KEY, host))
    await webSearchTool.run({ query: 'q' }, ctxWith(KEY, host))
    expect(told).toEqual([])
    expect(calls.filter((c) => c === 'api.tavily.com')).toHaveLength(1)
  })

  it('AC-2.5 (044) searchKeyNotice in both languages', () => {
    expect(searchKeyNotice('en', 'tavily')).toEqual({ title: 'Web search', body: 'Your Tavily key was rejected: search uses the next option until you replace it or test it again.' })
    expect(searchKeyNotice('es', 'exa').title).toBe('Búsqueda web')
    expect(searchKeyNotice('es', 'brave').body).toContain('Brave')
  })
})

describe('SearchState (044)', () => {
  it('AC-2.5 (044) SearchState: a rejected key rests until it is replaced, a cooldown rests 30 minutes and then ends, clear lifts it, mark reports rejected-now once', () => {
    let now = 1_000
    const state = new SearchState(() => now)
    expect(state.resting('tavily', 'k1')).toBe(false)
    expect(state.mark('tavily', 'k1', 'rejected')).toBe('rejected-now')
    expect(state.resting('tavily', 'k1')).toBe(true)
    expect(state.mark('tavily', 'k1', 'rejected')).toBe('none')
    now += 10 * REST_MS
    expect(state.resting('tavily', 'k1')).toBe(true)
    // a replaced key tries at once, and its own rejection is news again
    expect(state.resting('tavily', 'k2')).toBe(false)
    expect(state.mark('tavily', 'k2', 'rejected')).toBe('rejected-now')
    state.clear('tavily')
    expect(state.resting('tavily', 'k2')).toBe(false)
    // another step is untouched
    expect(state.resting('exa', 'k1')).toBe(false)

    // a 429 is a cooldown, never a rejection
    expect(state.mark('exa', 'k', 'quota')).toBe('rested')
    expect(state.resting('exa', 'k')).toBe(true)
    now += REST_MS - 1
    expect(state.resting('exa', 'k')).toBe(true)
    now += 2
    expect(state.resting('exa', 'k')).toBe(false)
    expect(state.mark('exa', 'k', 'timeout')).toBe('none')
    expect(state.resting('exa', 'k')).toBe(false)
    expect(state.mark('exa', 'k', 'server')).toBe('rested')
    state.reset()
    expect(state.resting('exa', 'k')).toBe(false)
  })
})

describe('runChain (044)', () => {
  const signal = new AbortController().signal
  const options = { max: 6, language: 'es' as const, signal }
  const R = (title: string): StepResult => ({ kind: 'results', results: [{ title, url: `https://${title}.example/`, snippet: '' }] })
  const mk = (id: Step['id'], answer: () => StepResult | Promise<StepResult>, extra: Partial<Step> = {}, log: string[] = []): Step => ({
    id,
    brand: id,
    paid: false,
    emptyEndsChain: true,
    run: async () => {
      log.push(id)
      return answer()
    },
    ...extra
  })
  const fail = (failure: FailureKind, status?: number): StepResult => ({ kind: 'failed', failure, status })

  it('AC-2.1 (044) the steps run in that order', async () => {
    const log: string[] = []
    const steps = [mk('tavily', () => fail('server', 500), {}, log), mk('exa', () => fail('quota', 429), {}, log), mk('brave', () => R('b'), {}, log), mk('duckduckgo', () => R('d'), {}, log)]
    const out = await runChain(steps, 'q', options, undefined)
    expect(log).toEqual(['tavily', 'exa', 'brave'])
    expect(out).toMatchObject({ kind: 'results', step: { id: 'brave' }, paidUsd: 0, capSkipped: false })
  })

  it('AC-2.2 (044) 401, 403, 429, 5xx, timeout, malformed and a block each move to the next step, and the result names the one that answered', async () => {
    const failures: [FailureKind, number | undefined][] = [['rejected', 401], ['rejected', 403], ['quota', 429], ['server', 503], ['timeout', undefined], ['malformed', 200], ['blocked', 202]]
    for (const [failure, status] of failures) {
      const out = await runChain([mk('tavily', () => fail(failure, status)), mk('bing', () => R('ok'))], 'q', options, undefined)
      expect(out).toMatchObject({ kind: 'results', step: { id: 'bing' } })
    }
  })

  it('AC-2.3 (044) a keyed or native empty answer ends the chain with noResults; a keyless empty still lets the next engine try', async () => {
    const log: string[] = []
    expect(await runChain([mk('tavily', () => ({ kind: 'empty' }), {}, log), mk('duckduckgo', () => R('d'), {}, log)], 'q', options, undefined)).toEqual({ kind: 'empty' })
    expect(log).toEqual(['tavily'])
    log.length = 0
    const keyless = { emptyEndsChain: false }
    const out = await runChain([mk('duckduckgo', () => ({ kind: 'empty' }), keyless, log), mk('duckduckgo-lite', () => R('l'), keyless, log)], 'q', options, undefined)
    expect(log).toEqual(['duckduckgo', 'duckduckgo-lite'])
    expect(out).toMatchObject({ kind: 'results', step: { id: 'duckduckgo-lite' } })
    // an empty answer somewhere and failures after it is still an honest "no results"
    expect(await runChain([mk('duckduckgo', () => ({ kind: 'empty' }), keyless), mk('bing', () => fail('blocked', 202), keyless)], 'q', options, undefined)).toEqual({ kind: 'empty' })
  })

  it('AC-2.4 (044) every step failing is allFailed listing each cause', async () => {
    const steps = [mk('tavily', () => fail('rejected', 401), { key: 'k' }), mk('duckduckgo', () => fail('blocked', 202)), mk('bing', () => fail('timeout')), mk('duckduckgo-lite', () => fail('malformed', 200)), mk('exa', () => fail('offline'))]
    expect(await runChain(steps, 'q', options, undefined)).toEqual({
      kind: 'allFailed',
      tried: [
        { brand: 'tavily', cause: '401' },
        { brand: 'duckduckgo', cause: 'blocked' },
        { brand: 'bing', cause: 'timeout' },
        { brand: 'duckduckgo-lite', cause: 'bad response' },
        { brand: 'exa', cause: 'offline' }
      ],
      keyStored: true
    })
    const keyless = await runChain([mk('duckduckgo', () => fail('blocked', 202))], 'q', options, undefined)
    expect(keyless).toMatchObject({ kind: 'allFailed', keyStored: false })
  })

  it('AC-2.6 (044) a cancel aborts the request in flight and no further step runs', async () => {
    const before = new AbortController()
    before.abort()
    const log: string[] = []
    await expect(runChain([mk('tavily', () => R('a'), {}, log)], 'q', { ...options, signal: before.signal }, undefined)).rejects.toThrow()
    expect(log).toEqual([])
    const during = new AbortController()
    const steps = [
      mk('tavily', () => fail('server', 500), {}, log),
      mk('exa', () => {
        during.abort()
        throw new DOMException('aborted', 'AbortError')
      }, {}, log),
      mk('brave', () => R('b'), {}, log)
    ]
    await expect(runChain(steps, 'q', { ...options, signal: during.signal }, undefined)).rejects.toThrow(/abort/i)
    expect(log).toEqual(['tavily', 'exa'])
  })

  it('AC-2.7 (044) offline fails fast, and one silent step shortens the next ones to 5 s', async () => {
    const seen: number[] = []
    const spy = (id: Step['id'], answer: StepResult): Step => ({ ...mk(id, () => answer), run: async (_q, o) => (seen.push(o.timeoutMs), answer) })
    await runChain([spy('tavily', fail('timeout')), spy('exa', fail('server', 500)), spy('brave', fail('offline')), spy('bing', fail('blocked', 202))], 'q', options, undefined)
    expect(seen).toEqual([20_000, 5_000, 5_000, 5_000])
    seen.length = 0
    // a step that answers with a status does not shorten the next one
    await runChain([spy('tavily', fail('rejected', 401)), spy('exa', fail('quota', 429)), spy('bing', fail('blocked', 202))], 'q', options, undefined)
    expect(seen).toEqual([20_000, 20_000, 20_000])
  })
})
