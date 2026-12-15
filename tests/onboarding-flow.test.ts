import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../src/shared/defaults'
import { acceptDreamPatch } from '../src/shared/dream/settings'
import { acceptInitiativePatch, defaultInitiativeSettings } from '../src/shared/initiative/settings'
import { dreamSwitchPatch, finish, firstChatNotice, initiativesSwitchPatch, nextScreen, previousScreen, reopen, resumeScreen, skipAll, skipStep, type SummaryFacts, summaryOf } from '../src/shared/onboarding/flow'
import { validatePurpose } from '../src/shared/onboarding/profile'
import { SCREENS, screensList, STEPS } from '../src/shared/onboarding/screens'
import { defaultOnboardingSettings, type OnboardingSettings } from '../src/shared/onboarding/settings'

const at = (screen: string, over: Partial<OnboardingSettings> = {}): OnboardingSettings => ({ ...defaultOnboardingSettings(), screen: screen as never, ...over })
const withoutMail = screensList(false)

describe('onboarding flow (spec 042)', () => {
  it('AC-1.3 resume at the screen left, answers kept', () => {
    const s = at('language', { profile: { name: 'Ana', purposes: [], purposeText: '' } })
    expect(resumeScreen(s)).toBe('language')
    expect(resumeScreen(at('nonsense'))).toBe('welcome')
    expect(resumeScreen(at(12 as never))).toBe('welcome')
    expect(s.profile.name).toBe('Ana')
  })

  it('AC-3.5 the mail step is unlisted until 049 is built', () => {
    expect(withoutMail.some((x) => x.step === 'mail')).toBe(false)
    expect(resumeScreen(at('mail-address'), withoutMail)).toBe('telegram-bot')
    expect(nextScreen('vault', withoutMail)).toBe('telegram-bot')
    expect(previousScreen('telegram-bot', withoutMail)).toBe('vault')
  })

  it('AC-3.5 the mail step is listed once available', () => {
    expect(SCREENS.map((x) => x.id)).toContain('mail-address')
    expect(nextScreen('vault')).toBe('mail-address')
    expect(nextScreen('mail-password')).toBe('telegram-bot')
  })

  it('AC-1.3 next and previous walk the list', () => {
    expect(nextScreen('welcome')).toBe('name')
    expect(nextScreen('summary')).toBe('end')
    expect(previousScreen('welcome')).toBeNull()
    expect(previousScreen('name')).toBe('welcome')
  })

  it('AC-1.4 skip all marks done and keeps what was saved', () => {
    const s = at('vault', { profile: { name: 'Ana', purposes: ['work'], purposeText: '' }, written: { name: 'a', purpose: '' } })
    expect(skipAll(s)).toEqual({ ...s, status: 'done' })
    expect(skipAll(at('welcome')).status).toBe('done')
    expect(skipAll(at('summary')).status).toBe('done')
  })

  it('AC-1.5 reopen keeps the profile', () => {
    const done = { ...at('summary', { skipped: ['vault'] }), status: 'done' as const, profile: { name: 'Ana', purposes: [], purposeText: '' }, written: { name: 'n', purpose: '' } }
    expect(reopen(done)).toEqual({ ...done, status: 'pending', screen: 'welcome', skipped: [] })
    expect(finish(reopen(done))).toMatchObject({ status: 'done', profile: done.profile, written: done.written })
  })

  it('AC-3.1 every optional step can be skipped and none is on by default (except the dream, amended)', () => {
    let s = at('welcome')
    for (const step of STEPS) s = skipStep(s, step)
    expect(s.status).toBe('done')
    expect(s.skipped).toEqual(STEPS.filter((x) => x !== 'summary'))
    expect(skipStep(at('vault'), 'vault')).toMatchObject({ screen: 'mail-address', skipped: ['vault'] })
    expect(skipStep(at('vault', { skipped: ['vault'] }), 'vault').skipped).toEqual(['vault'])
    const d = defaultSettings('en')
    // The dream is the one exception: on by default by the owner's decision (033 BR-1 amended), the screen shows it on.
    expect(d.dream.enabled).toBe(true)
    expect(d.initiatives.enabled).toBe(false)
    expect(d.voice.enabled).toBe(false)
    expect(d.initiatives.sources.mail).toBe(false)
  })

  it('AC-3.6 turning initiatives on changes only enabled', () => {
    const before = defaultInitiativeSettings()
    expect(acceptInitiativePatch(before, initiativesSwitchPatch(true).initiatives)).toEqual({ ...before, enabled: true })
    expect(acceptDreamPatch({ enabled: false, capUsd: 0.25 }, dreamSwitchPatch(true).dream)).toEqual({ enabled: true, capUsd: 0.25 })
  })

  it('AC-2.2 a tile changes no setting and adds no screen', () => {
    const before = SCREENS.map((x) => x.id)
    const r = validatePurpose(['home', 'messages'], '')
    expect(Object.keys(r).sort()).toEqual(['ok', 'text', 'tiles'])
    expect(SCREENS.map((x) => x.id)).toEqual(before)
  })

  it('AC-4.1 summary lists set, skipped and not saved with their tab', () => {
    const none: SummaryFacts = { hasKey: false, vaultActive: false, mailAccounts: 0, telegramOn: false, voiceOn: false, dreamOn: false, initiativesOn: false, memoryNotSaved: false }
    const all = summaryOf(defaultOnboardingSettings(), none)
    expect(all.every((i) => i.state === 'skipped')).toBe(true)
    expect(all.find((i) => i.step === 'provider')?.tab).toBe('providers')
    expect(all.find((i) => i.step === 'vault')?.tab).toBe('vault')
    expect(all.find((i) => i.step === 'mail')?.tab).toBe('email')
    const given = { ...defaultOnboardingSettings(), profile: { name: 'Ana', purposes: ['work' as const], purposeText: '' } }
    const ok = summaryOf(given, { ...none, hasKey: true, vaultActive: true, mailAccounts: 1, dreamOn: true })
    expect(ok.filter((i) => i.state === 'set').map((i) => i.step)).toEqual(['name', 'purpose', 'provider', 'vault', 'mail', 'dream'])
    expect(ok.find((i) => i.step === 'provider')?.tab).toBeUndefined()
    const lost = summaryOf(given, { ...none, memoryNotSaved: true })
    expect(lost.filter((i) => i.state === 'not-saved').map((i) => i.step)).toEqual(['name', 'purpose'])
  })

  it('AC-4.2 first chat notice', () => {
    expect(firstChatNotice({ name: 'Ana', defaultAgentProviderHasKey: false })).toBe('no-key')
    expect(firstChatNotice({ name: 'Ana', defaultAgentProviderHasKey: true })).toBe('greeting')
    expect(firstChatNotice({ name: '', defaultAgentProviderHasKey: true })).toBe('none')
    expect(firstChatNotice({ name: '', defaultAgentProviderHasKey: false })).toBe('no-key')
  })
})
