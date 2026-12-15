import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'

const KEYS = [
  'panel.title', 'section.recommended', 'section.running', 'why', 'do', 'dismiss', 'notNow', 'never', 'stop',
  'openChat', 'markDone', 'empty', 'off', 'thread.title', 'state.running', 'state.waitingApproval',
  'state.ready', 'state.failed', 'state.stopped', 'state.capped', 'state.interrupted', 'settings.title',
  'settings.switch', 'settings.spend', 'blocked.panelFull', 'needsPerson'
].map((k) => `recommendation.${k}`)

describe('recommendation dictionaries', () => {
  it('AC-4.1 every key exists in es and en, and no key is only in one', () => {
    for (const k of KEYS) {
      expect(en, k).toHaveProperty([k])
      expect(es, k).toHaveProperty([k])
    }
    const only = (d: object) => Object.keys(d).filter((k) => k.startsWith('recommendation.')).sort()
    expect(only(en)).toEqual(only(es))
  })
})
