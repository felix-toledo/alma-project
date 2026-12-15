import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AuditEvent } from '../src/shared/audit'
import { ContactsService, type ContactTurnResult, type ExternalMessage } from '../src/coordinator/contacts/service'
import { ContactsStore } from '../src/coordinator/contacts/store'
import { defaultSettings } from '../src/shared/defaults'
import { emptySpaceSettings, type SpaceSettings } from '../src/shared/contacts/settings'
import type { LiveEvent } from '../src/shared/types'

let dir = ''
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alma-trusted-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const ANA = '5491112345678'
let files = 0

function rig(over: { space?: Partial<SpaceSettings>; turn?: (text: string) => ContactTurnResult | Promise<ContactTurnResult>; hour?: number } = {}) {
  const audits: AuditEvent[] = []
  const events: LiveEvent[] = []
  const sent: string[] = []
  const toContact: string[] = []
  const world = { now: new Date(2026, 11, 14, over.hour ?? 15, 0, 0).getTime() }
  let n = 0
  const turns: string[] = []
  const settings = { ...defaultSettings('en'), telegram: { ...defaultSettings('en').telegram, chatId: 7, ownerUserId: 99 } }
  let space: SpaceSettings = { ...emptySpaceSettings(), contacts: [{ id: 'c1', name: 'Ana', handle: ANA }], ...over.space }
  const service = new ContactsService({
    settings: () => settings,
    store: new ContactsStore(join(dir, `contacts-state-${++files}.json`), () => {}, () => 'salt'),
    now: () => world.now,
    random: Math.random,
    id: () => `id${++n}`,
    audit: (e) => audits.push(e),
    log: () => {},
    broadcast: (e) => events.push(e),
    space: () => space,
    ownerName: () => 'Felix',
    contactTurn: async ({ text }) => (turns.push(text), over.turn ? over.turn(text) : { text: 'Hello!', left: [], asked: [], costUsd: 0.01 }),
    sendToContact: async (_s, _h, text) => (toContact.push(text), 'sent'),
    runOwnerRequest: async () => 'Draft for Ana'
  })
  const msg = (text = 'hi', extra: Partial<ExternalMessage> = {}): ExternalMessage => ({
    inbound: { channel: 'whatsapp', space: 'whatsapp:personal', jid: `${ANA}@s.whatsapp.net`, isGroup: false, fromSelfAccount: false, ageMs: 500, markedByAlma: false },
    text,
    media: false,
    send: async (t) => (sent.push(t), 'sent'),
    ...extra
  })
  return { service, audits, events, sent, toContact, world, turns, msg, setSpace: (s: Partial<SpaceSettings>) => (space = { ...space, ...s }) }
}

describe('trusted contacts (043 part B)', () => {
  it('AC-3.1 (043) a listed contact runs the contact agent and gets the answer, with mark and disclosure on the first', async () => {
    const r = rig()
    expect(await r.service.inbound('whatsapp:personal', r.msg('what are your hours?'))).toBe('handled')
    expect(r.turns).toEqual(['what are your hours?'])
    expect(r.sent).toEqual(["🤖 I'm Alma, Felix's assistant.\nHello!"])
    r.world.now += 60_000
    await r.service.inbound('whatsapp:personal', r.msg('and prices?'))
    expect(r.sent[1]).toBe('🤖 Hello!')
  })

  it('AC-3.8 (043) slash commands and yes/no are plain text for a contact', async () => {
    const r = rig()
    await r.service.inbound('whatsapp:personal', r.msg('/nuevo'))
    r.world.now += 60_000
    await r.service.inbound('whatsapp:personal', r.msg('sí'))
    expect(r.turns).toEqual(['/nuevo', 'sí'])
    expect(r.service.requests()).toEqual([])
  })

  it('AC-3.1 (043) two contacts get two threads, the same contact keeps its own', () => {
    const r = rig()
    let n = 0
    const make = () => `t${++n}`
    const a = r.service.contactThread('whatsapp:personal', ANA, () => true, make)
    const b = r.service.contactThread('whatsapp:personal', '5491100000001', () => true, make)
    expect(a).not.toBe(b)
    expect(r.service.contactThread('whatsapp:personal', ANA, () => true, make)).toBe(a)
    // a thread the owner deleted is made again
    expect(r.service.contactThread('whatsapp:personal', ANA, () => false, make)).not.toBe(a)
  })

  it('AC-2.4 (043) a removed contact is unknown: no agent, no answer', async () => {
    const r = rig({ space: { contacts: [] } })
    await r.service.inbound('whatsapp:personal', r.msg('hi'))
    expect(r.turns).toEqual([])
    expect(r.sent).toEqual([])
    expect(r.service.inbox().entries).toHaveLength(1)
  })

  it('AC-2.6 (043) blocked is dropped with no reply and no inbox entry', async () => {
    const r = rig({ space: { contacts: [], blocked: [ANA] } })
    await r.service.inbound('whatsapp:personal', r.msg('hi'))
    expect(r.sent).toEqual([])
    expect(r.service.inbox().entries).toHaveLength(0)
    expect(r.audits.some((a) => a.action === 'contact.blocked')).toBe(true)
  })

  it('AC-3.7 (043) failure, offline or cap gives the fixed text and the error never reaches the contact', async () => {
    const r = rig({
      turn: () => {
        throw new Error('boom sk-SECRET-123')
      }
    })
    await r.service.inbound('whatsapp:personal', r.msg('hi'))
    expect(r.sent).toHaveLength(1)
    expect(r.sent[0]).toContain("I can't help right now")
    expect(JSON.stringify([r.sent, r.service.inbox(), r.audits])).not.toContain('SECRET')
    expect(r.service.inbox().entries.some((e) => e.kind === 'failure')).toBe(true)

    const capped = rig({ space: { dailyCapUsd: 0.01 } })
    await capped.service.inbound('whatsapp:personal', capped.msg('one'))
    capped.world.now += 60_000
    await capped.service.inbound('whatsapp:personal', capped.msg('two'))
    expect(capped.turns).toEqual(['one'])
    expect(capped.sent[1]).toContain("I can't help right now")
    expect(capped.service.inbox().entries.some((e) => e.kind === 'cap')).toBe(true)
  })

  it('AC-4.6 (043) media from a contact gets textOnly, an unknown gets nothing', async () => {
    const r = rig()
    await r.service.inbound('whatsapp:personal', r.msg('', { media: true }))
    expect(r.sent[0]).toContain('only read text')
    expect(r.turns).toEqual([])
    expect(r.service.inbox().entries[0].kind).toBe('media')
    const stranger = rig({ space: { contacts: [] } })
    await stranger.service.inbound('whatsapp:personal', stranger.msg('', { media: true }))
    expect(stranger.sent).toEqual([])
  })

  it('AC-6.7 (043) quiet window stores an unanswered contact message', async () => {
    const r = rig({ space: { quietWindow: { from: '22:00', to: '07:00' } }, hour: 23 })
    await r.service.inbound('whatsapp:personal', r.msg('are you there'))
    expect(r.turns).toEqual([])
    expect(r.sent).toEqual([])
    expect(r.service.inbox().entries[0]).toMatchObject({ kind: 'quiet', text: 'are you there' })
  })

  it('AC-7.2 (043) a listed contact over the rate is not run and is audited once', async () => {
    const r = rig()
    for (let i = 0; i < 15; i++) await r.service.inbound('whatsapp:personal', r.msg(`m${i}`))
    expect(r.turns.length).toBeLessThanOrEqual(10)
    expect(r.audits.filter((a) => a.action === 'contact.throttled')).toHaveLength(1)
  })

  it('AC-3.4 (043) an owner request is stored, the contact is told it was passed on, and it expires', async () => {
    const r = rig({ turn: () => ({ text: 'Let me check.', left: ['call me'], asked: ['wants the price list'], costUsd: 0 }) })
    await r.service.inbound('whatsapp:personal', r.msg('send me the price list'))
    expect(r.sent[0]).toContain('I passed your request on to Felix')
    expect(r.service.requests()).toHaveLength(1)
    expect(r.service.requests()[0]).toMatchObject({ who: 'Ana', summary: 'wants the price list', state: 'pending' })
    expect(r.service.inbox().entries.some((e) => e.kind === 'contact' && e.text === 'call me')).toBe(true)
    r.world.now += 24 * 3_600_000
    r.service.tick()
    expect(r.service.requests()[0].state).toBe('expired')
    expect(await r.service.answerRequest(r.service.requests()[0].id, 'allow')).toBe(false)
  })

  it('AC-3.5 (043) a refused request is told to the contact on its next message, never unprompted', async () => {
    const r = rig({ turn: (text) => (text === 'first' ? { text: 'ok', left: [], asked: ['do it'], costUsd: 0 } : { text: 'Hi again', left: [], asked: [], costUsd: 0 }) })
    await r.service.inbound('whatsapp:personal', r.msg('first'))
    const id = r.service.requests()[0].id
    expect(await r.service.answerRequest(id, 'refuse')).toBe(true)
    expect(r.sent).toHaveLength(1)
    expect(r.toContact).toEqual([])
    r.world.now += 60_000
    await r.service.inbound('whatsapp:personal', r.msg('second'))
    expect(r.sent[1]).toContain("That can't be done")
    expect(await r.service.answerRequest(id, 'allow')).toBe(false)
  })

  it('AC-3.6 (043) allow runs the owner agent, the draft waits, and it is sent only after send', async () => {
    const r = rig({ turn: () => ({ text: 'ok', left: [], asked: ['book a table'], costUsd: 0 }) })
    await r.service.inbound('whatsapp:personal', r.msg('book me a table'))
    const id = r.service.requests()[0].id
    expect(await r.service.answerRequest(id, 'send')).toBe(false)
    await r.service.answerRequest(id, 'allow')
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(r.service.requests()[0]).toMatchObject({ state: 'reply-ready', reply: 'Draft for Ana' })
    expect(r.toContact).toEqual([])
    await r.service.answerRequest(id, 'send')
    expect(r.toContact).toEqual(['🤖 Draft for Ana'])
    expect(await r.service.answerRequest(id, 'send')).toBe(false)
  })

  it('AC-4.3 (043) promote adds the contact and block drops later messages', async () => {
    const added: string[] = []
    const blocked: string[] = []
    const r = rig({ space: { contacts: [] } })
    const service = new ContactsService({
      settings: () => ({ ...defaultSettings('en'), telegram: { ...defaultSettings('en').telegram, chatId: 7, ownerUserId: 99 } }),
      store: new ContactsStore(join(dir, 'other.json'), () => {}, () => 's'),
      now: () => r.world.now, random: Math.random, id: () => 'x', audit: () => {}, log: () => {}, broadcast: () => {},
      addContact: (_s, c) => (added.push(c.handle), true),
      blockHandle: (_s, h) => (blocked.push(h), true)
    })
    await service.inbound('whatsapp:personal', r.msg('hello'))
    const id = service.inbox().entries[0].id
    expect(service.fromInbox(id, 'promote')).toBe(true)
    expect(added).toEqual([ANA])
    expect(service.inbox().entries).toHaveLength(0)
    await service.inbound('whatsapp:personal', r.msg('again'))
    expect(service.fromInbox(service.inbox().entries[0].id, 'block')).toBe(true)
    expect(blocked).toEqual([ANA])
  })

  it('AC-2.5 (043) invite codes bind by from.id, once, and a bind code is not an invite', () => {
    const added: string[] = []
    const r = rig()
    const service = new ContactsService({
      settings: () => defaultSettings('en'), store: new ContactsStore(join(dir, 'inv.json'), () => {}, () => 's'), now: () => r.world.now, random: Math.random, id: () => 'x', audit: () => {}, log: () => {}, broadcast: () => {},
      addContact: (_s, c) => (added.push(`${c.name}:${c.handle}`), true)
    })
    const { code } = service.makeInvite('Pedro')
    expect(service.redeemInvite('telegram', 'WRONGCODE1', { id: 55 })).toBe(false)
    expect(service.redeemInvite('telegram', code, { id: 55 })).toBe(true)
    expect(added).toEqual(['Pedro:55'])
    expect(service.redeemInvite('telegram', code, { id: 56 })).toBe(false)
    const bind = service.makeBindCode().code
    expect(service.redeemInvite('telegram', bind, { id: 57 })).toBe(false)
    expect(service.redeemBind(code)).toBe(false)
  })

  it('AC-5.9 (043) nothing a contact wrote reaches the audit', async () => {
    const r = rig({ turn: () => ({ text: 'ok', left: ['SECRETWORD left'], asked: ['SECRETWORD ask'], costUsd: 0 }) })
    await r.service.inbound('whatsapp:personal', r.msg('SECRETWORD in the text'))
    expect(JSON.stringify(r.audits)).not.toContain('SECRETWORD')
  })
})

describe('company numbers (043 AC-8.6)', () => {
  it('AC-8.6 (043) deleting a company deletes its contacts; a company that still exists keeps them', async () => {
    const deleted: string[] = []
    const world = { now: new Date(2026, 11, 14, 15).getTime() }
    const service = new ContactsService({
      settings: () => defaultSettings('en'),
      store: new ContactsStore(join(dir, 'prune.json'), () => {}, () => 's'),
      now: () => world.now, random: Math.random, id: () => 'i', audit: () => {}, log: () => {}, broadcast: () => {},
      space: () => ({ ...emptySpaceSettings(), contacts: [{ id: 'c', name: 'Ana', handle: ANA }] }),
      contactTurn: async () => ({ text: 'ok', left: [], asked: ['x'], costUsd: 0.1 }),
      deleteThread: (id) => void deleted.push(id)
    })
    const msg = (space: 'whatsapp:company:acme' | 'whatsapp:company:live'): ExternalMessage => ({ inbound: { channel: 'whatsapp', space, jid: `${ANA}@s.whatsapp.net`, isGroup: false, fromSelfAccount: false, ageMs: 1, markedByAlma: false }, text: 'hi', media: false, send: async () => 'sent' })
    await service.inbound('whatsapp:company:acme', msg('whatsapp:company:acme'))
    world.now += 60_000
    await service.inbound('whatsapp:company:live', msg('whatsapp:company:live'))
    service.contactThread('whatsapp:company:acme', ANA, () => false, () => 'thread-acme')
    expect(service.requests()).toHaveLength(2)
    service.prune(['live'])
    expect(service.requests().map((r) => r.space)).toEqual(['whatsapp:company:live'])
    expect(deleted).toEqual(['thread-acme'])
  })
})

describe('export and erase (043 plan §4)', () => {
  it('AC-7.1 (043) contacts-state.json goes into the data export', async () => {
    const { existsSync, writeFileSync, mkdirSync } = await import('node:fs')
    const { exportPersonalData } = await import('../src/coordinator/privacy')
    const data = join(dir, 'data')
    mkdirSync(data)
    writeFileSync(join(data, 'contacts-state.json'), '{}')
    const out = exportPersonalData(data, dir)
    expect(existsSync(join(out, 'contacts-state.json'))).toBe(true)
  })
})
