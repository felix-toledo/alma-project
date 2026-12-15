import { afterEach, describe, expect, it, vi } from 'vitest'
import { commandEnv } from '../src/coordinator/tools/shell'
import type { ToolContext } from '../src/coordinator/tools/types'
import { ENGINE_PAUSE_MS, fetchUrlTool, htmlToText, isPrivateHost, parseBing, parseDuckDuckGo, parseDuckDuckGoLite, resetEnginePauses, webSearchTool } from '../src/coordinator/tools/web'

const addresses = vi.hoisted(() => ({ byName: {} as Record<string, string> }))
vi.mock('node:dns/promises', () => ({ lookup: async (name: string) => [{ address: addresses.byName[name] ?? '93.184.216.34', family: 4 }] }))

const ctx = { signal: new AbortController().signal } as ToolContext

describe('web tools', () => {
  it('reads DuckDuckGo results, skipping ads and unwrapping redirects', () => {
    const html = `
      <div class="result results_links result--ad"><a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Ad</a></div>
      <div class="result results_links web-result"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.espn.com.ar%2Friver&amp;rut=x">River &amp; <b>resultados</b></a>
        <a class="result__snippet" href="#">Sarmiento 1 - 1 River</a></div>
      <div class="result results_links web-result"><a class="result__a" href="https://www.ole.com.ar/river">Olé</a></div>`
    expect(parseDuckDuckGo(html)).toEqual([
      { title: 'River & resultados', url: 'https://www.espn.com.ar/river', snippet: 'Sarmiento 1 - 1 River' },
      { title: 'Olé', url: 'https://www.ole.com.ar/river', snippet: '' }
    ])
  })

  it('turns a page into readable lines', () => {
    const page = htmlToText('<html><head><title>River &aacute;</title><script>x()</script></head><body><nav>menú</nav><p>Mié. 14 de Oct.</p><div>Sarmiento&nbsp;1 - 1 River</div></body></html>')
    expect(page).toEqual({ title: 'River á', text: 'Mié. 14 de Oct.\nSarmiento 1 - 1 River' })
  })

  it('keeps fetches off this machine and the local network', () => {
    for (const host of ['localhost', '127.0.0.1', '192.168.0.10', '10.1.2.3', '172.20.0.1', '[::1]', 'printer.local']) expect(isPrivateHost(host)).toBe(true)
    for (const host of ['www.espn.com.ar', '8.8.8.8', '172.32.0.1']) expect(isPrivateHost(host)).toBe(false)
  })

  describe('fetch_url', () => {
    afterEach(() => {
      vi.unstubAllGlobals()
      addresses.byName = {}
    })

    it('does not send the request when a public name resolves inside the network', async () => {
      addresses.byName['evil.example'] = '192.168.1.5'
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)
      await expect(fetchUrlTool.run({ url: 'https://evil.example/x' }, ctx)).rejects.toThrow(/local network/)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('checks every redirect before following it', async () => {
      const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8123/api' } }))
      vi.stubGlobal('fetch', fetchMock)
      await expect(fetchUrlTool.run({ url: 'https://example.com/go' }, ctx)).rejects.toThrow(/local network/)
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('reads a page after a public redirect', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: '/final' } }))
        .mockResolvedValueOnce(new Response('<title>Hola</title><p>mundo</p>', { status: 200, headers: { 'content-type': 'text/html' } }))
      vi.stubGlobal('fetch', fetchMock)
      await expect(fetchUrlTool.run({ url: 'https://example.com/a' }, ctx)).resolves.toContain('mundo')
    })
  })

  it('keeps the provider keys out of commands the model runs', () => {
    const env = commandEnv({ PATH: '/bin', ANTHROPIC_API_KEY: 'a', meta_api_key: 'm', TELEGRAM_BOT_TOKEN: 't', HOME: '/h' })
    expect(env).toEqual({ PATH: '/bin', HOME: '/h', CI: '1', NO_COLOR: '1' })
  })

  it('AC-3.5 (044) commandEnv strips the search key variable names too', () => {
    const env = commandEnv({ PATH: '/bin', TAVILY_API_KEY: 't', exa_api_key: 'e', Brave_Api_Key: 'b', BRAVE_SEARCH_API_KEY_NOT_OURS: 'x', HOME: '/h' })
    expect(env).toEqual({ PATH: '/bin', HOME: '/h', BRAVE_SEARCH_API_KEY_NOT_OURS: 'x', CI: '1', NO_COLOR: '1' })
  })
})

const LITE = `<a rel="nofollow" href="https://lite.example/a" class='result-link'>Lite A</a></td></tr><tr><td class='result-snippet'>Snippet <b>A</b></td></tr>
<a rel="nofollow" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Flite.example%2Fb" class='result-link'>Lite B</a></td></tr>`
const BING = `<li class="b_algo" data-id><h2><a target="_blank" href="https://www.bing.com/ck/a?!&amp;&amp;p=1&amp;u=a1aHR0cHM6Ly9iaW5nLmV4YW1wbGUv&amp;ntb=1">Bing &#233;</a></h2><p class="b_lineclamp2">Resumen &#250;til</p></li>`

describe('web_search with three free engines (plan F4)', () => {
  const answers: Record<string, () => Response> = {}
  const calls: string[] = []
  const stub = () =>
    vi.stubGlobal('fetch', async (input: string | URL) => {
      const host = new URL(String(input)).host
      calls.push(host)
      return (answers[host] ?? (() => new Response('', { status: 500 })))()
    })
  const ddgBlocked = () => new Response('<html></html>', { status: 202 })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    for (const k of Object.keys(answers)) delete answers[k]
    calls.length = 0
    resetEnginePauses()
  })

  it('reads the lite page and the Bing page', () => {
    expect(parseDuckDuckGoLite(LITE)).toEqual([
      { title: 'Lite A', url: 'https://lite.example/a', snippet: 'Snippet A' },
      { title: 'Lite B', url: 'https://lite.example/b', snippet: '' }
    ])
    expect(parseBing(BING)).toEqual([{ title: 'Bing é', url: 'https://bing.example/', snippet: 'Resumen útil' }])
  })

  it('an HTTP 202 from DuckDuckGo is a block: the next engine answers, and the blocked one rests 30 minutes', async () => {
    vi.useFakeTimers()
    stub()
    answers['html.duckduckgo.com'] = ddgBlocked
    answers['lite.duckduckgo.com'] = () => new Response(LITE)
    await expect(webSearchTool.run({ query: 'river' }, ctx)).resolves.toContain('https://lite.example/a')
    expect(calls).toEqual(['html.duckduckgo.com', 'lite.duckduckgo.com'])
    calls.length = 0
    await webSearchTool.run({ query: 'river' }, ctx)
    expect(calls).toEqual(['lite.duckduckgo.com'])
    vi.advanceTimersByTime(ENGINE_PAUSE_MS + 1)
    calls.length = 0
    await webSearchTool.run({ query: 'river' }, ctx)
    expect(calls).toEqual(['html.duckduckgo.com', 'lite.duckduckgo.com'])
  })

  it('falls to the third engine when the first two are blocked or down', async () => {
    stub()
    answers['html.duckduckgo.com'] = () => new Response('<script src="/anomaly.js"></script>', { status: 200 })
    answers['lite.duckduckgo.com'] = () => new Response('', { status: 503 })
    answers['www.bing.com'] = () => new Response(BING)
    await expect(webSearchTool.run({ query: 'river' }, ctx)).resolves.toContain('https://bing.example/')
  })

  it('says it is blocked only when every engine is, and says "no results" when one really answered empty', async () => {
    stub()
    for (const host of ['html.duckduckgo.com', 'lite.duckduckgo.com', 'www.bing.com']) answers[host] = ddgBlocked
    await expect(webSearchTool.run({ query: 'x' }, ctx)).rejects.toThrow(/blocked[\s\S]*Add a Tavily or Brave key/)
    resetEnginePauses()
    answers['www.bing.com'] = () => new Response('<html>nothing</html>')
    await expect(webSearchTool.run({ query: 'x' }, ctx)).resolves.toContain('x')
  })
})
