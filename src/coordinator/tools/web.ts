import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import * as z from 'zod/v4'
import type { Language } from '../../shared/i18n/language'
import { translate } from '../../shared/i18n/messages'
import { hasKey } from '../../shared/attach/readers'
import { failureKind, planSteps } from '../../shared/search/rules'
import * as brave from './search/brave'
import { runChain } from './search/chain'
import { anthropicStep } from './search/native'
import * as exa from './search/exa'
import * as tavily from './search/tavily'
import { decodeEntities, stripTags } from './search/text'
import type { SearchResult, Step } from './search/types'
import { defineTool, languageOf, ToolError, toolText, truncateMiddle, type ToolContext } from './types'

// No API key needed: three free engines tried in turn (a blocked one rests 30 minutes), and plain page fetches with a browser user agent.
// ponytail: scraped HTML, no key; Brave/Tavily with a key is spec 044.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'
const TIMEOUT_MS = 20_000
const MAX_REDIRECTS = 5

/** DuckDuckGo's region (`kl`) and the page language `fetch_url` asks for follow the app language (spec 025 BR-24). */
export const ddgRegion = (language: Language): string => (language === 'en' ? 'us-en' : 'ar-es')
export const acceptLanguage = (language: Language): string => (language === 'en' ? 'en-US,en;q=0.9,es;q=0.6' : 'es-AR,es;q=0.9,en;q=0.6')


/** Readable text of a page: drops scripts, styles and navigation, keeps one line per block. */
export function htmlToText(html: string): { title: string; text: string } {
  const title = stripTags(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '')
  const text = decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|head|nav|footer|iframe|template)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/tr|\/h\d|\/section|\/article|\/table)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n[\s]*/g, '\n')
    .trim()
  return { title, text }
}

export type { SearchResult }

/** Results from DuckDuckGo's HTML page (ads skipped; redirect links unwrapped). */
export function parseDuckDuckGo(html: string): SearchResult[] {
  const results: SearchResult[] = []
  for (const block of html.split(/<div[^>]+class="[^"]*\bresult\b/).slice(1)) {
    if (/result--ad/.test(block.slice(0, 200))) continue
    const link = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block)
    if (!link) continue
    let url = decodeEntities(link[1])
    const redirect = /[?&]uddg=([^&]+)/.exec(url)
    if (redirect) url = decodeURIComponent(redirect[1])
    if (url.startsWith('//')) url = `https:${url}`
    if (!/^https?:\/\//.test(url) || /duckduckgo\.com\/y\.js/.test(url)) continue
    const snippet = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(block)?.[1] ?? ''
    results.push({ title: stripTags(link[2]), url, snippet: stripTags(snippet) })
  }
  return results
}

/** Results from DuckDuckGo's lite page (a table: one `result-link` and one `result-snippet` per result). */
export function parseDuckDuckGoLite(html: string): SearchResult[] {
  const results: SearchResult[] = []
  const links = [...html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>/g)]
  links.forEach((link, i) => {
    let url = decodeEntities(link[1])
    const redirect = /[?&]uddg=([^&]+)/.exec(url)
    if (redirect) url = decodeURIComponent(redirect[1])
    if (url.startsWith('//')) url = `https:${url}`
    if (!/^https?:\/\//.test(url) || /duckduckgo\.com\/y\.js/.test(url)) return
    const after = html.slice(link.index + link[0].length, links[i + 1]?.index)
    const snippet = /class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/.exec(after)?.[1] ?? ''
    results.push({ title: stripTags(link[2]), url, snippet: stripTags(snippet) })
  })
  return results
}

/** Bing wraps each link in a click tracker whose `u` parameter is the target as `a1` + base64url. */
function unwrapBing(href: string): string {
  const u = /[?&]u=a1([\w-]+)/.exec(href)?.[1]
  return u ? Buffer.from(u, 'base64url').toString('utf8') : href
}

/** Results from Bing's HTML page (tracking links unwrapped). */
export function parseBing(html: string): SearchResult[] {
  const results: SearchResult[] = []
  for (const block of html.split(/<li class="b_algo"/).slice(1)) {
    const link = /<h2[^>]*><a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(block)
    if (!link) continue
    const url = unwrapBing(decodeEntities(link[1]))
    if (!/^https?:\/\//.test(url)) continue
    const snippet = /<p class="b_lineclamp\d*"[^>]*>([\s\S]*?)<\/p>/.exec(block)?.[1] ?? ''
    results.push({ title: stripTags(link[2]), url, snippet: stripTags(snippet) })
  }
  return results
}

/** The agent reads files too: keep page fetches off this machine and the local network. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true
  const version = isIP(host)
  if (version === 4) {
    const [a, b] = host.split('.').map(Number)
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
  }
  if (version === 6) return host === '::1' || host === '::' || /^(fc|fd|fe80)/.test(host) || host.startsWith('::ffff:')
  return false
}

async function get(url: string, signal: AbortSignal, init: RequestInit = {}, timeoutMs = TIMEOUT_MS): Promise<Response> {
  try {
    return await fetch(url, {
      redirect: 'follow',
      ...init,
      headers: { 'User-Agent': UA, ...init.headers },
      signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
    })
  } catch (error) {
    throw new ToolError('tool.web.connect', { error: (error as Error).message }, { cause: error })
  }
}

/** Refuses a name that is private as written or that DNS resolves to a private address (a public name pointing inside). */
async function assertPublic(url: URL): Promise<void> {
  if (isPrivateHost(url.hostname)) throw new ToolError('tool.web.private')
  if (isIP(url.hostname.replace(/^\[|\]$/g, ''))) return
  const addresses = await lookup(url.hostname, { all: true }).catch(() => [])
  if (addresses.some((a) => isPrivateHost(a.address))) throw new ToolError('tool.web.privateDns')
}

/**
 * Fetches a public page following redirects by hand, so every hop is checked before a request leaves, not after.
 * ponytail: the name is resolved here and again by fetch, so DNS rebinding between the two can still slip through;
 * pin the resolved address with a custom undici dispatcher if that ever matters.
 */
async function getPublic(first: URL, signal: AbortSignal, init: RequestInit): Promise<Response> {
  let url = first
  for (let hop = 0; ; hop++) {
    await assertPublic(url)
    const response = await get(url.href, signal, { ...init, redirect: 'manual' })
    const location = response.headers.get('location')
    if (response.status < 300 || response.status >= 400 || !location) return response
    if (hop >= MAX_REDIRECTS) throw new ToolError('tool.web.redirectLoop')
    url = new URL(location, url)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ToolError('tool.web.redirectScheme')
  }
}

/** A free search engine: how to ask it and how to read its page. No key; all scraped HTML. */
interface Engine {
  name: 'duckduckgo' | 'duckduckgo-lite' | 'bing'
  brand: string
  request(query: string, language: Language): { url: string; init: RequestInit }
  parse(html: string): SearchResult[]
}

const form = { 'Content-Type': 'application/x-www-form-urlencoded' }
// No Accept-Language on DuckDuckGo: it answers that with its anti-bot page.
export const ENGINES: readonly Engine[] = [
  {
    name: 'duckduckgo',
    brand: 'DuckDuckGo',
    request: (q, l) => ({ url: 'https://html.duckduckgo.com/html/', init: { method: 'POST', headers: form, body: new URLSearchParams({ q, kl: ddgRegion(l) }) } }),
    parse: parseDuckDuckGo
  },
  {
    name: 'duckduckgo-lite',
    brand: 'DuckDuckGo lite',
    request: (q, l) => ({ url: 'https://lite.duckduckgo.com/lite/', init: { method: 'POST', headers: form, body: new URLSearchParams({ q, kl: ddgRegion(l) }) } }),
    parse: parseDuckDuckGoLite
  },
  {
    name: 'bing',
    brand: 'Bing',
    request: (q, l) => ({ url: `https://www.bing.com/search?${new URLSearchParams({ q, setlang: l === 'en' ? 'en' : 'es' })}`, init: { headers: { 'Accept-Language': acceptLanguage(l) } } }),
    parse: parseBing
  }
]

/** How long an engine that blocked us is left alone. */
export const ENGINE_PAUSE_MS = 30 * 60_000
const pausedUntil = new Map<string, number>()
export const resetEnginePauses = (): void => pausedUntil.clear()

/** An anti-bot answer: DuckDuckGo says 202 (or an `anomaly` page), others 403/429 or a captcha. */
export const isBlocked = (status: number, html: string): boolean => status === 202 || status === 403 || status === 429 || /anomaly\.js|anomaly-modal|captcha/i.test(html)

/** A keyless engine as a chain step: it keeps its own 30-minute rest, and an empty page lets the next engine try (AC-2.8). */
function engineStep(engine: Engine): Step {
  return {
    id: engine.name,
    brand: engine.brand,
    paid: false,
    emptyEndsChain: false,
    async run(query, { max, language, signal, timeoutMs }) {
      if ((pausedUntil.get(engine.name) ?? 0) > Date.now()) return { kind: 'failed', failure: 'blocked' }
      try {
        const { url, init } = engine.request(query, language)
        const response = await get(url, signal, init, timeoutMs)
        const html = await response.text()
        const results = response.ok ? engine.parse(html).slice(0, max) : []
        if (results.length) return { kind: 'results', results }
        if (isBlocked(response.status, html)) {
          pausedUntil.set(engine.name, Date.now() + ENGINE_PAUSE_MS)
          return { kind: 'failed', failure: 'blocked', status: response.status }
        }
        return response.ok ? { kind: 'empty' } : { kind: 'failed', failure: failureKind({ status: response.status }), status: response.status }
      } catch (error) {
        if (signal.aborted) throw error
        const cause = (error as { cause?: Error }).cause
        return { kind: 'failed', failure: failureKind({ threw: cause?.name === 'TimeoutError' ? 'timeout' : 'network' }) }
      }
    }
  }
}

/**
 * The steps this run can try, in the order `planSteps` gives: the keyed providers whose key is saved, then the keyless engines.
 * A context without `settings` (tests, old callers) simply has no keys (AC-2.8).
 */
function searchSteps(ctx: ToolContext): Step[] {
  const providers = ctx.settings?.providers
  const available = new Map<string, Step>(ENGINES.map((engine) => [engine.name, engineStep(engine)]))
  const keys = { tavily: false, exa: false, brave: false }
  for (const [slot, make] of [['tavily', tavily.step], ['exa', exa.step], ['brave', brave.step]] as const) {
    const key = providers?.[slot]?.apiKey?.trim()
    if (!key) continue
    keys[slot] = true
    available.set(slot, make(key))
  }
  // Paid native search is opt-in (AC-4.3). Vercel's is left out: see spec 044 AC-4.2 [gap].
  const nativeEnabled = ctx.settings?.search?.native?.enabled === true
  const anthropic = nativeEnabled && !!providers?.anthropic && hasKey(ctx.settings, 'anthropic', process.env)
  if (anthropic) available.set('native-anthropic', anthropicStep(providers.anthropic.apiKey.trim()))
  const plan = planSteps({ keys, nativeEnabled, nativeKeys: { anthropic, vercel: false } })
  return plan.flatMap((id) => available.get(id) ?? [])
}

export const webSearchTool = defineTool({
  name: 'web_search',
  description:
    'Searches the internet and returns the first results (title, link and summary). Use it for anything current or outside the user\'s computer: news, sports results, weather, prices, schedules, facts about companies or public figures, documentation. Summaries often lack the exact fact: open the most promising links with fetch_url.',
  risk: 'read',
  standalone: true,
  schema: z.object({
    query: z.string().min(1).describe('What to search for, as you would type it in a search engine'),
    max_results: z.number().int().min(1).max(10).optional().describe('How many results (default 6)')
  }),
  async run({ query, max_results = 6 }, ctx) {
    const language = languageOf(ctx)
    const outcome = await runChain(searchSteps(ctx), query, { max: max_results, language, signal: ctx.signal, capUsd: ctx.settings?.search?.native?.capUsd }, ctx.search)
    if (outcome.kind === 'empty') return toolText(ctx, 'tool.web.noResults', { query })
    if (outcome.kind === 'allFailed') {
      throw new ToolError(outcome.keyStored ? 'tool.web.allFailed' : 'tool.web.addKeyHint', { tried: outcome.tried.map((t) => `${t.brand}: ${t.cause}`).join(', ') })
    }
    if (outcome.paidUsd > 0 && ctx.company) ctx.company.engine.recordSpendUsd(ctx.company.company, ctx.company.memberId, outcome.paidUsd)
    const list = outcome.results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`).join('\n')
    const attribution = outcome.step.id === 'brave' ? `\n${translate('en', 'tool.web.braveAttribution')}` : ''
    const capNote = outcome.capSkipped ? `\n${translate('en', 'tool.web.capReached')}` : ''
    return toolText(ctx, 'tool.web.results', { query, data: `${list}\n${translate('en', 'tool.web.via', { provider: outcome.step.brand })}${attribution}${capNote}` })
  }
})

export const fetchUrlTool = defineTool({
  name: 'fetch_url',
  description:
    'Opens a web page and returns its text (no HTML). Use it to read a web_search result or a URL the user gave you. Pages built only with JavaScript may come back almost empty: if that happens, try another result.',
  risk: 'read',
  standalone: true,
  schema: z.object({
    url: z.string().describe('Full address, with https://'),
    max_chars: z.number().int().min(1000).max(60_000).optional().describe('Maximum text to return (default 15000)')
  }),
  async run({ url, max_chars = 15_000 }, ctx) {
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      throw new ToolError('tool.web.badUrl', { url })
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new ToolError('tool.web.badScheme')
    const response = await getPublic(parsed, ctx.signal, { headers: { 'Accept-Language': acceptLanguage(languageOf(ctx)) } })
    if (!response.ok) throw new ToolError('tool.web.pageStatus', { status: response.status, statusText: response.statusText })
    const type = response.headers.get('content-type') ?? ''
    if (!/text|json|xml|html/i.test(type)) throw new ToolError(type ? 'tool.web.notText' : 'tool.web.notTextUnknown', { type })
    const body = await response.text()
    const { title, text } = /html/i.test(type) ? htmlToText(body) : { title: '', text: body }
    const data = truncateMiddle(text || '(the page has no readable text; it may be built with JavaScript)', max_chars)
    return title ? toolText(ctx, 'tool.web.pageTitled', { url: parsed.href, title, data }) : toolText(ctx, 'tool.web.page', { url: parsed.href, data })
  }
})

export const webTools = [webSearchTool, fetchUrlTool]
