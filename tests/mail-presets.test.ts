import { describe, expect, it } from 'vitest'
import { emailServersFor } from '../src/shared/defaults'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'
import { MAIL_PROVIDERS, mailAppPasswordLink, mailHelpAfterTest, mailHelpFor, mailPresetFor, mailProviderOf } from '../src/shared/mail/presets'

const text = (dict: Record<string, unknown>, key: string): string => {
  const value = dict[key]
  if (typeof value !== 'string') throw new Error(`missing key ${key}`)
  return value
}
const everyKeyExists = (keys: string[]): void => {
  for (const key of keys) for (const dict of [es, en]) expect(text(dict, key).trim().length, key).toBeGreaterThan(10)
}

describe('provider presets', () => {
  it('AC-8.1 each provider fills the servers of 016 and Other fills nothing', () => {
    expect(MAIL_PROVIDERS).toEqual(['gmail', 'outlook', 'icloud', 'yahoo', 'other'])
    expect(mailPresetFor('gmail')).toEqual({ imapHost: 'imap.gmail.com', imapPort: 993, smtpHost: 'smtp.gmail.com', smtpPort: 465 })
    expect(mailPresetFor('outlook')).toEqual({ imapHost: 'outlook.office365.com', imapPort: 993, smtpHost: 'smtp-mail.outlook.com', smtpPort: 587 })
    expect(mailPresetFor('yahoo')).toEqual({ imapHost: 'imap.mail.yahoo.com', imapPort: 993, smtpHost: 'smtp.mail.yahoo.com', smtpPort: 465 })
    expect(mailPresetFor('icloud')).toEqual({ imapHost: 'imap.mail.me.com', imapPort: 993, smtpHost: 'smtp.mail.me.com', smtpPort: 587 })
    expect(mailPresetFor('other')).toEqual({})
  })

  it('AC-8.1 presets equal emailServersFor', () => {
    expect(mailPresetFor('outlook')).toEqual(emailServersFor('x@hotmail.com'))
    expect(mailPresetFor('gmail')).toEqual(emailServersFor('x@googlemail.com'))
    expect(mailPresetFor('icloud')).toEqual(emailServersFor('x@mac.com'))
  })

  it('AC-8.2 the provider is guessed from the domain', () => {
    expect(mailProviderOf('')).toBeUndefined()
    expect(mailProviderOf('sin-arroba')).toBeUndefined()
    expect(mailProviderOf('vos@Gmail.com')).toBe('gmail')
    expect(mailProviderOf('vos@googlemail.com')).toBe('gmail')
    expect(mailProviderOf('vos@HOTMAIL.com.ar')).toBe('outlook')
    expect(mailProviderOf('vos@live.es')).toBe('outlook')
    expect(mailProviderOf('vos@msn.com')).toBe('outlook')
    expect(mailProviderOf('vos@outlook.com')).toBe('outlook')
    expect(mailProviderOf('vos@me.com')).toBe('icloud')
    expect(mailProviderOf('vos@mac.com')).toBe('icloud')
    expect(mailProviderOf('vos@icloud.com')).toBe('icloud')
    expect(mailProviderOf('vos@yahoo.com.ar')).toBe('yahoo')
    expect(mailProviderOf('ventas@miempresa.com.ar')).toBe('other')
    expect(mailProviderOf('vos@')).toBe('other')
  })
})

describe('plain-language help', () => {
  it('AC-8.4 every provider has password help whose keys exist in es and en', () => {
    for (const provider of MAIL_PROVIDERS) {
      const keys = mailHelpFor(provider, 'password')
      expect(keys).toContain('mail.help.appPassword.what')
      expect(keys).toContain('mail.help.appPassword.why')
      expect(keys).toContain(`mail.help.appPassword.where.${provider}`)
      everyKeyExists(keys)
      // no technical word in what a non-technical person reads to get a password
      for (const dict of [es, en]) for (const key of keys) expect(text(dict, key), key).not.toMatch(/\b(imap|smtp|tls|ssl|puertos?|ports?)\b/i)
    }
    expect(mailAppPasswordLink('gmail')).toBe('https://myaccount.google.com/apppasswords')
    for (const provider of MAIL_PROVIDERS.filter((p) => p !== 'gmail')) expect(mailAppPasswordLink(provider)).toBeUndefined()
  })

  it('AC-8.5 servers help keys exist in es and en and the acronyms are explained', () => {
    const keys = mailHelpFor('other', 'servers')
    everyKeyExists(keys)
    expect(mailHelpFor('gmail', 'servers')).toEqual(keys)
    const what = (dict: Record<string, unknown>): string => text(dict, 'mail.help.servers.what')
    expect(what(es)).toMatch(/entrada \(IMAP\)/)
    expect(what(es)).toMatch(/salida \(SMTP\)/)
    expect(what(en)).toMatch(/incoming \(IMAP\)/)
    expect(what(en)).toMatch(/outgoing \(SMTP\)/)
    expect(keys).toContain('mail.help.servers.unsure')
  })

  it('AC-8.6 every form field has a description key in es and en', () => {
    const keys = mailHelpFor('gmail', 'fields')
    expect(keys.map((k) => k.replace('mail.help.field.', ''))).toEqual(['label', 'address', 'password', 'imapHost', 'imapPort', 'smtpHost', 'smtpPort'])
    everyKeyExists(keys)
  })

  it('AC-8.7 help after a test depends on the kind', () => {
    expect(mailHelpAfterTest('gmail', 'ok')).toEqual([])
    expect(mailHelpAfterTest('yahoo', 'login')).toEqual(mailHelpFor('yahoo', 'password'))
    expect(mailHelpAfterTest('yahoo', 'connect')).toEqual(['mail.help.test.offline'])
    expect(mailHelpFor('other', 'test.next')).toEqual(['mail.help.test.next'])
    everyKeyExists([...mailHelpFor('other', 'test.next'), ...mailHelpFor('other', 'test.offline')])
  })

  it('AC-8.1 the provider names and the picker label exist in both languages', () => {
    for (const key of ['mail.provider.label', 'mail.provider.gmail', 'mail.provider.outlook', 'mail.provider.icloud', 'mail.provider.yahoo', 'mail.provider.other', 'mail.servers.section']) {
      for (const dict of [es, en]) expect(text(dict, key).trim(), key).not.toBe('')
    }
  })
})
