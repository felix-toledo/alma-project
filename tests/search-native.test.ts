import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runChain } from '../src/coordinator/tools/search/chain'
import { SearchState } from '../src/coordinator/tools/search/state'
import { capReached } from '../src/shared/search/rules'
import { SearchSpendStore } from '../src/coordinator/tools/search/spend'
import type { SearchHost, Step } from '../src/coordinator/tools/search/types'

const sdk = vi.hoisted(() => ({ create: vi.fn(), made: [] as unknown[] }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: sdk.create }
    constructor(options?: unknown) {
      sdk.made.push(options)
    }
  }
}))
vi.mock('node:dns/promises', () => ({ lookup: async () => [{ address: '93.184.216.34', family: 4 }] }))

import { ToolError, type ToolContext } from '../src/coordinator/tools/types'
import { webSearchTool, resetEnginePauses } from '../src/coordinator/tools/web'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alma-search-spend-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('search spend and the monthly cap (044)', () => {
  it('AC-4.5 (044) SearchSpendStore reads and adds per month, a new month starts at zero, a missing file reads as zero, writes are atomic', () => {
    const file = join(dir, 'search-spend.json')
    const store = new SearchSpendStore(file)
    expect(store.read('2026-11')).toBe(0)
    store.add('2026-11', 0.01)
    store.add('2026-11', 0.01)
    expect(new SearchSpendStore(file).read('2026-11')).toBeCloseTo(0.02, 10)
    expect(store.read('2026-12')).toBe(0)
    store.add('2026-12', 0.05)
    expect(store.read('2026-11')).toBe(0)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ month: '2026-12', usd: 0.05 })
    expect(readdirSync(dir)).toEqual(['search-spend.json'])
    for (const junk of ['not json', '{"month":3,"usd":"x"}', '{"month":"2026-12","usd":-4}', 'null', '']) {
      writeFileSync(file, junk)
      // fail closed: a file that exists but cannot be read counts as the cap reached
      expect(capReached(new SearchSpendStore(file).read('2026-12'), 2)).toBe(true)
    }
    // a corrupt file does not stop a new spend from being counted
    new SearchSpendStore(file).add('2026-12', 0.1)
    expect(new SearchSpendStore(file).read('2026-12')).toBe(0.1)
  })

  const resultsStep = (usd: number, hold?: Promise<void>): Step => ({ id: 'native-anthropic', brand: 'Anthropic', paid: true, emptyEndsChain: true, run: async () => (await hold, { kind: 'results', results: [{ title: 'P', url: 'https://p.example/', snippet: '' }], usd }) })
  const plainOptions = { max: 5, language: 'en' as const, signal: new AbortController().signal, capUsd: 0.02 }

  it('AC-4.5 (044) a spend file that cannot be written does not lose the results, and the cap still holds this session', async () => {
    const host: SearchHost = { state: new SearchState(), spend: { read: () => 0, add: () => { throw new Error('EPERM') } }, keyRejected: () => undefined }
    const step = resultsStep(0.01)
    expect(await runChain([step], 'q', plainOptions, host)).toMatchObject({ kind: 'results', paidUsd: 0.01 })
    expect(await runChain([step], 'q', plainOptions, host)).toMatchObject({ kind: 'results' })
    expect(await runChain([step], 'q', plainOptions, host)).toMatchObject({ kind: 'allFailed' })
  })

  it('AC-4.5 (044) a billed empty or failed answer is counted', async () => {
    let total = 0
    const host: SearchHost = { state: new SearchState(), spend: { read: () => total, add: (_m, usd) => void (total += usd) }, keyRejected: () => undefined }
    const empty: Step = { id: 'native-anthropic', brand: 'Anthropic', paid: true, emptyEndsChain: true, run: async () => ({ kind: 'empty', usd: 0.01 }) }
    const failed: Step = { id: 'native-anthropic', brand: 'Anthropic', paid: true, emptyEndsChain: true, run: async () => ({ kind: 'failed', failure: 'malformed', usd: 0.005 }) }
    expect(await runChain([empty], 'q', plainOptions, host)).toEqual({ kind: 'empty' })
    await runChain([failed], 'q', plainOptions, host)
    expect(total).toBeCloseTo(0.015, 10)
    expect(await runChain([empty], 'q', plainOptions, host)).toEqual({ kind: 'empty' })
    expect(await runChain([empty], 'q', plainOptions, host)).toMatchObject({ kind: 'allFailed' })
  })

  it('AC-4.5 (044) parallel paid calls reserve their cost, so they cannot overshoot the cap together', async () => {
    let total = 0
    const host: SearchHost = { state: new SearchState(), spend: { read: () => total, add: (_m, usd) => void (total += usd) }, keyRejected: () => undefined }
    let release = (): void => undefined
    const hold = new Promise<void>((r) => (release = r))
    const step = resultsStep(0.01, hold)
    const runs = [1, 2, 3].map(() => runChain([step], 'q', { ...plainOptions, capUsd: 0.02 }, host))
    release()
    const kinds = (await Promise.all(runs)).map((o) => o.kind)
    expect(kinds.filter((k) => k === 'results')).toHaveLength(2)
  })

  it('AC-4.5 (044) at the monthly cap the paid step is skipped with the capReached note; below it the spend is added', async () => {
    const spent: [string, number][] = []
    let total = 1.99
    const host: SearchHost = { state: new SearchState(), spend: { read: () => total, add: (m, usd) => (spent.push([m, usd]), (total += usd)) }, keyRejected: () => undefined }
    const options = { max: 5, language: 'en' as const, signal: new AbortController().signal, capUsd: 2 }
    const ran: string[] = []
    const paid: Step = { id: 'native-anthropic', brand: 'Anthropic', paid: true, emptyEndsChain: true, run: async () => (ran.push('paid'), { kind: 'results', results: [{ title: 'P', url: 'https://p.example/', snippet: '' }], usd: 0.01 }) }
    const free: Step = { id: 'bing', brand: 'Bing', paid: false, emptyEndsChain: false, run: async () => (ran.push('free'), { kind: 'results', results: [{ title: 'F', url: 'https://f.example/', snippet: '' }] }) }
    const first = await runChain([paid, free], 'q', options, host)
    expect(first).toMatchObject({ kind: 'results', step: { id: 'native-anthropic' }, paidUsd: 0.01, capSkipped: false })
    expect(spent).toHaveLength(1)
    // now exactly at the cap: the paid step is skipped, the next answers, and the outcome says why
    const second = await runChain([paid, free], 'q', options, host)
    expect(second).toMatchObject({ kind: 'results', step: { id: 'bing' }, paidUsd: 0, capSkipped: true })
    expect(ran).toEqual(['paid', 'free'])
    expect(spent).toHaveLength(1)
  })
})

// Shapes recorded in plan §10 (platform.claude.com web-search-tool, 2026-11-28).
const answer = (results: unknown[], usage = { input_tokens: 1000, output_tokens: 100 }) => ({
  content: [
    { type: 'text', text: 'Searching' },
    { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'river' } },
    { type: 'web_search_tool_result', tool_use_id: 's1', content: results }
  ],
  usage
})
const hit = (title: string, url: string) => ({ type: 'web_search_result', title, url, page_age: 'April 30, 2025', encrypted_content: 'ENC' })

describe('Anthropic native search (044)', () => {
  const memory = { read: (): number => 0, add: vi.fn() }
  const host = (cap = 0, spent = cap): SearchHost => ({ state: new SearchState(), spend: { read: () => spent, add: memory.add }, keyRejected: () => undefined })
  const ctx = (patch: { enabled?: boolean; key?: string; search?: SearchHost; company?: unknown } = {}) =>
    ({
      signal: new AbortController().signal,
      language: 'en',
      search: patch.search ?? host(),
      company: patch.company,
      settings: {
        providers: { anthropic: { apiKey: patch.key ?? 'test-key-not-real' }, tavily: { apiKey: '' }, exa: { apiKey: '' }, brave: { apiKey: '' } },
        search: { native: { enabled: patch.enabled ?? true, capUsd: 2 } }
      }
    }) as unknown as ToolContext
  const stubFetch = () => vi.stubGlobal('fetch', async () => new Response('<div class="result web-result"><a class="result__a" href="https://d.example/x">D</a></div>'))
  beforeEach(() => {
    sdk.create.mockReset()
    sdk.made.length = 0
    memory.add.mockReset()
    vi.stubEnv('ANTHROPIC_API_KEY', '')
    stubFetch()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    resetEnginePauses()
  })

  it('AC-4.1 (044) the Anthropic step makes one separate Messages request with the web_search server tool and max_uses 1; the conversation own request is not touched', async () => {
    sdk.create.mockResolvedValue(answer([hit('Claude Shannon', 'https://en.wikipedia.org/wiki/Claude_Shannon'), hit('Bad', 'javascript:x')]))
    const out = await webSearchTool.run({ query: 'river' }, ctx())
    expect(sdk.create).toHaveBeenCalledTimes(1)
    const body = sdk.create.mock.calls[0][0]
    expect(body.tools).toEqual([{ type: 'web_search_20260209', name: 'web_search', max_uses: 1, allowed_callers: ['direct'] }])
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'web_search' })
    expect(JSON.stringify(body.messages)).toContain('river')
    expect(out).toContain('1. Claude Shannon\n   https://en.wikipedia.org/wiki/Claude_Shannon')
    expect(out).not.toContain('javascript:')
    expect(out.trimEnd().endsWith('Results from Anthropic.')).toBe(true)
    expect(sdk.made).toEqual([{ apiKey: 'test-key-not-real' }])
  })

  it('AC-4.1 (044) no Anthropic key (and none in the environment) means no native step', async () => {
    await webSearchTool.run({ query: 'river' }, ctx({ key: '' }))
    expect(sdk.create).not.toHaveBeenCalled()
  })

  it('AC-4.4 (044) an error object inside an HTTP 200 is a step failure, and the next step answers', async () => {
    for (const code of ['too_many_requests', 'invalid_tool_input', 'max_uses_exceeded', 'query_too_long', 'request_too_large', 'unavailable']) {
      sdk.create.mockResolvedValueOnce(answer({ type: 'web_search_tool_result_error', error_code: code } as never))
      const out = await webSearchTool.run({ query: 'river' }, ctx({ search: host() }))
      expect(out.trimEnd().endsWith('Results from DuckDuckGo.')).toBe(true)
    }
    // an empty list is an honest empty answer: it ends the chain
    sdk.create.mockResolvedValueOnce(answer([]))
    await expect(webSearchTool.run({ query: 'river' }, ctx({ search: host() }))).resolves.toBe('No results for “river”.')
  })

  it('AC-4.4 (044) an HTTP error from the SDK is a failure that names the status, never the key', async () => {
    sdk.create.mockRejectedValue(Object.assign(new Error('401 invalid x-api-key test-key-not-real'), { status: 401 }))
    const out = await webSearchTool.run({ query: 'river' }, ctx())
    expect(out.trimEnd().endsWith('Results from DuckDuckGo.')).toBe(true)
    vi.stubGlobal('fetch', async () => new Response('', { status: 202 }))
    resetEnginePauses()
    const error = (await webSearchTool.run({ query: 'river' }, ctx({ search: host() })).catch((e: Error) => e)) as ToolError
    expect(error.text.params?.tried).toMatch(/^Anthropic: 401, /)
    expect(error.message).not.toContain('test-key-not-real')
  })

  it('AC-4.3 (044) native off (the default) tries no native step and sends no request to the model provider for search', async () => {
    const out = await webSearchTool.run({ query: 'river' }, ctx({ enabled: false }))
    expect(sdk.create).not.toHaveBeenCalled()
    expect(sdk.made).toEqual([])
    expect(out.trimEnd().endsWith('Results from DuckDuckGo.')).toBe(true)
  })

  it('AC-4.5 (044) at the monthly cap the paid step is skipped with the capReached note; below it the cost is counted', async () => {
    sdk.create.mockResolvedValue(answer([hit('A', 'https://a.example/')]))
    const atCap = await webSearchTool.run({ query: 'river' }, ctx({ search: host(2, 2) }))
    expect(sdk.create).not.toHaveBeenCalled()
    expect(atCap).toContain('The monthly cap for paid search was reached; the next option was used.')
    expect(atCap).toContain('Results from DuckDuckGo.')
    await webSearchTool.run({ query: 'river' }, ctx({ search: host(2, 1.5) }))
    expect(sdk.create).toHaveBeenCalledTimes(1)
    // USD 0.01 per search (plan §10) plus 1000 input and 100 output tokens at the Anthropic list price
    const [, usd] = memory.add.mock.calls[0]
    expect(usd).toBeCloseTo(0.01 + (1000 * 5 + 100 * 25) / 1_000_000, 10)
  })

  it('AC-4.5 (044) a company agent search also lands in the company budget; another agent adds nothing to any company', async () => {
    sdk.create.mockResolvedValue(answer([hit('A', 'https://a.example/')]))
    const recordSpendUsd = vi.fn()
    const company = { company: { id: 'acme' }, memberId: 'ana', engine: { recordSpendUsd } }
    await webSearchTool.run({ query: 'river' }, ctx({ company }))
    expect(recordSpendUsd).toHaveBeenCalledTimes(1)
    const [co, member, usd] = recordSpendUsd.mock.calls[0]
    expect([co, member]).toEqual([{ id: 'acme' }, 'ana'])
    expect(usd).toBeCloseTo(0.01 + (1000 * 5 + 100 * 25) / 1_000_000, 10)
    await webSearchTool.run({ query: 'river' }, ctx())
    expect(recordSpendUsd).toHaveBeenCalledTimes(1)
    // a free answer costs nothing
    await webSearchTool.run({ query: 'river' }, ctx({ company, enabled: false }))
    expect(recordSpendUsd).toHaveBeenCalledTimes(1)
  })
})
