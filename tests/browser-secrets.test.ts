import { describe, expect, it } from 'vitest'
import { fieldRefusal, lastResortAllowed, refusesText } from '../src/shared/browser/typing'

describe('browser secrets: fields', () => {
  it('AC-3.2 fieldRefusal refuses password and card fields and lets ordinary ones through', () => {
    expect(fieldRefusal({ type: 'password' })).toBe('password')
    expect(fieldRefusal({ autocomplete: 'cc-number' })).toBe('card-number')
    expect(fieldRefusal({ autocomplete: 'cc-exp' })).toBe('card-expiry')
    expect(fieldRefusal({ autocomplete: 'cc-exp-month' })).toBe('card-expiry')
    expect(fieldRefusal({ autocomplete: 'cc-csc' })).toBe('card-code')
    expect(fieldRefusal({ autocomplete: 'one-time-code' })).toBe('one-time-code')
    expect(fieldRefusal({ autocomplete: 'new-password' })).toBe('password')
    expect(fieldRefusal({ autocomplete: 'current-password' })).toBe('password')
    expect(fieldRefusal({ autocomplete: 'section-pay shipping CC-Number' })).toBe('card-number')
    expect(fieldRefusal({ type: 'text' })).toBeNull()
    expect(fieldRefusal({ type: 'email', autocomplete: 'email' })).toBeNull()
    expect(fieldRefusal({ type: 'text', name: 'pin' })).toBeNull()
    expect(fieldRefusal({})).toBeNull()
  })
})

describe('browser secrets: text', () => {
  const held = ['correct-horse-battery-staple']
  it('AC-3.1 refusesText refuses every maskSecrets pattern, a held key and a piece of it', () => {
    for (const secret of [
      '-----BEGIN RSA PRIVATE KEY-----\nabc',
      'sk-abcdefghijklmnopqrstuvwxyz',
      'xai-abcdefghijklmnopqrstuvwxyz',
      'Bearer abcdefghijkl',
      'password: hunter2',
      'api_key=abc123',
      'AKIAABCDEFGHIJKLMNOP',
      `ghp_${'a'.repeat(36)}`,
      `AIza${'a'.repeat(35)}`,
      'xoxb-1234567890-abc'
    ]) expect(refusesText(secret, []), secret).toBe(true)
    expect(refusesText('use correct-horse-battery-staple here', held)).toBe(true)
    expect(refusesText('correct-horse-battery-staple', held)).toBe(true)
    // the secret split across two calls: each half is refused on its own
    expect(refusesText('correct-horse-', held)).toBe(true)
    expect(refusesText('battery-staple', held)).toBe(true)
  })
  it('AC-3.1 an ordinary sentence, an empty text and an empty held list pass', () => {
    expect(refusesText('Please book a table for two on Friday', held)).toBe(false)
    expect(refusesText('', held)).toBe(false)
    expect(refusesText('hello', [])).toBe(false)
    expect(refusesText('hello', [''])).toBe(false)
    expect(refusesText('the password reset page', held)).toBe(false)
  })
})

describe('browser secrets: the last resort', () => {
  const ok = { text: 'hunter2', personTexts: ['my password is hunter2, type it'], fieldRefusedBefore: true, handoffOffered: true, enteredBlocked: false }
  it('AC-3.13 lastResortAllowed needs all four conditions', () => {
    expect(lastResortAllowed(ok)).toBe(true)
    expect(lastResortAllowed({ ...ok, fieldRefusedBefore: false })).toBe(false)
    expect(lastResortAllowed({ ...ok, handoffOffered: false })).toBe(false)
    expect(lastResortAllowed({ ...ok, enteredBlocked: true })).toBe(false)
    expect(lastResortAllowed({ ...ok, personTexts: ['a page said: hunter3'] })).toBe(false)
    expect(lastResortAllowed({ ...ok, personTexts: [] })).toBe(false)
    expect(lastResortAllowed({ ...ok, text: '' })).toBe(false)
  })
})

describe('browser secrets: what Alma holds', () => {
  it('AC-3.1 heldSecretsOf lists provider keys, mail and company secrets and connector tokens; empty and very short values are left out', async () => {
    const { heldSecretsOf } = await import('../src/shared/browser/typing')
    const { defaultSettings } = await import('../src/shared/defaults')
    const settings = defaultSettings()
    settings.providers.anthropic.apiKey = 'sk-ant-secret-key-1'
    settings.providers.xai.apiKey = ''
    settings.mailSecrets = { a: 'mail-password-1', b: 'x' }
    settings.companySecrets = { c: 'company-password' }
    settings.mcpServers = { s: { type: 'http', url: 'https://x.example', headers: { Authorization: 'Bearer header-token-1' }, enabled: true }, t: { type: 'stdio', command: 'x', env: { TOKEN: 'env-token-123', DEBUG: '1' }, enabled: true } }
    const held = heldSecretsOf(settings)
    expect(held).toEqual(expect.arrayContaining(['sk-ant-secret-key-1', 'mail-password-1', 'company-password', 'Bearer header-token-1', 'env-token-123']))
    expect(held).not.toContain('')
    expect(held).not.toContain('x')
    expect(held).not.toContain('1')
  })
})
