import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'

const text = (dictionary: Record<string, unknown>, key: string): string => {
  const value = dictionary[key]
  return typeof value === 'string' ? value : value && typeof value === 'object' ? Object.values(value).join(' ') : ''
}

/** Every text the login feature shows the person (plan §3.7); `tool.mcp.needsLogin` is for the model and is exempt. */
const PERSON_KEYS = [
  'mcp.state.needsLogin', 'mcp.login', 'mcp.loginAgain', 'mcp.logout', 'mcp.loginWaiting', 'mcp.loginCancel', 'mcp.loginDone', 'mcp.loginPageDenied', 'mcp.loginPageError',
  'mcp.login.reason.denied', 'mcp.login.reason.cancelled', 'mcp.login.reason.timedOut', 'mcp.login.reason.expired', 'mcp.login.reason.registrationRejected',
  'mcp.login.reason.browserFailed', 'mcp.login.reason.portBusy', 'mcp.credentialsRejected', 'mcp.advanced', 'mcp.clientSecret', 'mcp.redirectUri', 'mcp.copy',
  'mcp.help.title', 'mcp.help.step1', 'mcp.help.step2', 'mcp.help.step3', 'mcp.help.step4', 'mcp.help.step5', 'mcp.sidebar.needsLogin', 'mcp.noSecureStorage', 'notice.mcp.needsLogin'
] as const
/** The one place the technical word stays, because the person meets it in the service's own page (and the label explains it). */
const ADVANCED_KEYS = ['mcp.clientId'] as const
const BANNED = /\b(oauth|token|pkce|uri|client)\b/i

describe('login texts', () => {
  for (const [language, dictionary] of [['es', es], ['en', en]] as const) {
    it(`AC-9.7 (051) the feature's texts contain no banned words outside the advanced keys, in ${language}`, () => {
      for (const key of PERSON_KEYS) {
        const shown = text(dictionary, key)
        expect(shown, `${language} ${key} is missing`).not.toBe('')
        expect(shown, `${language} ${key} uses a banned word`).not.toMatch(BANNED)
      }
      for (const key of ADVANCED_KEYS) expect(text(dictionary, key), `${language} ${key} is missing`).not.toBe('')
      expect(text(dictionary, 'tool.mcp.needsLogin')).toContain('needs the person to log in again')
    })

    it(`AC-6.5 (051) the help has five numbered steps in ${language}`, () => {
      const steps = [1, 2, 3, 4, 5].map((n) => text(dictionary, `mcp.help.step${n}`))
      expect(steps.every((step) => step.length > 20)).toBe(true)
      expect(new Set(steps).size).toBe(5)
      expect(Object.keys(dictionary).filter((key) => /^mcp\.help\.step\d+$/.test(key))).toHaveLength(5)
    })
  }

  it('AC-9.7 (051) the Spanish voice is the neighbours\' plain voseo, and both languages keep the same placeholders', () => {
    for (const key of PERSON_KEYS) {
      const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
      expect(placeholders(text(es, key)), key).toEqual(placeholders(text(en, key)))
    }
    expect(text(es, 'mcp.login.reason.timedOut')).toMatch(/Probá/)
  })
})
