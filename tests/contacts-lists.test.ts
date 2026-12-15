import { describe, expect, it } from 'vitest'
import { acceptContactsPatch, addContact, CONTACT_BOUNDS, defaultContactsSettings, emptySpaceSettings, normalizeHandle, sanitizeContactsSettings } from '../src/shared/contacts/settings'

describe('contact lists (043)', () => {
  it('AC-2.2 (043) digits only and no duplicate', () => {
    expect(normalizeHandle('whatsapp', '+54 9 11 1234-5678')).toBe('5491112345678')
    expect(normalizeHandle('whatsapp', '1234567')).toBeNull()
    expect(normalizeHandle('whatsapp', '12345678')).toBe('12345678')
    expect(normalizeHandle('whatsapp', 'abc12345678')).toBeNull()
    expect(normalizeHandle('telegram', '123456')).toBe('123456')
    expect(normalizeHandle('telegram', '@name')).toBeNull()
    const first = addContact(emptySpaceSettings(), { name: 'Ana', raw: '+54 9 11 1234-5678' }, 'whatsapp', () => 'c1')
    expect(first.ok && first.space.contacts[0]).toEqual({ id: 'c1', name: 'Ana', handle: '5491112345678' })
    if (!first.ok) throw new Error('x')
    expect(addContact(first.space, { name: 'Otra', raw: '5491112345678' }, 'whatsapp', () => 'c2')).toEqual({ ok: false, reason: 'duplicate' })
    // the same number in another space is allowed: each space starts from its own list
    expect(addContact(emptySpaceSettings(), { name: 'Ana', raw: '5491112345678' }, 'whatsapp', () => 'c3').ok).toBe(true)
  })

  it('AC-2.3 (043) malformed entries keep the list', () => {
    const base = emptySpaceSettings()
    expect(addContact(base, { name: '', raw: '12345678' }, 'whatsapp', () => 'x')).toEqual({ ok: false, reason: 'bad-name' })
    expect(addContact(base, { name: 'x'.repeat(61), raw: '12345678' }, 'whatsapp', () => 'x')).toEqual({ ok: false, reason: 'bad-name' })
    expect(addContact(base, { name: 'A', raw: '123' }, 'whatsapp', () => 'x')).toEqual({ ok: false, reason: 'bad-number' })
    let space = base
    for (let i = 0; i < CONTACT_BOUNDS.contactsPerSpace; i++) {
      const added = addContact(space, { name: `n${i}`, raw: String(10000000 + i) }, 'whatsapp', () => `id${i}`)
      if (!added.ok) throw new Error('should fit')
      space = added.space
    }
    expect(addContact(space, { name: 'late', raw: '99999999' }, 'whatsapp', () => 'z')).toEqual({ ok: false, reason: 'limit' })
  })

  it('AC-2.3 (043) an invalid patch keeps the previous contacts', () => {
    const previous = sanitizeContactsSettings({ spaces: { 'whatsapp:personal': { contacts: [{ id: 'a', name: 'Ana', handle: '12345678' }] } } }, [])
    expect(previous.spaces['whatsapp:personal'].contacts).toHaveLength(1)
    const bad = acceptContactsPatch(previous, { spaces: { 'whatsapp:personal': { contacts: [{ id: 'a', name: '', handle: 'zz' }], dailyCapUsd: 9999 } }, summariser: 'yes' })
    expect(bad.spaces['whatsapp:personal'].contacts).toEqual(previous.spaces['whatsapp:personal'].contacts)
    expect(bad.spaces['whatsapp:personal'].dailyCapUsd).toBe(previous.spaces['whatsapp:personal'].dailyCapUsd)
    expect(bad.summariser).toBe(false)
    const good = acceptContactsPatch(previous, { spaces: { 'whatsapp:personal': { dailyCapUsd: 1, quietWindow: { from: '22:00', to: '07:00' }, summariser: true } }, summariser: true })
    expect(good.spaces['whatsapp:personal'].dailyCapUsd).toBe(1)
    expect(good.spaces['whatsapp:personal'].quietWindow).toEqual({ from: '22:00', to: '07:00' })
    expect(good.summariser).toBe(true)
  })

  it('AC-8.1 (043) sanitize drops the spaces of deleted companies and keeps each space apart', () => {
    const stored = { spaces: { 'whatsapp:company:gone': { contacts: [{ id: 'a', name: 'A', handle: '12345678' }] }, 'whatsapp:company:live': { contacts: [{ id: 'b', name: 'B', handle: '12345678' }] }, nonsense: {} } }
    const out = sanitizeContactsSettings(stored, ['live'])
    expect(Object.keys(out.spaces).sort()).toEqual(['telegram', 'whatsapp:company:live', 'whatsapp:personal'])
    expect(out.spaces['whatsapp:personal'].contacts).toEqual([])
    expect(defaultContactsSettings([]).summariser).toBe(false)
  })
})
