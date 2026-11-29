import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'

// Spec 035 BR-9, BR-10, BR-17: the proposed list of the spec plus the keys the plan adds.
// `remote.pwa.push.initiative` lives in the phone client's own dictionaries and is added with the push (T57).
const KEYS = [
  'initiative.settings.title',
  'initiative.settings.switch',
  'initiative.settings.quietHours',
  'initiative.settings.budget',
  'initiative.settings.cap',
  'initiative.settings.silenced',
  'initiative.settings.reenable',
  'initiative.settings.sources',
  'initiative.settings.channels',
  'initiative.settings.heartbeat.status.noKey',
  'initiative.settings.heartbeat.status.offline',
  'initiative.settings.heartbeat.status.cap',
  'initiative.settings.heartbeat.status.quiet',
  'initiative.settings.heartbeat.status.readOnly',
  'initiative.settings.mail.status.noAccount',
  'initiative.settings.mail.status.login',
  'initiative.settings.mail.status.offline',
  'initiative.why',
  'initiative.feedback.useful',
  'initiative.feedback.notNow',
  'initiative.feedback.never',
  'initiative.greeting.nothing',
  'initiative.greeting.folded',
  'initiative.notable.why',
  'approvals.note.expired',
  'tg.expired',
  'approvals.expired.notice',
  'initiative.reason.approvalExpired',
  'followup.created',
  'followup.found',
  'followup.ended.expired',
  'followup.ended.cannot',
  'followup.ended.capped',
  'followup.settings.title',
  'followup.settings.empty',
  'followup.cancel'
]

const text = (dictionary: Record<string, unknown>, key: string): string => {
  const message = dictionary[key]
  return typeof message === 'string' ? message : JSON.stringify(message)
}
const placeholders = (value: string): string[] => [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

describe('initiative dictionaries (spec 035 T10)', () => {
  it('BR-9 every key exists in es and en with the same placeholders', () => {
    for (const key of KEYS) {
      expect(Object.keys(es), key).toContain(key)
      expect(Object.keys(en), key).toContain(key)
      expect(placeholders(text(en, key)), key).toEqual(placeholders(text(es, key)))
    }
    expect(placeholders(text(es, 'followup.created'))).toEqual(['every', 'until', 'what'])
    expect(placeholders(text(es, 'initiative.why'))).toEqual(['reason'])
  })

  it('BR-9 the English text is English and differs from the Spanish', () => {
    for (const key of KEYS) {
      expect(text(en, key), key).not.toMatch(/[áéíóúñ¿¡]/i)
      expect(text(en, key), key).not.toBe(text(es, key))
      expect(text(en, key).trim(), key).not.toBe('')
    }
  })
})
