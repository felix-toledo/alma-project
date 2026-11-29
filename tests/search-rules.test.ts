import { describe, expect, it } from 'vitest'
import { translate } from '../src/shared/i18n/messages'
import { defaultSettings } from '../src/shared/defaults'
import { acceptSearchPatch, sanitizeSearchSettings } from '../src/shared/search/settings'
import { testVerdict, addSpend, capReached, failureKind, KEYED_PROVIDERS, planSteps, REST_MS, restFor, searchLocale, spentThisMonth, stepTimeoutMs, type ChainConfig } from '../src/shared/search/rules'

const none: ChainConfig = { keys: { tavily: false, exa: false, brave: false }, nativeEnabled: false, nativeKeys: { anthropic: false, vercel: false } }
const cfg = (patch: Omit<Partial<ChainConfig>, 'keys'> & { keys?: Partial<ChainConfig['keys']> }): ChainConfig => ({ ...none, ...patch, keys: { ...none.keys, ...patch.keys } })
const KEYLESS = ['duckduckgo', 'duckduckgo-lite', 'bing']

describe('web search rules (044)', () => {
  it('AC-2.1 (044) planSteps order', () => {
    expect(KEYED_PROVIDERS).toEqual(['tavily', 'exa', 'brave'])
    expect(planSteps(none)).toEqual(KEYLESS)
    expect(planSteps(cfg({ keys: { exa: true } }))).toEqual(['exa', ...KEYLESS])
    expect(planSteps(cfg({ keys: { brave: true } }))).toEqual(['brave', ...KEYLESS])
    expect(planSteps(cfg({ keys: { brave: true, tavily: true } }))).toEqual(['tavily', 'brave', ...KEYLESS])
    expect(planSteps(cfg({ keys: { brave: true, exa: true, tavily: true }, nativeEnabled: true, nativeKeys: { anthropic: true, vercel: true } }))).toEqual([
      'tavily', 'exa', 'brave', 'native-anthropic', 'native-vercel', ...KEYLESS
    ])
    // native on without any native key adds nothing; native keys with the switch off add nothing
    expect(planSteps(cfg({ nativeEnabled: true }))).toEqual(KEYLESS)
    expect(planSteps(cfg({ nativeEnabled: true, nativeKeys: { anthropic: false, vercel: true } }))).toEqual(['native-vercel', ...KEYLESS])
    expect(planSteps(cfg({ nativeEnabled: false, nativeKeys: { anthropic: true, vercel: true } }))).toEqual(KEYLESS)
  })

  it('AC-2.2 (044) failureKind', () => {
    expect(failureKind({ status: 401 })).toBe('rejected')
    expect(failureKind({ status: 403 })).toBe('rejected')
    expect(failureKind({ status: 429 })).toBe('quota')
    expect(failureKind({ status: 402 })).toBe('quota')
    expect(failureKind({ status: 432 })).toBe('quota')
    expect(failureKind({ status: 433 })).toBe('quota')
    expect(failureKind({ status: 500 })).toBe('server')
    expect(failureKind({ status: 503 })).toBe('server')
    expect(failureKind({ threw: 'timeout' })).toBe('timeout')
    expect(failureKind({ threw: 'network' })).toBe('offline')
    expect(failureKind({ status: 200, malformed: true })).toBe('malformed')
    expect(failureKind({ status: 200, blocked: true })).toBe('blocked')
    expect(failureKind({ status: 200, apiError: 'too_many_requests' })).toBe('quota')
    expect(failureKind({ status: 200, apiError: 'unavailable' })).toBe('server')
    expect(failureKind({ status: 200, apiError: 'anything_else' })).toBe('malformed')
    expect(failureKind({ status: 418 })).toBe('server')
  })

  it('AC-2.5 (044) restFor', () => {
    expect(restFor('rejected')).toBe('until-replaced')
    for (const k of ['quota', 'server', 'blocked'] as const) expect(restFor(k)).toBe('cooldown')
    for (const k of ['timeout', 'offline', 'malformed'] as const) expect(restFor(k)).toBe('none')
    expect(REST_MS).toBe(30 * 60_000)
  })

  it('Q11 (044) searchLocale', () => {
    expect(searchLocale('es')).toEqual({ lang: 'es', country: 'AR' })
    expect(searchLocale('en')).toEqual({ lang: 'en', country: 'US' })
  })

  it('AC-2.7 (044) stepTimeoutMs', () => {
    expect(stepTimeoutMs(false)).toBe(20_000)
    expect(stepTimeoutMs(true)).toBe(5_000)
  })

  it('AC-4.5 (044) cap arithmetic', () => {
    expect(spentThisMonth(null, '2026-11')).toBe(0)
    expect(spentThisMonth({ month: '2026-10', usd: 1.5 }, '2026-11')).toBe(0)
    expect(spentThisMonth({ month: '2026-11', usd: 1.5 }, '2026-11')).toBe(1.5)
    expect(addSpend(null, '2026-11', 0.01)).toEqual({ month: '2026-11', usd: 0.01 })
    expect(addSpend({ month: '2026-10', usd: 1.9 }, '2026-11', 0.01)).toEqual({ month: '2026-11', usd: 0.01 })
    expect(addSpend({ month: '2026-11', usd: 0.1 }, '2026-11', 0.2).usd).toBeCloseTo(0.3, 10)
    expect(capReached(1.99, 2)).toBe(false)
    expect(capReached(2, 2)).toBe(true)
    // 0.1 + 0.2 style float drift does not slip under or over the cap
    expect(capReached(addSpend({ month: 'm', usd: 0.1 }, 'm', 0.2).usd, 0.3)).toBe(true)
  })
})

describe('Probar verdict (044)', () => {
  it('AC-3.4 (044) testVerdict maps a test result to the message the person reads', () => {
    expect(testVerdict({ ok: true })).toBe('ok')
    expect(testVerdict({ ok: false, kind: 'rejected' })).toBe('rejected')
    expect(testVerdict({ ok: false, kind: 'quota' })).toBe('quota')
    expect(testVerdict({ ok: false, kind: 'offline' })).toBe('offline')
    expect(testVerdict({ ok: false, kind: 'timeout' })).toBe('offline')
    for (const kind of ['server', 'malformed', 'blocked'] as const) expect(testVerdict({ ok: false, kind })).toBe('error')
    expect(testVerdict({ ok: false })).toBe('error')
  })
})

describe('search settings (044)', () => {
  const dflt = { native: { enabled: false, capUsd: 2 } }
  it('AC-4.3 (044) defaults: native off, cap 2', () => {
    expect(defaultSettings().search).toEqual(dflt)
    expect(sanitizeSearchSettings(undefined)).toEqual(dflt)
    expect(sanitizeSearchSettings('junk')).toEqual(dflt)
    expect(sanitizeSearchSettings({ native: 3 })).toEqual(dflt)
    expect(sanitizeSearchSettings({ native: { enabled: 'yes', capUsd: Number.NaN } })).toEqual(dflt)
    expect(sanitizeSearchSettings({ native: { enabled: true, capUsd: 0.5 } })).toEqual({ native: { enabled: true, capUsd: 0.5 } })
    for (const bad of [0, -1, '2', null, Infinity]) expect(sanitizeSearchSettings({ native: { capUsd: bad } }).native.capUsd).toBe(2)
  })

  it('AC-4.3 (044) acceptSearchPatch keeps the previous value for an invalid field', () => {
    const prev = { native: { enabled: true, capUsd: 3 } }
    expect(acceptSearchPatch(prev, { native: { enabled: false } })).toEqual({ native: { enabled: false, capUsd: 3 } })
    expect(acceptSearchPatch(prev, { native: { capUsd: 0.01 } })).toEqual({ native: { enabled: true, capUsd: 0.01 } })
    expect(acceptSearchPatch(prev, { native: { capUsd: 500 } }).native.capUsd).toBe(500)
    for (const bad of [0, -1, Number.NaN, '5', null, Infinity]) expect(acceptSearchPatch(prev, { native: { enabled: 'x', capUsd: bad } })).toEqual(prev)
    expect(acceptSearchPatch(prev, 'junk')).toEqual(prev)
    expect(acceptSearchPatch(prev, undefined)).toEqual(prev)
  })
})

describe('search dictionary (044)', () => {
  it('AC-2.4 (044) the new dictionary keys exist in es and en', () => {
    for (const language of ['es', 'en'] as const) {
      expect(translate(language, 'tool.web.allFailed', { tried: 'Tavily: 401' })).toContain('Tavily: 401')
      expect(translate(language, 'tool.web.addKeyHint', { tried: 'Bing: timeout' })).toContain('Bing: timeout')
      expect(translate(language, 'tool.web.addKeyHint', { tried: 'x' })).toMatch(/Tavily/)
      expect(translate(language, 'tool.web.via', { provider: 'Exa' })).toContain('Exa')
      expect(translate(language, 'tool.web.braveAttribution')).toMatch(/Brave/)
      expect(translate(language, 'tool.web.capReached')).not.toBe('')
      expect(translate(language, 'settings.search.keyRejected', { provider: 'Tavily' })).toContain('Tavily')
      expect(translate(language, 'settings.search.nativeHint', { price: 'USD 10' })).toContain('USD 10')
      for (const key of ['title', 'about', 'provider', 'getKey', 'test', 'test.ok', 'test.rejected', 'test.quota', 'test.offline', 'test.error', 'native', 'cap', 'capInvalid'] as const) {
        expect(translate(language, `settings.search.${key}`)).not.toBe('')
      }
    }
  })
})
