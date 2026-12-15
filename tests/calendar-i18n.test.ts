import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'

const keys = Object.keys(es).filter((key) => key.startsWith('calendar.'))
const both = (key: string) => [(es as Record<string, unknown>)[key], (en as Record<string, unknown>)[key]] as string[]

describe('calendar texts', () => {
  it('AC-5.6 (050) the source switch text and the providers line exist in es and en', () => {
    for (const key of ['calendar.settings.sourceSwitch', 'calendar.settings.sourceProviders', 'calendar.greeting.today', 'calendar.greeting.none']) {
      const [spanish, english] = both(key)
      expect(spanish, key).toBeTruthy()
      expect(english, key).toBeTruthy()
    }
    expect(both('calendar.settings.sourceProviders').every((text) => text.includes('{provider}'))).toBe(true)
  })

  it('AC-1.9 (050) the empty state names the private link and no technical word', () => {
    const [spanish, english] = both('calendar.empty')
    expect(spanish).toMatch(/enlace privado/)
    expect(english).toMatch(/private link/)
    for (const text of [spanish, english]) expect(text).not.toMatch(/oauth|api|token|ical|feed/i)
  })

  it('AC-1.8 (050) the help has numbered steps in es and en', () => {
    for (const text of both('calendar.add.help.steps')) {
      expect(text).toMatch(/^1\. /)
      expect(text).toMatch(/\n2\. /)
      expect(text).toMatch(/\n5\. /)
    }
    for (const part of ['calendar.add.help.what', 'calendar.add.help.careful', 'calendar.add.help.title']) for (const text of both(part)) expect(text.length).toBeGreaterThan(20)
    expect(both('calendar.add.help.careful').every((text) => /cifra|encrypt/i.test(text))).toBe(true)
  })

  // Spec 053: the Google guide must name Google's own screens ("Google Calendar API"); calendar-google-i18n.test.ts holds its own word rules.
  it('BR-11 (050) no calendar.* text contains OAuth, API or token, and iCal appears only in calendar.add.ical and the help steps', () => {
    for (const key of keys.filter((k) => !k.startsWith('calendar.google.guide.'))) {
      for (const text of both(key)) {
        expect(text, key).not.toMatch(/oauth|\bapi\b|token/i)
        if (!['calendar.add.ical', 'calendar.add.help.steps'].includes(key)) expect(text, key).not.toMatch(/ical/i)
      }
    }
  })

  it('the error texts never contain an address and the model-facing range texts are English in both languages', () => {
    for (const key of keys.filter((k) => k.startsWith('calendar.error.'))) for (const text of both(key)) expect(text, key).not.toMatch(/https?:\/\/|\{/)
    for (const key of Object.keys(es).filter((k) => k.startsWith('tool.calendar.'))) expect(both(key)[0], key).toBe(both(key)[1])
  })
})
