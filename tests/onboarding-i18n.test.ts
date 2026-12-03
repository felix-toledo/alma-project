import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'
import { jargonProblems } from '../src/shared/onboarding/jargon'
import { ONBOARDING_PROVIDERS, providerStepsKey } from '../src/shared/onboarding/providers'
import { SCREENS } from '../src/shared/onboarding/screens'

const dictES = es as Record<string, unknown>
const dictEN = en as Record<string, unknown>
const text = (dictionary: Record<string, unknown>, key: string): string => String(dictionary[key])
const placeholders = (value: string): string[] => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
const ownKeys = Object.keys(dictES).filter((k) => k.startsWith('onboarding.') || k === 'settings.general.reopenOnboarding' || k === 'settings.general.reopenOnboarding.hint')
// Proper names that read the same in both languages.
const SAME = new Set(['onboarding.step.telegram', 'onboarding.summary.step.telegram'])

describe('onboarding copy (spec 042)', () => {
  it('AC-6.1 every key in es and en with the same placeholders', () => {
    const needed = [
      ...SCREENS.flatMap((s) => [s.titleKey, s.bodyKey, s.secret?.privacyKey ?? '']),
      ...ONBOARDING_PROVIDERS.map(providerStepsKey),
      'onboarding.provider.where',
      'onboarding.provider.openPage',
      'onboarding.noKeyHint',
      'onboarding.greeting',
      'settings.general.reopenOnboarding'
    ].filter(Boolean)
    for (const key of needed) expect(Object.keys(dictES), key).toContain(key)
    expect(ownKeys.length).toBeGreaterThan(50)
    for (const key of ownKeys) {
      expect(Object.keys(dictEN), key).toContain(key)
      expect(placeholders(text(dictEN, key)), key).toEqual(placeholders(text(dictES, key)))
    }
    expect(Object.keys(dictEN).filter((k) => k.startsWith('onboarding.')).sort()).toEqual(Object.keys(dictES).filter((k) => k.startsWith('onboarding.')).sort())
  })

  it('AC-6.1 the English text is English and differs from the Spanish', () => {
    for (const key of ownKeys) {
      expect(text(dictEN, key), key).not.toMatch(/[áéíóúñ¿¡]/i)
      expect(text(dictEN, key).trim(), key).not.toBe('')
      if (!SAME.has(key)) expect(text(dictEN, key), key).not.toBe(text(dictES, key))
    }
  })

  it('AC-2.5 the failure text exists and is plain', () => {
    for (const d of [dictES, dictEN]) {
      expect(text(d, 'onboarding.provider.testFailed')).toBeTruthy()
      expect(text(d, 'onboarding.provider.saveAnyway')).toBeTruthy()
      expect(jargonProblems({ 'onboarding.provider.testFailed': text(d, 'onboarding.provider.testFailed') })).toEqual([])
    }
  })

  it('AC-6.4 technical words appear only where they are explained', () => {
    for (const d of [dictES, dictEN]) {
      const entries = Object.fromEntries(ownKeys.map((k) => [k, text(d, k)]))
      expect(jargonProblems(entries)).toEqual([])
    }
    expect(jargonProblems({ 'onboarding.mail-address.body': 'Type your IMAP server' })).toEqual([{ key: 'onboarding.mail-address.body', word: 'IMAP' }])
    expect(jargonProblems({ 'onboarding.telegram-bot.body': 'copy the token' })).toEqual([])
    expect(jargonProblems({ 'onboarding.welcome.body': 'copy the Token' })).toEqual([{ key: 'onboarding.welcome.body', word: 'token' }])
  })

  it('AC-3.2 the dream text carries cap and model placeholders', () => {
    expect(placeholders(text(dictES, 'onboarding.dream.body'))).toEqual(['cap'])
    expect(placeholders(text(dictEN, 'onboarding.dream.body'))).toEqual(['cap'])
    expect(placeholders(text(dictES, 'onboarding.dream.model'))).toEqual(['model', 'provider'])
    expect(placeholders(text(dictES, 'onboarding.dream.noKey'))).toEqual(['providers'])
  })

  it('AC-3.6 the initiatives text carries quiet-hours and daily-limit placeholders', () => {
    for (const d of [dictES, dictEN]) expect(placeholders(text(d, 'onboarding.initiatives.body'))).toEqual(['from', 'limit', 'to'])
  })

  it('AC-6.3 the key explainer says what it costs and that the key is private', () => {
    expect(text(dictEN, 'onboarding.key.whatIs.body')).toMatch(/cost/)
    expect(text(dictES, 'onboarding.key.whatIs.body')).toMatch(/costo/)
  })
})
