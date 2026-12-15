import { describe, expect, it } from 'vitest'
import { GOOGLE_GUIDE } from '../src/shared/calendar/google/wizard'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'

const keys = Object.keys(es).filter((key) => key.startsWith('calendar.google.'))
const both = (key: string) => [(es as unknown as Record<string, string>)[key], (en as unknown as Record<string, string>)[key]]

describe('Google calendar texts (spec 053)', () => {
  it('AC-1.1 (053) every step has a title, what to do and what next, in es and en, and the guide has an intro', () => {
    for (const key of [GOOGLE_GUIDE.intro, GOOGLE_GUIDE.simplerWay, ...GOOGLE_GUIDE.steps.flatMap((s) => [s.title, s.do, s.next])]) {
      const [spanish, english] = both(key)
      expect(spanish, key).toBeTruthy()
      expect(english, key).toBeTruthy()
    }
  })

  it('AC-1.2 (053) the simpler way is offered with a button, before any step', () => {
    expect(both('calendar.google.guide.simplerWay').every((text) => /secret address|dirección secreta/.test(text))).toBe(true)
    expect(both('calendar.google.guide.simplerWayButton').every(Boolean)).toBe(true)
    // the guide data puts it ahead of the steps (the window shows the steps only after «continue»)
    expect(Object.keys(GOOGLE_GUIDE)).toEqual(['intro', 'simplerWay', 'steps'])
  })

  it('AC-1.3 (053) no step asks for a command line, a file edit or a value to invent', () => {
    for (const step of GOOGLE_GUIDE.steps) {
      for (const text of [...both(step.do), ...both(step.next)]) expect(text).not.toMatch(/terminal|command|comando|\.json|\bnpm\b|\bcurl\b|edit the file|editá el archivo/i)
    }
  })

  it('AC-1.8 (053) the guide has the person publish the app and explains the unverified screen and why', () => {
    const publish = both(GOOGLE_GUIDE.steps[3].do)
    expect(publish[1]).toMatch(/In production/)
    expect(publish[0]).toMatch(/En producción/)
    expect(publish[1]).toMatch(/week/)
    expect(both(GOOGLE_GUIDE.steps[3].next)[1]).toMatch(/hasn’t verified this app/)
  })

  it('BR-6 (053) outside the guide, no calendar.google text uses OAuth, API, token, scope or client words', () => {
    for (const key of keys.filter((k) => !k.startsWith('calendar.google.guide.') && k !== 'calendar.google.clientId' && k !== 'calendar.google.clientSecret')) {
      for (const text of both(key)) expect(text, key).not.toMatch(/oauth|\bapi\b|token|scope|ical/i)
    }
    for (const key of keys) for (const text of both(key)) expect(text, key).not.toMatch(/https?:\/\/(?!console)/)
  })

  it('BR-9 (053) the model-facing tool.calendar.write texts are English in both languages', () => {
    for (const key of Object.keys(es).filter((k) => k.startsWith('tool.calendar.write.'))) expect(both(key)[0], key).toBe(both(key)[1])
  })
})
