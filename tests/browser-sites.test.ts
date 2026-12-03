import { describe, expect, it } from 'vitest'
import { KEYWORDS, SHIPPED_HOSTS } from '../src/shared/browser/site-data'
import { classifySite, decideEntry, personAskedFor } from '../src/shared/browser/sites'
import { normalizeBlockedEntry } from '../src/shared/browser/url'

const none = { blocked: [] as string[], allowed: [] as string[] }
const category = (host: string, config = none) => {
  const verdict = classifySite(host, config)
  return verdict.blocked && verdict.why.kind === 'category' ? `${verdict.why.category}:${verdict.why.source}` : verdict.blocked ? verdict.why.kind : 'open'
}

describe('browser site rules', () => {
  it('AC-4.3 classifySite: a shipped bank, webmail and health host, and their subdomains', () => {
    expect(category('chase.com')).toBe('bank:shipped')
    expect(category('Secure.Chase.com.')).toBe('bank:shipped')
    expect(category('gmail.com')).toBe('mail:shipped')
    expect(category('mail.google.com')).toBe('mail:shipped')
    expect(category('mychart.com')).toBe('health:shipped')
  })

  it('AC-4.3 classifySite: a keyword in each category', () => {
    expect(category('mybank.example')).toBe('bank:keyword')
    expect(category('banco-del-sur.example')).toBe('bank:keyword')
    expect(category('mi-clinica.example')).toBe('health:keyword')
    expect(category('portal.patient-hub.example')).toBe('health:keyword')
    expect(category('webmail.empresa.example')).toBe('mail:keyword')
    expect(category('mail.empresa.example')).toBe('mail:keyword')
  })

  it('AC-4.3 classifySite: a harmless host that looks close is open, and the parent domain of a blocked subdomain too', () => {
    expect(category('banner.example')).toBe('open')
    expect(category('mailing-list-archive.example')).toBe('open')
    expect(category('example.com')).toBe('open')
    expect(category('www.example.com', { blocked: ['mail.example.com'], allowed: [] })).toBe('open')
  })

  it('AC-4.3 private hosts are blocked as private', () => {
    expect(category('127.0.0.1')).toBe('private')
    expect(category('localhost')).toBe('private')
    expect(category('[::1]')).toBe('private')
    expect(category('10.0.0.5')).toBe('private')
  })

  it('AC-4.4 the own list blocks the host and its subdomains and says it is the person\'s list', () => {
    const config = { blocked: ['example.com'], allowed: [] }
    expect(category('example.com', config)).toBe('own-list')
    expect(category('a.b.example.com', config)).toBe('own-list')
    expect(category('notexample.com', config)).toBe('open')
  })

  it('AC-4.5 allowed frees a keyword-only match and never a shipped-list host', () => {
    const config = { blocked: [], allowed: ['mybank.example', 'chase.com'] }
    expect(category('mybank.example', config)).toBe('open')
    expect(category('www.mybank.example', config)).toBe('open')
    expect(category('chase.com', config)).toBe('bank:shipped')
    expect(category('other-bank.example', config)).toBe('bank:keyword')
    // a host that is both own-list and allowed stays blocked
    expect(category('mybank.example', { blocked: ['mybank.example'], allowed: ['mybank.example'] })).toBe('own-list')
  })

  it('BR-4 the shipped data: every entry is a normalized host, lowercase, once; every keyword is lowercase', () => {
    for (const hosts of Object.values(SHIPPED_HOSTS)) {
      for (const host of hosts) expect(normalizeBlockedEntry(host), host).toEqual({ ok: true, host })
    }
    const all = Object.values(SHIPPED_HOSTS).flat()
    expect(new Set(all).size).toBe(all.length)
    for (const words of Object.values(KEYWORDS)) for (const word of words) expect(word).toBe(word.toLowerCase())
  })

  it('AC-4.9 personAskedFor', () => {
    expect(personAskedFor('www.chase.com', ['open chase.com for me'])).toBe(true)
    expect(personAskedFor('chase.com', ['Open CHASE.COM please'])).toBe(true)
    expect(personAskedFor('chase.com', ['entra a https://secure.chase.com/login'])).toBe(true)
    expect(personAskedFor('chase.com', ['check my notes'])).toBe(false)
    expect(personAskedFor('chase.com', [])).toBe(false)
    expect(personAskedFor('mybank.example', ['somemybank.example.evil.com'])).toBe(false)
  })

  it('AC-4.9 decideEntry', () => {
    const bank = classifySite('chase.com', none)
    const open = classifySite('example.com', none)
    const own = classifySite('example.com', { blocked: ['example.com'], allowed: [] })
    const priv = classifySite('127.0.0.1', none)
    const attended = { kind: 'attended' } as const
    expect(decideEntry(open, new Set(), attended, false, 'example.com')).toBe('open')
    expect(decideEntry(bank, new Set(), { kind: 'unattended' }, true, 'chase.com')).toBe('blocked')
    expect(decideEntry(own, new Set(), attended, true, 'example.com')).toBe('blocked')
    expect(decideEntry(priv, new Set(), attended, true, '127.0.0.1')).toBe('blocked')
    expect(decideEntry(bank, new Set(), attended, false, 'chase.com')).toBe('blocked')
    expect(decideEntry(bank, new Set(), attended, true, 'chase.com')).toBe('needs-card')
    expect(decideEntry(bank, new Set(['chase.com']), attended, false, 'secure.chase.com')).toBe('open')
  })
})
