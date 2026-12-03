import { describe, expect, it } from 'vitest'
import { browserUserAgent, checkUrl, classifyResponse, explainLoadError, hostMatches, normalizeBlockedEntry } from '../src/shared/browser/url'

describe('browser url rules', () => {
  it('AC-1.8 checkUrl', () => {
    const refused: Array<[string, string]> = [
      ['file:///etc/passwd', 'scheme'],
      ['javascript:alert(1)', 'scheme'],
      ['data:text/html,hi', 'scheme'],
      ['blob:https://a.example/x', 'scheme'],
      ['ftp://a.example/x', 'scheme'],
      ['chrome://settings', 'scheme'],
      ['devtools://devtools/bundled/x', 'scheme'],
      ['view-source:https://a.example', 'scheme'],
      ['C:\\x', 'windows-path'],
      ['c:/Users/x', 'windows-path'],
      ['', 'empty'],
      ['   ', 'empty'],
      ['http//x', 'malformed'],
      ['http://', 'malformed'],
      ['not an address', 'malformed']
    ]
    for (const [raw, reason] of refused) expect(checkUrl(raw), raw).toEqual({ ok: false, reason })
    const upper = checkUrl('  HTTPS://OK.example/a?b ')
    expect(upper.ok && upper.url.href).toBe('https://ok.example/a?b')
    expect(checkUrl('https://ok.example/a?b').ok).toBe(true)
    expect(checkUrl(`https://a.example/${'x'.repeat(100_000)}`).ok).toBe(true)
  })

  it('AC-4.6 normalizeBlockedEntry', () => {
    expect(normalizeBlockedEntry('https://www.example.com/x')).toEqual({ ok: true, host: 'www.example.com' })
    expect(normalizeBlockedEntry('  Example.COM. ')).toEqual({ ok: true, host: 'example.com' })
    expect(normalizeBlockedEntry('')).toEqual({ ok: false, reason: 'empty' })
    expect(normalizeBlockedEntry('*.example.com')).toEqual({ ok: false, reason: 'wildcard' })
    expect(normalizeBlockedEntry('a b')).toEqual({ ok: false, reason: 'spaces' })
    expect(normalizeBlockedEntry('localhost:3000')).toEqual({ ok: false, reason: 'not-a-host' })
    expect(normalizeBlockedEntry('nothost')).toEqual({ ok: false, reason: 'not-a-host' })
    expect(normalizeBlockedEntry('exa$mple.com')).toEqual({ ok: false, reason: 'not-a-host' })
    expect(normalizeBlockedEntry('bücher.example')).toEqual({ ok: true, host: 'xn--bcher-kva.example' })
  })

  it('AC-4.7 hostMatches never matches the parent domain', () => {
    expect(hostMatches('mail.example.com', 'mail.example.com')).toBe(true)
    expect(hostMatches('mail.example.com', 'x.mail.example.com')).toBe(true)
    expect(hostMatches('mail.example.com', 'www.example.com')).toBe(false)
    expect(hostMatches('mail.example.com', 'example.com')).toBe(false)
    expect(hostMatches('mail.example.com', 'evilmail.example.com')).toBe(false)
    expect(hostMatches('Mail.Example.com', 'MAIL.example.COM.')).toBe(true)
  })

  it('AC-7.7 browserUserAgent keeps the Chrome identification, adds BROWSER and drops the app and Electron tokens', () => {
    const fallback = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Alma/1.0 Chrome/126.0.0.0 Electron/44.10.2 Safari/537.36'
    const ua = browserUserAgent(fallback, '1.0')
    expect(ua).toContain('Chrome/126.0.0.0')
    expect(ua).toContain('BROWSER/1.0')
    expect(ua).not.toMatch(/Alma\/|Electron\//)
    expect(ua).not.toMatch(/ {2}/)
    const plain = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    expect(browserUserAgent(plain, '2.1')).toBe(`${plain} BROWSER/2.1`)
  })

  it('AC-1.10 explainLoadError', () => {
    expect(explainLoadError(-106)).toBe('offline')
    expect(explainLoadError(-105)).toBe('dns')
    expect(explainLoadError(-137)).toBe('dns')
    expect(explainLoadError(-200)).toBe('certificate')
    expect(explainLoadError(-202)).toBe('certificate')
    expect(explainLoadError(-7)).toBe('timeout')
    expect(explainLoadError(-118)).toBe('timeout')
    expect(explainLoadError(-102)).toBe('refused')
    expect(explainLoadError(-999)).toBe('other')
  })

  it('AC-1.11 classifyResponse', () => {
    expect(classifyResponse('text/html; charset=utf-8', undefined)).toBe('page')
    expect(classifyResponse('application/xhtml+xml', undefined)).toBe('page')
    expect(classifyResponse(undefined, undefined)).toBe('page')
    for (const type of ['application/pdf', 'image/png', 'application/zip', 'application/octet-stream']) expect(classifyResponse(type, undefined), type).toBe('file')
    expect(classifyResponse('text/html', 'attachment; filename=a.html')).toBe('file')
    expect(classifyResponse('text/html', 'inline')).toBe('page')
  })
})

describe('browser host reply', () => {
  it('the host reply schema accepts only the documented shapes', async () => {
    const { browserReply } = await import('../src/shared/browser/reply')
    expect(browserReply.safeParse({ ok: true, url: 'https://a.example/', title: 'T', outline: 'x' })).toMatchObject({ success: true, data: { notes: [] } })
    expect(browserReply.safeParse({ ok: false, code: 'category', category: 'bank' }).success).toBe(true)
    expect(browserReply.safeParse({ ok: false, code: 'unknown-code' }).success).toBe(false)
    expect(browserReply.safeParse({ ok: true, url: 'x', title: 'T' }).success).toBe(false)
    expect(browserReply.safeParse({ ok: true, url: 'x', title: 'T', outline: 'o', cookies: 'no' }).success).toBe(false)
    expect(browserReply.safeParse({ ok: false }).success).toBe(false)
  })
})
