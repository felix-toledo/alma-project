import { describe, expect, it } from 'vitest'
import { acceptOnboardingPatch, defaultOnboardingSettings, sanitizeOnboardingSettings } from '../src/shared/onboarding/settings'

describe('onboarding settings (spec 042)', () => {
  it('AC-1.1 first run is pending', () => {
    const s = sanitizeOnboardingSettings(undefined, true)
    expect(s).toEqual(defaultOnboardingSettings())
    expect(s.status).toBe('pending')
    expect(s.screen).toBe('welcome')
  })

  it('AC-1.2 no section in an existing file is done', () => {
    expect(sanitizeOnboardingSettings(undefined, false).status).toBe('done')
  })

  it('AC-5.1 corrupted progress resumes at the first screen', () => {
    for (const bad of [null, 'x', 7, [], ['a'], true]) {
      expect(sanitizeOnboardingSettings(bad, false), String(bad)).toEqual(defaultOnboardingSettings())
    }
    const huge = {
      status: 'pending',
      screen: 'x'.repeat(1e5),
      profile: { name: 'n'.repeat(1e5), purposeText: 'p'.repeat(1e5), purposes: new Array(1e4).fill('work') },
      written: { name: 'w'.repeat(1e5), purpose: 1 }
    }
    const s = sanitizeOnboardingSettings(huge, true)
    expect(s.screen).toBe('welcome')
    expect(s.profile.name).toBe('')
    expect(s.profile.purposeText).toBe('')
    expect(s.profile.purposes).toEqual(['work'])
    expect(s.written).toEqual({ name: '', purpose: '' })
  })

  it('AC-1.3 a stored progress keeps screen and answers', () => {
    const s = sanitizeOnboardingSettings(
      { status: 'pending', screen: 'language', skipped: ['name', 'bogus'], profile: { name: 'Ana', purposes: ['home', 'nope'], purposeText: 'x' }, written: { name: 'Se llama Ana.', purpose: '' } },
      false
    )
    expect(s).toMatchObject({ status: 'pending', screen: 'language', skipped: ['name'], profile: { name: 'Ana', purposes: ['home'], purposeText: 'x' }, written: { name: 'Se llama Ana.' } })
  })

  it('AC-5.4 invalid fields keep previous', () => {
    const previous = { ...defaultOnboardingSettings(), screen: 'language' as const, profile: { name: 'Ana', purposes: [], purposeText: '' } }
    const next = acceptOnboardingPatch(previous, {
      status: 'weird',
      screen: 'nope',
      skipped: 'no',
      profile: { name: 'z'.repeat(61), purposes: 'x', purposeText: 3 },
      written: 5,
      extra: { apiKey: 'sk-secret' }
    })
    expect(next).toEqual(previous)
    expect(JSON.stringify(next)).not.toContain('sk-secret')
    expect(acceptOnboardingPatch(previous, { screen: 'vault', profile: { name: '  Bea ' } })).toMatchObject({ screen: 'vault', profile: { name: 'Bea' } })
    expect(acceptOnboardingPatch(previous, null)).toEqual(previous)
  })
})
