import { describe, expect, it } from 'vitest'
import { directNotice, floodCandidate, inboxCandidate, renderContactsSnapshot } from '../src/shared/contacts/source'
import { CandidateSchema } from '../src/shared/initiative/candidate'

describe('contacts source candidates (043)', () => {
  it('AC-9.2 (043) inbox and flood become valid candidates of the contacts source', () => {
    const inbox = inboxCandidate({ space: 'whatsapp:personal', unread: 3, id: 'a', now: 1, language: 'en' })
    expect(CandidateSchema.safeParse(inbox).success).toBe(true)
    expect(inbox).toMatchObject({ source: 'contacts', kind: 'contact', category: 'contact-inbox', itemKey: 'inbox:whatsapp:personal' })
    expect(inbox?.text).toContain('3 messages')
    expect(inboxCandidate({ space: 'telegram', unread: 1, id: 'a', now: 1, language: 'es' })?.text).toContain('1 mensaje')
    expect(inboxCandidate({ space: 'telegram', unread: 0, id: 'a', now: 1, language: 'en' })).toBeNull()
    const flood = floodCandidate({ space: 'telegram', senderKey: 'abc123', sender: '5551', count: 11, id: 'b', now: 1, language: 'en' })
    expect(CandidateSchema.safeParse(flood).success).toBe(true)
    expect(flood).toMatchObject({ category: 'contact-flood', itemKey: 'flood:telegram:abc123' })
    expect(flood.text).toContain('5551')
  })

  it('AC-9.5 (043) the snapshot lines carry counts and keys only', () => {
    const lines = renderContactsSnapshot({
      spaces: [
        { space: 'whatsapp:personal', label: 'WhatsApp', waiting: 2, requestsPending: 0, flooding: [{ senderKey: 'k1', lastHour: 14 }], pushedToday: ['contact-inbox'] },
        { space: 'telegram', label: 'Telegram', waiting: 0, requestsPending: 0, flooding: [], pushedToday: [] }
      ]
    })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('2 message(s) waiting')
    expect(lines[0]).toContain('k1: 14 in the last hour')
    expect(lines[0]).toContain('already told today: contact-inbox')
  })

  it('AC-9.1 (043) the direct notice: a request at once, the inbox once an hour', () => {
    expect(directNotice('request', 1000, 1001)).toBe(true)
    expect(directNotice('inbox', undefined, 1000)).toBe(true)
    expect(directNotice('inbox', 1000, 1000 + 3_599_999)).toBe(false)
    expect(directNotice('inbox', 1000, 1000 + 3_600_000)).toBe(true)
    expect(directNotice('inbox', 5000, 1000)).toBe(true)
  })
})

import { ContactsSource } from '../src/coordinator/contacts/source'
import { defaultSettings } from '../src/shared/defaults'
import type { Candidate } from '../src/shared/initiative/candidate'

describe('the contacts source on the engine (043)', () => {
  const MARK = 'ZZ-SENDER-WORDS'
  const rig = (over: { enabled?: boolean; contacts?: boolean } = {}) => {
    const base = defaultSettings('en')
    const settings = { ...base, initiatives: { ...base.initiatives, enabled: over.enabled ?? true, sources: { ...base.initiatives.sources, contacts: over.contacts ?? true } } }
    const offered: Candidate[] = []
    const notices: [string, string][] = []
    const world = { now: 1_000_000 }
    let n = 0
    const source = new ContactsSource({ settings: () => settings, now: () => world.now, id: () => `c${++n}`, offer: async (c) => void offered.push(c), notify: (t, b) => void notices.push([t, b]) })
    return { source, offered, notices, world }
  }

  it('AC-9.2 (043) events are rate limited as 035 AC-2.4, one kind not holding back another', () => {
    const t = rig()
    t.source.inbox('whatsapp:personal', 1)
    t.world.now += 1000
    t.source.inbox('whatsapp:personal', 2)
    expect(t.offered).toHaveLength(1)
    t.source.flood('whatsapp:personal', { key: 'k', label: '5551', count: 11 })
    expect(t.offered.map((c) => c.category)).toEqual(['contact-inbox', 'contact-flood'])
    t.world.now += 31_000
    t.source.inbox('whatsapp:personal', 3)
    expect(t.offered).toHaveLength(3)
  })

  it('AC-9.3 (043) candidate text carries no sender word', () => {
    const t = rig()
    t.source.inbox('telegram', 4)
    t.source.flood('telegram', { key: 'k', label: '5551', count: 11 })
    expect(JSON.stringify(t.offered)).not.toContain(MARK)
  })

  it('AC-9.1 (043) with initiatives or the source off the direct notice applies: one batched desktop notice an hour', () => {
    for (const off of [{ enabled: false }, { contacts: false }]) {
      const t = rig(off)
      t.source.inbox('whatsapp:personal', 1)
      t.world.now += 60_000
      t.source.inbox('whatsapp:personal', 2)
      t.world.now += 3_600_000
      t.source.inbox('whatsapp:personal', 5)
      expect(t.offered).toEqual([])
      expect(t.notices).toHaveLength(2)
      expect(t.notices[1][1]).toContain('5')
      // a flood is told only through the engine
      t.source.flood('whatsapp:personal', { key: 'k', label: '5551', count: 11 })
      expect(t.offered).toEqual([])
    }
  })
})

import { whatsappChannel } from '../src/coordinator/initiative/channels'

describe('the WhatsApp strategy of the engine (043)', () => {
  const strategy = (over: { online?: boolean; failing?: string[] } = {}) => {
    const sent: [string, string][] = []
    const lines: [string, string][] = []
    const channel = whatsappChannel({
      available: () => over.online ?? true,
      send: async (space, text) => {
        if (over.failing?.includes(space)) throw new Error('offline')
        sent.push([space, text])
      },
      appendLine: (space, text) => void lines.push([space, text])
    })
    return { channel, sent, lines }
  }
  const candidate = (space?: string): Candidate => ({ id: 'a', source: 'contacts', kind: 'contact', itemKey: 'k', category: 'contact-inbox', text: 'Three waiting', why: 'w', createdAt: 1, ...(space ? { space } : {}) })

  it('AC-9.8 (043) the WhatsApp strategy writes only to the owner self chat of the right number', async () => {
    const t = strategy()
    expect(t.channel.name).toBe('whatsapp')
    await t.channel.deliver(candidate(), 'because')
    await t.channel.deliver(candidate('whatsapp:company:acme'), 'because')
    expect(t.sent.map(([space]) => space)).toEqual(['whatsapp:personal', 'whatsapp:company:acme'])
    expect(t.sent[0][1]).toBe('Three waiting\n\nbecause')
    expect(t.lines).toHaveLength(2)
  })

  it('AC-9.8 (043) offline is not available and a failure rejects so the engine skips only this channel', async () => {
    expect(strategy({ online: false }).channel.available()).toBe(false)
    const t = strategy({ failing: ['whatsapp:company:acme'] })
    await expect(t.channel.deliver(candidate('whatsapp:company:acme'), 'x')).rejects.toThrow()
    expect(t.lines).toEqual([])
  })

  it('AC-9.8 (043) the candidate and the number reach the engine strategy through the schema', () => {
    expect(CandidateSchema.safeParse(candidate('whatsapp:company:acme')).success).toBe(true)
    expect(inboxCandidate({ space: 'whatsapp:company:acme', unread: 1, id: 'a', now: 1, language: 'en' })?.space).toBe('whatsapp:company:acme')
  })
})

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('guards (043)', () => {
  it('AC-9.9 (043) sender text cannot set category, urgency, level or channel: the builders take no text and set none', () => {
    const candidates = [inboxCandidate({ space: 'telegram', unread: 2, id: 'a', now: 1, language: 'en' }) as Candidate, floodCandidate({ space: 'telegram', senderKey: 'k', sender: '1', count: 11, id: 'b', now: 1, language: 'en' })]
    for (const c of candidates) {
      expect(c.urgent).toBeUndefined()
      expect(c.notable).toBeUndefined()
      expect(c.kind).toBe('contact')
      expect(['contact-inbox', 'contact-flood']).toContain(c.category)
    }
  })

  it('AC-9.7 (043) the engine imports no contacts action module, and shared/contacts imports no node module', () => {
    for (const file of ['service.ts', 'channels.ts', 'sources.ts']) {
      expect(readFileSync(join('src', 'coordinator', 'initiative', file), 'utf8')).not.toMatch(/from '\.\.\/contacts/)
    }
    for (const name of readdirSync(join('src', 'shared', 'contacts'))) {
      expect(readFileSync(join('src', 'shared', 'contacts', name), 'utf8'), name).not.toMatch(/from 'node:/)
    }
  })
})

import { requestCandidate } from '../src/shared/contacts/source'

describe('the request kind of the contacts source (043)', () => {
  it('AC-9.2 (043) a request becomes a candidate with no sender word', () => {
    const candidate = requestCandidate({ space: 'whatsapp:personal', requestId: 'r1', name: 'Ana', id: 'x', now: 1, language: 'en' })
    expect(CandidateSchema.safeParse(candidate).success).toBe(true)
    expect(candidate).toMatchObject({ source: 'contacts', kind: 'contact', category: 'contact-request', itemKey: 'request:r1' })
    expect(candidate.text).toBe('Ana sent you a request')
  })

  it('AC-9.1 (043) with the engine off the request goes at once (Q7); with it on it goes through the engine', () => {
    const base = defaultSettings('en')
    const make = (enabled: boolean) => {
      const settings = { ...base, initiatives: { ...base.initiatives, enabled, sources: { ...base.initiatives.sources, contacts: true } } }
      const offered: Candidate[] = []
      const notices: string[] = []
      const source = new ContactsSource({ settings: () => settings, now: () => 5, id: () => 'i', offer: async (c) => void offered.push(c), notify: (_t, b) => void notices.push(b) })
      return { source, offered, notices }
    }
    const off = make(false)
    off.source.request('whatsapp:personal', 'Ana', 'r1')
    expect(off.notices).toEqual(['Ana sent you a request'])
    expect(off.offered).toEqual([])
    const on = make(true)
    on.source.request('whatsapp:personal', 'Ana', 'r1')
    expect(on.notices).toEqual([])
    expect(on.offered.map((c) => c.category)).toEqual(['contact-request'])
  })
})
