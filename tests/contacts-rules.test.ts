import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { senderKey } from '../src/shared/contacts/audit'
import { sha256Hex } from '../src/shared/contacts/hash'
import { makeCode, redeemCode } from '../src/shared/contacts/invite'
import { admitSender, cutIncoming, INCOMING_CAP } from '../src/shared/contacts/limits'
import { emptySpace } from '../src/shared/contacts/space'
import { classifySender, type Inbound, type TierContext } from '../src/shared/contacts/tier'

describe('limits (043)', () => {
  it('AC-5.4 (043) incoming text is cut at 2000', () => {
    expect(cutIncoming('a'.repeat(1999))).toHaveLength(1999)
    expect(cutIncoming('a'.repeat(2000))).toHaveLength(2000)
    expect(cutIncoming('a'.repeat(2001))).toHaveLength(2000)
    const cut = cutIncoming(`${'a'.repeat(1999)}😀tail`)
    expect(cut).toBe('a'.repeat(1999))
    expect(INCOMING_CAP).toBe(2000)
  })

  it('AC-7.2 (043) sender rate: 10 in a minute pass, the 11th is refused once', () => {
    let history: number[] = []
    const results: boolean[] = []
    const floods: boolean[] = []
    for (let i = 0; i < 12; i++) {
      const verdict = admitSender(history, 1_000_000 + i * 100)
      history = verdict.history
      results.push(verdict.admit)
      floods.push(verdict.flood)
    }
    expect(results.slice(0, 10).every(Boolean)).toBe(true)
    expect(results.slice(10)).toEqual([false, false])
    expect(floods.filter(Boolean)).toHaveLength(1)
    expect(floods[10]).toBe(true)
    expect(admitSender(history, 1_000_000 + 61_000 + 1200).admit).toBe(true)
  })

  it('AC-7.2 (043) a clock that moved backwards admits nothing new', () => {
    const first = admitSender([], 5000)
    expect(admitSender(first.history, 1000).admit).toBe(false)
  })
})

const own = '5491100000000@s.whatsapp.net'
const ctx = (over: Partial<TierContext> = {}): TierContext => ({ settings: emptySpace(), ownerChatId: 7, ownerUserId: 99, ...over })
const wa = (over: Partial<Extract<Inbound, { channel: 'whatsapp' }>> = {}): Inbound => ({
  channel: 'whatsapp',
  space: 'whatsapp:personal',
  jid: '5491122223333@s.whatsapp.net',
  isGroup: false,
  fromSelfAccount: false,
  ageMs: 1000,
  markedByAlma: false,
  ...over
})

describe('tier (043)', () => {
  it('AC-1.1 (043) owner is the own JID or LID of any number', () => {
    expect(classifySender(wa({ jid: own, fromSelfAccount: true }), ctx())).toBe('owner')
    // A contact whose push name equals the owner's is still not the owner: the name is not an input.
    expect(classifySender(wa({ jid: '5491122223333@s.whatsapp.net' }), ctx())).toBe('unknown')
    expect(classifySender(wa({ jid: 'x@g.us', isGroup: true, fromSelfAccount: true }), ctx())).toBe('group')
    expect(classifySender(wa({ jid: own, fromSelfAccount: true, ageMs: 130_000 }), ctx())).toBe('ignored')
    expect(classifySender(wa({ jid: own, fromSelfAccount: true, markedByAlma: true }), ctx())).toBe('ignored')
  })

  it('AC-1.2 (043) Telegram: the chat id and the from id must both match', () => {
    const tg = (chatId: number, fromId: number, chatType = 'private'): Inbound => ({ channel: 'telegram', chatType, chatId, fromId })
    expect(classifySender(tg(7, 99), ctx())).toBe('owner')
    expect(classifySender(tg(7, 100), ctx())).toBe('unknown')
    expect(classifySender(tg(8, 99), ctx())).toBe('unknown')
    expect(classifySender(tg(-5, 99, 'supergroup'), ctx({ ownerChatId: -5 }))).toBe('group')
    // An old bind without a user id still holds by chat id (AC-1.5).
    expect(classifySender(tg(7, 100), ctx({ ownerUserId: null }))).toBe('owner')
    expect(classifySender(tg(7, 99), ctx({ ownerChatId: null, ownerUserId: null }))).toBe('unknown')
  })

  it('AC-1.3 (043) a new holder of the username is not the owner', () => {
    expect(classifySender({ channel: 'telegram', chatType: 'private', chatId: 555, fromId: 555 }, ctx())).toBe('unknown')
  })

  it('AC-2.6 (043) blocked and listed handles are told apart', () => {
    const settings = { contacts: [{ id: 'c1', name: 'Ana', handle: '5491122223333' }], blocked: ['5491199999999'] }
    expect(classifySender(wa(), ctx({ settings }))).toBe('contact')
    expect(classifySender(wa({ jid: '5491199999999@s.whatsapp.net' }), ctx({ settings }))).toBe('blocked')
  })
})

describe('audit key (043)', () => {
  it('sha256 matches node', () => {
    for (const text of ['', 'abc', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'ñandú 😀'.repeat(40)]) expect(sha256Hex(text)).toBe(createHash('sha256').update(text).digest('hex'))
  })

  it('AC-7.1 (043) senderKey is salted and not reversible by the entry', () => {
    const key = senderKey('salt-1', 'whatsapp:personal', '5491122223333')
    expect(key).toMatch(/^[0-9a-f]{12}$/)
    expect(key).not.toContain('5491122223333')
    expect(senderKey('salt-2', 'whatsapp:personal', '5491122223333')).not.toBe(key)
    expect(senderKey('salt-1', 'whatsapp:company:acme', '5491122223333')).not.toBe(key)
    expect(senderKey('salt-1', 'whatsapp:personal', '5491122223333')).toBe(key)
  })
})

describe('codes (043)', () => {
  const rnd = () => Math.random()
  it('AC-1.4 (043) a bind code re-binds once', () => {
    const { code, record } = makeCode(rnd, 1000, 'bind')
    expect(record.hash).not.toContain(code)
    expect(record.expiresAt).toBe(1000 + 86_400_000)
    const first = redeemCode([record], code, 'bind', 2000)
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(redeemCode(first.records, code, 'bind', 2000).ok).toBe(false)
    expect(redeemCode([record], 'WRONGCODE1', 'bind', 2000).ok).toBe(false)
    expect(redeemCode([record], code, 'invite', 2000).ok).toBe(false)
    expect(redeemCode([record], code, 'bind', record.expiresAt - 1).ok).toBe(true)
    expect(redeemCode([record], code, 'bind', record.expiresAt).ok).toBe(false)
    expect(redeemCode([record], code.toLowerCase(), 'bind', 2000).ok).toBe(false)
  })
})

import { bareAnswerTarget, nextRequestState, REQUEST_LIFE_MS, requestExpired } from '../src/shared/contacts/request'

describe('owner requests (043)', () => {
  it('AC-3.5 (043) refuse and expiry', () => {
    expect(requestExpired(0, REQUEST_LIFE_MS - 1)).toBe(false)
    expect(requestExpired(0, REQUEST_LIFE_MS)).toBe(true)
    expect(requestExpired(1000, 0)).toBe(false)
    expect(nextRequestState('pending', 'refuse')).toBe('refused')
    expect(nextRequestState('pending', 'expire')).toBe('expired')
  })

  it('AC-3.6 (043) nextRequestState illegal transitions', () => {
    expect(nextRequestState('refused', 'allow')).toBeNull()
    expect(nextRequestState('expired', 'allow')).toBeNull()
    expect(nextRequestState('allowed', 'expire')).toBeNull()
    expect(nextRequestState('allowed', 'send')).toBeNull()
    expect(nextRequestState('pending', 'send')).toBeNull()
    expect(nextRequestState('allowed', 'ready')).toBe('reply-ready')
    expect(nextRequestState('reply-ready', 'send')).toBe('sent')
    expect(nextRequestState('reply-ready', 'discard')).toBe('discarded')
    expect(nextRequestState('sent', 'send')).toBeNull()
  })

  it('AC-3.9 (043) bare answer target', () => {
    expect(bareAnswerTarget({ approvals: 1, requests: 0 })).toEqual({ kind: 'approval' })
    expect(bareAnswerTarget({ approvals: 0, requests: 1 })).toEqual({ kind: 'request' })
    expect(bareAnswerTarget({ approvals: 1, requests: 1 })).toEqual({ kind: 'many' })
    expect(bareAnswerTarget({ approvals: 0, requests: 2 })).toEqual({ kind: 'many' })
    expect(bareAnswerTarget({ approvals: 0, requests: 0 })).toEqual({ kind: 'none' })
  })
})
