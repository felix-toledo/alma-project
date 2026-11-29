// Spec 044: what web_search tries, in which order, what a failure means and how long it rests. Pure: no clock, no I/O.
import type { Language } from '../i18n/language'

/** The secret slots and the order the keyed providers are tried in (Q3, Q14). */
export const KEYED_PROVIDERS = ['tavily', 'exa', 'brave'] as const
export type KeyedProvider = (typeof KEYED_PROVIDERS)[number]
export type NativeProvider = 'anthropic' | 'vercel'
export type StepId = KeyedProvider | `native-${NativeProvider}` | 'duckduckgo' | 'duckduckgo-lite' | 'bing'

export interface ChainConfig {
  keys: Record<KeyedProvider, boolean>
  nativeEnabled: boolean
  nativeKeys: Record<NativeProvider, boolean>
}

const NATIVE: readonly NativeProvider[] = ['anthropic', 'vercel']

/** Keyed providers, then the opt-in native ones, then the keyless engines (BR-3: they are always last). */
export function planSteps(config: ChainConfig): StepId[] {
  const steps: StepId[] = KEYED_PROVIDERS.filter((p) => config.keys[p])
  if (config.nativeEnabled) for (const p of NATIVE) if (config.nativeKeys[p]) steps.push(`native-${p}`)
  return [...steps, 'duckduckgo', 'duckduckgo-lite', 'bing']
}

export type FailureKind = 'rejected' | 'quota' | 'server' | 'timeout' | 'offline' | 'malformed' | 'blocked'

export function failureKind(observed: { status?: number; threw?: 'timeout' | 'network'; malformed?: boolean; blocked?: boolean; apiError?: string }): FailureKind {
  if (observed.threw) return observed.threw === 'timeout' ? 'timeout' : 'offline'
  if (observed.blocked) return 'blocked'
  if (observed.malformed) return 'malformed'
  if (observed.apiError) return observed.apiError === 'too_many_requests' ? 'quota' : observed.apiError === 'unavailable' ? 'server' : 'malformed'
  const status = observed.status ?? 0
  if (status === 401 || status === 403) return 'rejected'
  // 402 Exa out of credits, 429 rate limit, 432/433 Tavily plan and pay-as-you-go limits
  if (status === 402 || status === 429 || status === 432 || status === 433) return 'quota'
  return 'server'
}

export type Rest = 'none' | 'until-replaced' | 'cooldown'

export function restFor(kind: FailureKind): Rest {
  if (kind === 'rejected') return 'until-replaced'
  return kind === 'quota' || kind === 'server' || kind === 'blocked' ? 'cooldown' : 'none'
}

/** The same 30 minutes the keyless engines rest after a block (Q15). */
export const REST_MS = 30 * 60_000

/** Brave's `search_lang` / `country` follow the app language (Q11). */
export function searchLocale(language: Language): { lang: 'es' | 'en'; country: 'AR' | 'US' } {
  return language === 'en' ? { lang: 'en', country: 'US' } : { lang: 'es', country: 'AR' }
}

export const STEP_TIMEOUT_MS = 20_000
/** Later steps after one that got no HTTP answer, so a dead network does not cost 20 s per step (AC-2.7). */
export const FAST_TIMEOUT_MS = 5_000
export const stepTimeoutMs = (sawNoAnswer: boolean): number => (sawNoAnswer ? FAST_TIMEOUT_MS : STEP_TIMEOUT_MS)

/** Monthly cap for paid native search, in USD (Q5). */
export const NATIVE_CAP_DEFAULT = 2
export interface SearchSpend {
  month: string
  usd: number
}

export const spentThisMonth = (state: SearchSpend | null, month: string): number => (state?.month === month ? state.usd : 0)
export const addSpend = (state: SearchSpend | null, month: string, usd: number): SearchSpend => ({ month, usd: spentThisMonth(state, month) + usd })

// Compared in nano-dollars so float drift (0.1 + 0.2) cannot land a hair under the cap.
const nano = (usd: number): number => Math.round(usd * 1e9)
export const capReached = (spentUsd: number, capUsd: number): boolean => nano(spentUsd) >= nano(capUsd)

/** Anthropic's list price, USD per 1,000 searches, for the price shown next to the native switch (checked 2026-11-28). */
export const NATIVE_PRICE_PER_1000_USD = 10

/** Which "Probar" message a test result gets (`settings.search.test.<verdict>`); `kind` is missing when no key is saved. */
export function testVerdict(result: { ok: boolean; kind?: FailureKind }): 'ok' | 'rejected' | 'quota' | 'offline' | 'error' {
  if (result.ok) return 'ok'
  if (result.kind === 'rejected' || result.kind === 'quota') return result.kind
  return result.kind === 'offline' || result.kind === 'timeout' ? 'offline' : 'error'
}
