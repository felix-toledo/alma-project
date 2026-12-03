import { describe, expect, it } from 'vitest'
import { NAME_MAX, PURPOSE_TEXT_MAX, planProfileWrite, profileLines, validateName, validatePurpose } from '../src/shared/onboarding/profile'

describe('onboarding profile (spec 042)', () => {
  it('AC-2.1 name 1 to 60 after trimming', () => {
    expect(validateName('')).toEqual({ ok: false, reason: 'empty' })
    expect(validateName('   \n ')).toEqual({ ok: false, reason: 'empty' })
    expect(validateName('x'.repeat(61))).toEqual({ ok: false, reason: 'too-long' })
    expect(validateName(` ${'x'.repeat(60)} `)).toEqual({ ok: true, value: 'x'.repeat(60) })
    expect(validateName('María José 🌟')).toEqual({ ok: true, value: 'María José 🌟' })
    expect(validateName('Ana\nPérez')).toEqual({ ok: true, value: 'Ana Pérez' })
    expect(validateName('🌟'.repeat(NAME_MAX)).ok).toBe(true)
  })

  it('AC-2.2 purpose tiles and 300 characters', () => {
    expect(validatePurpose(['work', 'nope', 'work', 'home'], '')).toEqual({ ok: true, tiles: ['work', 'home'], text: '' })
    expect(validatePurpose([], ' hola ')).toEqual({ ok: true, tiles: [], text: 'hola' })
    expect(validatePurpose([], 'x'.repeat(PURPOSE_TEXT_MAX)).ok).toBe(true)
    expect(validatePurpose(['work'], 'x'.repeat(PURPOSE_TEXT_MAX + 1))).toEqual({ ok: false, reason: 'too-long' })
    expect(validatePurpose([], '')).toEqual({ ok: true, tiles: [], text: '' })
  })

  it('AC-2.9 profileLines are written in the app language', () => {
    expect(profileLines({ name: 'Ana', purposes: ['work', 'programming'], purposeText: 'mis clases' }, 'es')).toEqual({
      name: 'Se llama Ana.',
      purpose: 'Quiere usar Alma para trabajo y documentos, programación, mis clases.'
    })
    expect(profileLines({ name: '', purposes: [], purposeText: '' }, 'en')).toEqual({ name: '', purpose: '' })
    expect(profileLines({ name: 'Ana', purposes: [], purposeText: 'x'.repeat(300) }, 'en').purpose.length).toBeGreaterThan(300)
  })

  it('AC-2.9 planProfileWrite replaces the previous line', () => {
    expect(planProfileWrite({ name: 'Se llama Bea.', purpose: '' }, { name: 'Se llama Ana.', purpose: '' })).toEqual({ forget: ['Se llama Ana.'], add: ['Se llama Bea.'] })
    expect(planProfileWrite({ name: 'a', purpose: 'b' }, { name: '', purpose: '' })).toEqual({ forget: [], add: ['a', 'b'] })
    expect(planProfileWrite({ name: '', purpose: '' }, { name: 'old', purpose: '' })).toEqual({ forget: ['old'], add: [] })
  })

  it('AC-1.5 nothing changed writes nothing', () => {
    const same = { name: 'Se llama Ana.', purpose: 'Quiere' }
    expect(planProfileWrite(same, same)).toEqual({ forget: [], add: [] })
    expect(planProfileWrite({ name: '', purpose: '' }, { name: '', purpose: '' })).toEqual({ forget: [], add: [] })
  })
})
