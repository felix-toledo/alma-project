import { describe, expect, it } from 'vitest'
import { SCREENS, type ScreenSpec, screenProblems, screensOf } from '../src/shared/onboarding/screens'

const ok: ScreenSpec = { id: 'name', step: 'name', titleKey: 'onboarding.name.title', bodyKey: 'onboarding.name.body', ask: 'text', inputs: ['onboarding.profile.name'] }

describe('onboarding screens (spec 042)', () => {
  it('AC-6.2 every screen has a title and a body key and one kind of input', () => {
    for (const s of SCREENS) expect(screenProblems(s), s.id).toEqual([])
    expect(screenProblems({ ...ok, bodyKey: '' })).toContain('body')
    expect(screenProblems({ ...ok, ask: ['text', 'secret'] as never })).toContain('one-kind')
    expect(screenProblems({ ...ok, ask: 'none', inputs: ['x'] })).toContain('one-kind')
  })

  it('AC-6.5 a secret screen has a privacy key', () => {
    const secrets = SCREENS.filter((s) => s.ask === 'secret')
    expect(secrets.map((s) => s.id)).toEqual(['provider-key', 'mail-password', 'telegram-bot'])
    expect(secrets.every((s) => s.secret?.privacyKey)).toBe(true)
    expect(screenProblems({ ...ok, ask: 'secret' })).toContain('privacy')
  })

  it('AC-6.6 no screen writes a host or a port', () => {
    for (const s of SCREENS) expect(s.inputs.join(' '), s.id).not.toMatch(/host|port|server|url/i)
    expect(screenProblems({ ...ok, inputs: ['imapHost'] })).toContain('network')
  })

  it('AC-6.3 the key explainer screen exists', () => {
    expect(SCREENS.some((s) => s.id === 'provider-intro' && s.bodyKey === 'onboarding.key.whatIs.body')).toBe(true)
    expect(screensOf('provider').map((s) => s.id)).toEqual(['provider-intro', 'provider-choose', 'provider-key'])
  })
})
