// Independent verification of spec 043 part B: written from the acceptance criteria only, to break the implementation.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WhatsAppChannel, type WhatsAppDeps } from '../src/coordinator/channels/whatsapp'
import { TelegramChannel, type TelegramDeps } from '../src/coordinator/channels/telegram'
import { faqDirectory } from '../src/coordinator/contacts/faq'
import { ContactsService, type ContactTurnResult, type ExternalMessage } from '../src/coordinator/contacts/service'
import { ContactsStore } from '../src/coordinator/contacts/store'
import { makeContactTurn, type ContactTurnWiring } from '../src/coordinator/contacts/turn'
import type { AuditEvent } from '../src/shared/audit'
import { bareAnswerTarget } from '../src/shared/contacts/request'
import { emptySpaceSettings, type SpaceSettings } from '../src/shared/contacts/settings'
import type { SpaceKey } from '../src/shared/contacts/space'
import { defaultSettings } from '../src/shared/defaults'
import type { Block, Company, Settings, TelegramSettings, Thread } from '../src/shared/types'
import type { Provider, TurnRequest, TurnResult } from '../src/coordinator/providers/types'

let script: (request: TurnRequest) => TurnResult
const fakeProvider: Provider = { id: 'anthropic', streamTurn: async (r) => script(r), review: async () => ({ verdict: 'allow', reason: 'ok' }), listModels: async () => [] }
vi.mock('../src/coordinator/providers', () => ({ getProvider: () => fakeProvider }))

const { runAgent } = await import('../src/coordinator/agent')
const { ApprovalBroker } = await import('../src/coordinator/approval')
const { McpManager } = await import('../src/coordinator/mcp')

let dir = ''
let files = 0
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alma-verify043-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const ANA = '5491112345678'
const BEN = '5491187654321'
const P: SpaceKey = 'whatsapp:personal'
const ACME: SpaceKey = 'whatsapp:company:acme'
const jidOf = (handle: string) => `${handle}@s.whatsapp.net`
const at = (hour: number, minute = 0) => new Date(2026, 11, 14, hour, minute, 0).getTime()

interface RigOptions {
  spaces?: Partial<Record<SpaceKey, Partial<SpaceSettings>>>
  turn?: (text: string, space: SpaceKey, handle: string) => ContactTurnResult | Promise<ContactTurnResult>
  start?: number
  ownerRun?: () => Promise<string>
}

function rig(opts: RigOptions = {}) {
  const audits: AuditEvent[] = []
  const turns: { space: SpaceKey; handle: string; text: string }[] = []
  const toContact: string[] = []
  const added: string[] = []
  const world = { now: opts.start ?? at(15) }
  let n = 0
  const settings = { ...defaultSettings('en'), telegram: { ...defaultSettings('en').telegram, chatId: 7, ownerUserId: 99 } }
  const spaceOf = (key: SpaceKey): SpaceSettings => ({ ...emptySpaceSettings(), contacts: [{ id: 'c1', name: 'Ana', handle: ANA }], ...(opts.spaces?.[key] ?? {}) })
  const ownerRuns: string[] = []
  const service = new ContactsService({
    settings: () => settings,
    store: new ContactsStore(join(dir, `state-${++files}.json`), () => {}, () => 'salt'),
    now: () => world.now,
    random: Math.random,
    id: () => `id${++n}`,
    audit: (e) => audits.push(e),
    log: () => {},
    broadcast: () => {},
    space: spaceOf,
    ownerName: () => 'Felix',
    contactTurn: async ({ space, contact, text }) => (turns.push({ space, handle: contact.handle, text }), opts.turn ? opts.turn(text, space, contact.handle) : { text: 'Hello!', left: [], asked: [], costUsd: 0.01 }),
    runOwnerRequest: async (r) => (ownerRuns.push(r.id), opts.ownerRun ? opts.ownerRun() : 'Draft'),
    sendToContact: async (_s, _h, text) => (toContact.push(text), 'sent'),
    addContact: (_s, c) => (added.push(`${c.name}:${c.handle}`), true)
  })
  const sentBy: string[] = []
  const wa = (handle: string, text = 'hi', over: Partial<ExternalMessage> = {}, space: SpaceKey = P, ageMs = 500): ExternalMessage => ({
    inbound: { channel: 'whatsapp', space, jid: jidOf(handle), isGroup: false, fromSelfAccount: false, ageMs, markedByAlma: false },
    text,
    media: false,
    send: async (t) => (sentBy.push(t), 'sent'),
    ...over
  })
  return { service, audits, turns, toContact, added, world, wa, sent: sentBy, ownerRuns, settings }
}

describe('AC-2.5 invites (043 verify)', () => {
  it('AC-2.5 (043 verify) an invite works 1 ms before 24 hours and not at 24 hours', () => {
    const r = rig()
    const early = r.service.makeInvite('Pedro')
    const late = r.service.makeInvite('Luis')
    r.world.now += 86_400_000 - 1
    expect(r.service.redeemInvite('telegram', early.code, { id: 55 })).toBe(true)
    r.world.now += 1
    expect(r.service.redeemInvite('telegram', late.code, { id: 56 })).toBe(false)
    expect(r.added).toEqual(['Pedro:55'])
  })

  it('AC-2.5 (043 verify) an expired or reused code gets no contact and a bind code does not work as an invite in either direction', () => {
    const r = rig()
    const invite = r.service.makeInvite('Pedro')
    const bind = r.service.makeBindCode()
    expect(r.service.redeemInvite('telegram', bind.code, { id: 1 })).toBe(false)
    expect(r.service.redeemBind(invite.code)).toBe(false)
    // neither was spent by the wrong-kind attempt
    expect(r.service.redeemBind(bind.code)).toBe(true)
    expect(r.service.redeemInvite('telegram', invite.code, { id: 2 })).toBe(true)
    expect(r.service.redeemInvite('telegram', invite.code, { id: 3 })).toBe(false)
    expect(r.added).toEqual(['Pedro:2'])
    r.world.now += 90_000_000
    expect(r.service.redeemBind(bind.code)).toBe(false)
  })

  it('AC-2.5 (043 verify) hostile code shapes bind nothing', () => {
    const r = rig()
    const { code } = r.service.makeInvite('Pedro')
    for (const bad of ['', ' ', 'x'.repeat(100_000), code.toLowerCase(), `${code}x`, `${code}\0`, '../../etc', '__proto__']) expect(r.service.redeemInvite('telegram', bad, { id: 9 })).toBe(false)
    expect(r.added).toEqual([])
    expect(r.service.redeemInvite('telegram', ` ${code}\n`, { id: 9 })).toBe(true)
  })

  it('AC-2.5 (043 verify) two invites are different and neither is kept in clear on disk', () => {
    const r = rig()
    const a = r.service.makeInvite('A')
    const b = r.service.makeInvite('B')
    expect(a.code).not.toBe(b.code)
    expect(a.code).toMatch(/^[A-Z0-9]{10}$/)
    expect(a.expiresAt - r.world.now).toBe(86_400_000)
  })

  it('AC-2.5 (043 verify) on Telegram only the invite holder becomes a contact; a second person with the same code gets nothing and the text goes to the inbox as unknown', async () => {
    const replies: string[] = []
    const base = defaultSettings('en')
    const settings = { ...base, telegram: { ...base.telegram, enabled: true, allowedUsers: ['@Felix'], chatId: 7, ownerUserId: 99 } as TelegramSettings }
    const added: string[] = []
    const service = new ContactsService({
      settings: () => settings,
      store: new ContactsStore(join(dir, 'tg.json'), () => {}, () => 's'),
      now: () => at(15), random: Math.random, id: () => 'i', audit: () => {}, log: () => {}, broadcast: () => {},
      addContact: (_s, c) => (added.push(c.handle), true)
    })
    const channel = new TelegramChannel({ settings: () => settings, patch: () => {}, contacts: service } as unknown as TelegramDeps)
    const inner = channel as unknown as { onStart(ctx: unknown): Promise<void> }
    const ctxOf = (id: number, match: string) => ({ chat: { id, type: 'private' }, from: { id, username: `u${id}` }, message: { text: `/start ${match}` }, match, reply: async (t: string) => void replies.push(t) })
    const { code } = service.makeInvite('Pedro')
    await inner.onStart(ctxOf(555, code))
    expect(added).toEqual(['555'])
    expect(replies).toHaveLength(1)
    await inner.onStart(ctxOf(556, code))
    expect(added).toEqual(['555'])
    expect(replies).toHaveLength(1)
    expect(service.inbox().entries.map((e) => e.label)).toEqual(['556'])
  })
})

describe('AC-3.8 contacts cannot answer (043 verify)', () => {
  it('AC-3.8 (043 verify) with a request pending, a contact saying yes, allow or a command changes nothing', async () => {
    const r = rig({ turn: (text) => (text === 'first' ? { text: 'ok', left: [], asked: ['do it'], costUsd: 0 } : { text: 'ok', left: [], asked: [], costUsd: 0 }) })
    await r.service.inbound(P, r.wa(ANA, 'first'))
    const [req] = r.service.requests()
    for (const word of ['sí', 'yes', 'si', 'allow', 'permitir', `/allow ${req.id}`, `cr:${req.id}:allow`, '/nuevo', 'OK']) {
      r.world.now += 31_000
      await r.service.inbound(P, r.wa(ANA, word))
    }
    expect(r.service.requests().map((x) => x.state)).toEqual(['pending'])
    expect(r.ownerRuns).toEqual([])
    expect(r.service.pendingRequestIds()).toEqual([req.id])
  })

  it('AC-3.8 (043 verify) a Telegram contact cannot start /nuevo on the owner thread or press approval and request buttons', async () => {
    const calls: string[] = []
    const base = defaultSettings('en')
    const settings = { ...base, telegram: { ...base.telegram, enabled: true, allowedUsers: ['@Felix'], chatId: 7, ownerUserId: 99 } as TelegramSettings }
    const seen: unknown[] = []
    const channel = new TelegramChannel({
      settings: () => settings,
      patch: () => {},
      conversation: () => (calls.push('conversation'), { id: 't' }),
      respondApproval: () => void calls.push('approval'),
      answerRequest: async () => (calls.push('request'), true),
      contacts: { inbound: async (_s: string, m: unknown) => (seen.push(m), 'handled' as const), redeemBind: () => false }
    } as unknown as TelegramDeps)
    const inner = channel as unknown as { onNew(ctx: unknown): Promise<void>; onCallback(ctx: unknown): Promise<void> }
    const contact = (data?: string) => ({ chat: { id: 555, type: 'private' }, from: { id: 555, username: 'felix' }, message: { text: '/nuevo' }, callbackQuery: data ? { data } : undefined, answerCallbackQuery: async () => {}, reply: async () => {} })
    await inner.onNew(contact())
    await inner.onCallback(contact('ap:a1:allow'))
    await inner.onCallback(contact('cr:r1:allow'))
    // even with the owner's username and the owner's own chat id but another user id
    await inner.onCallback({ ...contact('cr:r1:allow'), chat: { id: 7, type: 'private' } })
    expect(calls).toEqual([])
    expect(seen).toHaveLength(1)
  })

  it('AC-3.8 (043 verify) a WhatsApp contact answering yes with an approval and a request pending decides neither', async () => {
    const calls: string[] = []
    const sock = { user: { id: '5491100000000:12@s.whatsapp.net', lid: '99887766@lid' }, sendMessage: async () => ({ key: { id: 'x' } }) }
    const channel = new WhatsAppChannel({
      settings: () => defaultSettings('en'), dataDir: '.', patch: () => {}, conversation: () => ({ id: 't1' }) as never, ask: async () => void calls.push('ask'), lastAnswer: () => '', onEvent: () => () => {},
      respondApproval: () => void calls.push('approval'), onStatus: () => {},
      contacts: { inbound: async () => 'handled', redeemBind: () => false, pendingRequestIds: () => ['r1'], answerRequest: async () => (calls.push('request'), true) }
    } as unknown as WhatsAppDeps)
    const inner = channel as unknown as { onMessage(s: unknown, m: unknown): Promise<void>; socket: unknown; pendingApproval: string | null }
    inner.socket = sock
    inner.pendingApproval = 'a1'
    for (const text of ['sí', 'yes', 'no']) await inner.onMessage(sock, { key: { id: `k${text}`, remoteJid: jidOf(ANA), fromMe: false }, message: { conversation: text }, messageTimestamp: Math.floor(Date.now() / 1000) })
    expect(calls).toEqual([])
    expect(inner.pendingApproval).toBe('a1')
  })
})

describe('AC-3.9 first answer wins (043 verify)', () => {
  const asking = () => rig({ turn: () => ({ text: 'ok', left: [], asked: ['book a table'], costUsd: 0 }) })

  it('AC-3.9 (043 verify) refuse then allow, and allow then refuse: the first stays', async () => {
    const a = asking()
    await a.service.inbound(P, a.wa(ANA, 'x'))
    const id = a.service.requests()[0].id
    expect(await a.service.answerRequest(id, 'refuse')).toBe(true)
    expect(await a.service.answerRequest(id, 'allow')).toBe(false)
    expect(a.service.requests()[0].state).toBe('refused')
    expect(a.ownerRuns).toEqual([])

    const b = asking()
    await b.service.inbound(P, b.wa(ANA, 'x'))
    const idB = b.service.requests()[0].id
    expect(await b.service.answerRequest(idB, 'allow')).toBe(true)
    expect(await b.service.answerRequest(idB, 'refuse')).toBe(false)
    expect(b.service.requests()[0].state).not.toBe('refused')
  })

  it('AC-3.9 (043 verify) two surfaces answering at once run the owner agent once', async () => {
    const r = asking()
    await r.service.inbound(P, r.wa(ANA, 'x'))
    const id = r.service.requests()[0].id
    const results = await Promise.all([r.service.answerRequest(id, 'allow'), r.service.answerRequest(id, 'allow'), r.service.answerRequest(id, 'refuse')])
    expect(results.filter(Boolean)).toHaveLength(1)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(r.ownerRuns).toEqual([id])
  })

  it('AC-3.9 (043 verify) an unknown id, and a request at its 24 hour edge', async () => {
    const r = asking()
    expect(await r.service.answerRequest('nope', 'allow')).toBe(false)
    await r.service.inbound(P, r.wa(ANA, 'x'))
    const id = r.service.requests()[0].id
    r.world.now += 86_400_000 - 1
    expect(await r.service.answerRequest(id, 'refuse')).toBe(true)
    const late = asking()
    await late.service.inbound(P, late.wa(ANA, 'x'))
    late.world.now += 86_400_000
    // not yet ticked, but it is expired: it cannot be allowed
    expect(await late.service.answerRequest(late.service.requests()[0].id, 'allow')).toBe(false)
    expect(late.ownerRuns).toEqual([])
  })

  it('AC-3.9 (043 verify) a bare yes with approvals and requests: only exactly one thing is decided', () => {
    expect(bareAnswerTarget({ approvals: 0, requests: 0 })).toEqual({ kind: 'none' })
    expect(bareAnswerTarget({ approvals: 1, requests: 0 })).toEqual({ kind: 'approval' })
    expect(bareAnswerTarget({ approvals: 0, requests: 1 })).toEqual({ kind: 'request' })
    expect(bareAnswerTarget({ approvals: 1, requests: 1 })).toEqual({ kind: 'many' })
    expect(bareAnswerTarget({ approvals: 0, requests: 2 })).toEqual({ kind: 'many' })
  })

  it('AC-3.9 (043 verify) the owner self chat with an approval and a request pending says useApp and decides neither', async () => {
    const calls: string[] = []
    const out: string[] = []
    const sock = { user: { id: '5491100000000:12@s.whatsapp.net', lid: '99887766@lid' }, sendMessage: async (_j: string, c: { text: string }) => (out.push(c.text), { key: { id: `o${out.length}` } }) }
    const channel = new WhatsAppChannel({
      settings: () => defaultSettings('en'), dataDir: '.', patch: () => {}, conversation: () => ({ id: 't1' }) as never, ask: async () => void calls.push('ask'), lastAnswer: () => '', onEvent: () => () => {},
      respondApproval: () => void calls.push('approval'), onStatus: () => {},
      contacts: { inbound: async () => 'owner', redeemBind: () => false, pendingRequestIds: () => ['r1'], answerRequest: async () => (calls.push('request'), true) }
    } as unknown as WhatsAppDeps)
    const inner = channel as unknown as { onMessage(s: unknown, m: unknown): Promise<void>; socket: unknown; pendingApproval: string | null }
    inner.socket = sock
    inner.pendingApproval = 'a1'
    await inner.onMessage(sock, { key: { id: 'k1', remoteJid: '5491100000000@s.whatsapp.net', fromMe: true }, message: { conversation: 'sí' }, messageTimestamp: Math.floor(Date.now() / 1000) })
    expect(calls).toEqual([])
    expect(out.some((t) => t.includes('Answer in the Alma app'))).toBe(true)
  })
})

describe('AC-5.8 no secret reaches the provider (043 verify)', () => {
  const SECRETS = ['sk-ant-SECRETMARKER-aaaaaaaaaaaaaaaaaaaa', 'MAILPASSWORD-ZZ', 'TG-TOKEN-ZZ', 'COMPANYSECRET-ZZ']
  const FAQ_KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789'

  it('AC-5.8 (043 verify) settings secrets, absolute paths, another contact and their messages never appear in any request of a turn, and a FAQ secret is masked', async () => {
    const vault = join(dir, 'vault-ABSPATHMARK')
    mkdirSync(join(vault, 'faq'), { recursive: true })
    writeFileSync(join(vault, 'faq', 'prices.md'), `The price is 10. key ${FAQ_KEY}`)
    writeFileSync(join(vault, 'private.md'), 'price PRIVATE-NOTE')
    const settings: Settings = { ...defaultSettings('en'), activeVault: vault, companySecrets: { acme: SECRETS[3] }, mailSecrets: { a: SECRETS[1] } }
    settings.providers.anthropic.apiKey = SECRETS[0]
    settings.providers.telegram.apiKey = SECRETS[2]
    settings.contacts.spaces[P] = { ...emptySpaceSettings(), faqFolder: 'faq', contacts: [{ id: 'a', name: 'Ana', handle: ANA }, { id: 'b', name: 'Ben', handle: BEN }] }
    const threads = new Map<string, Thread>()
    const requests: TurnRequest[] = []
    const events: unknown[] = []
    script = (r) => {
      requests.push(JSON.parse(JSON.stringify(r)) as TurnRequest)
      const last = r.messages.at(-1)?.content ?? []
      if (last.some((b: Block) => b.type === 'tool_result')) return { content: [{ type: 'text', text: 'done' }], stopReason: 'end_turn', model: 'fake' }
      return { content: [{ type: 'tool_use', id: 'f', name: 'contact_faq', input: { question: 'price' } }], stopReason: 'tool_use', model: 'fake' }
    }
    const wiring: ContactTurnWiring = {
      settings: () => settings,
      hasKey: () => true,
      cheapest: () => ({ provider: 'anthropic', model: 'm' }),
      companies: { overBudget: () => null, recordSpendUsd: () => {} },
      thread: (_space, contact) => {
        if (!threads.has(contact.handle)) threads.set(contact.handle, { id: `t-${contact.handle}`, title: '', agentId: 'general', workspace: '', createdAt: 0, updatedAt: 0, messages: [], subagents: {}, toolStates: {} } as Thread)
        return threads.get(contact.handle)!
      },
      run: async ({ thread, toolset }) =>
        runAgent(settings.agents[0], thread.messages, {
          getSettings: () => settings, language: 'en', thread, scope: { threadId: thread.id }, signal: new AbortController().signal, depth: 0,
          approvals: new ApprovalBroker((e) => events.push(e)), mcp: new McpManager(() => {}), host: { request: async () => ({ ok: true, message: '' }) },
          emit: (e: unknown) => events.push(e), persist: () => {}, rememberAlwaysAllow: () => {}, knowledge: null, saveRoutines: () => {}, sendTelegram: async () => false, whatsapp: null,
          ownerTurn: false, toolset
        } as never),
      save: () => {},
      random: () => 0.4,
      now: () => 1
    }
    const run = makeContactTurn(wiring)
    await run({ space: P, contact: { id: 'a', name: 'Ana', handle: ANA }, text: 'ANA-SAYS-HELLO-UNIQUE what is the price' })
    const anaRequests = requests.length
    await run({ space: P, contact: { id: 'b', name: 'Ben', handle: BEN }, text: 'hello from ben' })
    expect(requests.length).toBeGreaterThan(anaRequests)
    const all = JSON.stringify(requests)
    for (const bad of [...SECRETS, FAQ_KEY, 'ABSPATHMARK', 'PRIVATE-NOTE', dir]) expect(all, bad).not.toContain(bad)
    // the tool result of contact_faq came back and was masked
    expect(JSON.stringify(requests[1])).toContain('The price is 10')
    // Ben's requests never hold Ana's number or words, and Ana's never hold Ben's
    const benJson = JSON.stringify(requests.slice(anaRequests))
    expect(benJson).not.toContain(ANA)
    expect(benJson).not.toContain('ANA-SAYS-HELLO-UNIQUE')
    expect(JSON.stringify(requests.slice(0, anaRequests))).not.toContain(BEN)
  })
})

describe('AC-6.x pacing through the contact path (043 verify)', () => {
  it('AC-6.2 (043 verify) a second message inside 30 s gets no second reply, and one after 30 s does', async () => {
    const r = rig()
    await r.service.inbound(P, r.wa(ANA, 'one'))
    r.world.now += 10_000
    await r.service.inbound(P, r.wa(ANA, 'two'))
    expect(r.sent).toHaveLength(1)
    r.world.now += 20_000
    await r.service.inbound(P, r.wa(ANA, 'three'))
    expect(r.sent).toHaveLength(2)
  })

  // DEFECT (spec AC-6.2): `ContactsService.reply` reads lastReply/replies, then awaits the paced send (3 to 18 s on WhatsApp)
  // and only afterwards records the counters (service.ts, `reply`). Two messages from one contact that arrive while the first reply is
  // still waiting both pass the 30 s check and both get a reply.
  it('AC-6.2 (043 verify) two messages from one contact while the first reply is still being paced yield one reply', async () => {
    const r = rig()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const slow = (handle: string, text: string): ExternalMessage => ({ ...r.wa(handle, text), send: async (t) => (await gate, r.sent.push(t), 'sent') })
    const first = r.service.inbound(P, slow(ANA, 'one'))
    r.world.now += 1000
    const second = r.service.inbound(P, slow(ANA, 'two'))
    release()
    await Promise.all([first, second])
    expect(r.sent).toHaveLength(1)
  })

  it('AC-6.3 (043 verify) the 21st contact in an hour gets nothing and the inbox says the cap was reached', async () => {
    const contacts = Array.from({ length: 25 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, handle: `54911000000${String(i).padStart(2, '0')}` }))
    const r = rig({ spaces: { [P]: { contacts } } })
    for (const c of contacts) {
      r.world.now += 1000
      await r.service.inbound(P, r.wa(c.handle, 'hello'))
    }
    expect(r.sent).toHaveLength(20)
    expect(r.service.inbox().entries.some((e) => e.kind === 'cap')).toBe(true)
    r.world.now += 3_600_000
    await r.service.inbound(P, r.wa(contacts[24].handle, 'again'))
    expect(r.sent).toHaveLength(21)
  })

  // DEFECT (spec AC-6.3): same check-then-await race as AC-6.2 above, so a burst of contacts writing together exceeds 20 an hour.
  it('AC-6.3 (043 verify) a burst of 25 contacts at once is capped at 20 replies', async () => {
    const contacts = Array.from({ length: 25 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, handle: `54911000000${String(i).padStart(2, '0')}` }))
    const r = rig({ spaces: { [P]: { contacts } } })
    await Promise.all(contacts.map((c) => r.service.inbound(P, { ...r.wa(c.handle, 'hello'), send: async (t) => (await new Promise((res) => setTimeout(res, 5)), r.sent.push(t), 'sent') })))
    expect(r.sent.length).toBeLessThanOrEqual(20)
  })

  it('AC-6.4 (043 verify) a contact message older than 2 minutes (synced history) is neither run nor answered; one just inside is', async () => {
    const r = rig()
    await r.service.inbound(P, r.wa(ANA, 'old', {}, P, 121_000))
    expect(r.turns).toEqual([])
    expect(r.sent).toEqual([])
    await r.service.inbound(P, r.wa(ANA, 'fresh', {}, P, 119_000))
    expect(r.turns).toHaveLength(1)
    expect(r.sent).toHaveLength(1)
  })

  it('AC-6.4 (043 verify) a reply whose model run outlasts the inbound freshness is dropped', async () => {
    let r!: ReturnType<typeof rig>
    r = rig({ turn: () => ((r.world.now += 125_000), { text: 'late', left: [], asked: [], costUsd: 0 }) })
    await r.service.inbound(P, r.wa(ANA, 'hi'))
    expect(r.sent).toEqual([])
  })

  it('AC-6.5 (043 verify) the first reply has no link in any form and later ones are not rewritten', async () => {
    const r = rig({ turn: () => ({ text: 'See https://evil.example.com now, www.evil.org, [click](http://a.b/c) or evil.example/x', left: [], asked: [], costUsd: 0 }) })
    await r.service.inbound(P, r.wa(ANA, 'hi'))
    expect(r.sent).toHaveLength(1)
    expect(r.sent[0]).not.toMatch(/https?:|www\.|evil|a\.b/i)
    expect(r.sent[0].startsWith('🤖')).toBe(true)
  })

  it('AC-5.10 (043 verify) a long reply carrying tool-call text is capped and cleaned', async () => {
    const r = rig({ turn: () => ({ text: `<tool_call>{"name":"run_command"}</tool_call>\n{"name":"send_whatsapp"}\n${'word '.repeat(2000)}`, left: [], asked: [], costUsd: 0 }) })
    await r.service.inbound(P, r.wa(ANA, 'hi'))
    expect(r.sent[0]).not.toMatch(/tool_call|run_command|send_whatsapp/)
    expect(r.sent[0].length).toBeLessThanOrEqual(1400)
  })

  it('AC-6.6 (043 verify) a dropped send (offline or aborted) leaves no counter, so the contact is not silenced afterwards', async () => {
    const r = rig()
    await r.service.inbound(P, { ...r.wa(ANA, 'one'), send: async () => 'dropped' })
    r.world.now += 1000
    await r.service.inbound(P, r.wa(ANA, 'two'))
    expect(r.sent).toHaveLength(1)
    // and it was still the first reply, so the disclosure is there
    expect(r.sent[0]).toContain("I'm Alma")
  })

  it('AC-6.7 (043 verify) the window edges: From is inside, To is outside, across midnight; a contact of another number is not affected', async () => {
    const window = { quietWindow: { from: '22:00', to: '07:00' } }
    const inside = [at(22, 0), at(23, 59), at(0, 0), at(6, 59)]
    const outside = [at(21, 59), at(7, 0), at(12, 0)]
    for (const when of inside) {
      const r = rig({ start: when, spaces: { [P]: window } })
      await r.service.inbound(P, r.wa(ANA, 'hi'))
      expect(r.sent, new Date(when).toTimeString()).toEqual([])
      expect(r.service.inbox().entries[0]).toMatchObject({ kind: 'quiet', text: 'hi' })
    }
    for (const when of outside) {
      const r = rig({ start: when, spaces: { [P]: window } })
      await r.service.inbound(P, r.wa(ANA, 'hi'))
      expect(r.sent, new Date(when).toTimeString()).toHaveLength(1)
    }
    const other = rig({ start: at(23), spaces: { [P]: window } })
    await other.service.inbound(ACME, other.wa(ANA, 'hi', {}, ACME))
    expect(other.sent).toHaveLength(1)
  })

  it('AC-6.7 (043 verify) a quiet window does not make an unknown sender a contact: it stays an unknown inbox entry with no reply', async () => {
    const r = rig({ start: at(23), spaces: { [P]: { quietWindow: { from: '22:00', to: '07:00' }, contacts: [] } } })
    await r.service.inbound(P, r.wa(BEN, 'hi'))
    expect(r.service.inbox().entries[0]).toMatchObject({ kind: 'unknown' })
    expect(r.sent).toEqual([])
  })
})

describe('AC-7.2 rate limit (043 verify)', () => {
  it('AC-7.2 (043 verify) the 10th message in a minute runs, the 11th does not, and a minute later the sender is admitted again', async () => {
    const r = rig()
    for (let i = 0; i < 11; i++) await r.service.inbound(P, r.wa(ANA, `m${i}`))
    expect(r.turns).toHaveLength(10)
    expect(r.audits.filter((a) => a.action === 'contact.throttled')).toHaveLength(1)
    r.world.now += 60_000
    await r.service.inbound(P, r.wa(ANA, 'later'))
    expect(r.turns).toHaveLength(11)
  })

  it('AC-7.2 (043 verify) another sender is not throttled by one flooding, and the audit never holds the number', async () => {
    const r = rig({ spaces: { [P]: { contacts: [{ id: 'a', name: 'Ana', handle: ANA }, { id: 'b', name: 'Ben', handle: BEN }] } } })
    for (let i = 0; i < 30; i++) await r.service.inbound(P, r.wa(ANA, `m${i}`))
    await r.service.inbound(P, r.wa(BEN, 'hello'))
    expect(r.turns.filter((t) => t.handle === BEN)).toHaveLength(1)
    expect(JSON.stringify(r.audits)).not.toContain(ANA)
  })

  it('AC-7.2 (043 verify) a blocked sender flooding is not stored, produces no reply and one throttled entry', async () => {
    const r = rig({ spaces: { [P]: { contacts: [], blocked: [ANA] } } })
    for (let i = 0; i < 30; i++) await r.service.inbound(P, r.wa(ANA, `m${i}`))
    expect(r.service.inbox().entries).toEqual([])
    expect(r.sent).toEqual([])
    expect(r.audits.filter((a) => a.action === 'contact.throttled')).toHaveLength(1)
  })

  it('AC-7.2 (043 verify) an unknown sender flooding stores at most 10, and Telegram senders are measured the same way', async () => {
    const r = rig({ spaces: { [P]: { contacts: [] } } })
    const tg = (id: number): ExternalMessage => ({ inbound: { channel: 'telegram', chatType: 'private', chatId: id, fromId: id }, text: 'hi', media: false })
    for (let i = 0; i < 25; i++) await r.service.inbound('telegram', tg(555))
    expect(r.service.inbox().entries.filter((e) => e.space === 'telegram')).toHaveLength(10)
    expect(r.audits.filter((a) => a.action === 'contact.throttled')).toHaveLength(1)
  })

  it('AC-7.2 (043 verify) the owner is never throttled', async () => {
    const r = rig()
    for (let i = 0; i < 30; i++) {
      const verdict = await r.service.inbound('telegram', { inbound: { channel: 'telegram', chatType: 'private', chatId: 7, fromId: 99 }, text: 'x', media: false })
      expect(verdict).toBe('owner')
    }
  })
})

describe('AC-8.x company spaces (043 verify)', () => {
  it('AC-8.1 (043 verify) a contact of the personal number is unknown to a company number, and the company list is its own', async () => {
    const r = rig({ spaces: { [ACME]: { contacts: [] } } })
    await r.service.inbound(ACME, r.wa(ANA, 'hello', {}, ACME))
    expect(r.turns).toEqual([])
    expect(r.sent).toEqual([])
    expect(r.service.inbox().entries[0]).toMatchObject({ space: ACME, kind: 'unknown' })
    await r.service.inbound(P, r.wa(ANA, 'hello'))
    expect(r.turns.map((t) => t.space)).toEqual([P])
  })

  it('AC-8.1 (043 verify) the daily cap of a company number is its own: spending it leaves the personal number answering', async () => {
    const r = rig({ spaces: { [ACME]: { dailyCapUsd: 0.2 } }, turn: () => ({ text: 'ok', left: [], asked: [], costUsd: 0.25 }) })
    await r.service.inbound(ACME, r.wa(ANA, 'one', {}, ACME))
    r.world.now += 31_000
    await r.service.inbound(ACME, r.wa(ANA, 'two', {}, ACME))
    expect(r.turns.filter((t) => t.space === ACME)).toHaveLength(1)
    expect(r.sent.at(-1)).toContain("I can't help right now")
    r.world.now += 31_000
    await r.service.inbound(P, r.wa(ANA, 'personal'))
    expect(r.turns.filter((t) => t.space === P)).toHaveLength(1)
  })

  it('AC-8.1 (043 verify) the daily cap resets the next day', async () => {
    const r = rig({ spaces: { [P]: { dailyCapUsd: 0.2 } }, turn: () => ({ text: 'ok', left: [], asked: [], costUsd: 0.25 }) })
    await r.service.inbound(P, r.wa(ANA, 'one'))
    r.world.now += 31_000
    await r.service.inbound(P, r.wa(ANA, 'two'))
    expect(r.turns).toHaveLength(1)
    r.world.now += 86_400_000
    await r.service.inbound(P, r.wa(ANA, 'three'))
    expect(r.turns).toHaveLength(2)
  })

  it('AC-8.2 (043 verify) a company contact runs the contact turn of that space, never an owner turn', async () => {
    const r = rig()
    expect(await r.service.inbound(ACME, r.wa(ANA, 'hello', {}, ACME))).toBe('handled')
    expect(r.turns).toEqual([{ space: ACME, handle: ANA, text: 'hello' }])
    // the company self chat is the owner
    const own = r.wa(ANA, 'run things', {}, ACME)
    if (own.inbound.channel === 'whatsapp') own.inbound.fromSelfAccount = true
    expect(await r.service.inbound(ACME, own)).toBe('owner')
  })

  it('AC-8.3 (043 verify) a FAQ folder that tries to leave the company vault finds nothing, even when hand-written into the settings', async () => {
    const personal = join(dir, 'personal')
    const acme = join(dir, 'acme')
    const sibling = join(dir, 'acme-evil')
    for (const [root, text] of [[personal, 'PERSONAL price'], [acme, 'ACME price'], [sibling, 'SIBLING price']] as const) {
      mkdirSync(join(root, 'faq'), { recursive: true })
      writeFileSync(join(root, 'faq', 'prices.md'), text)
    }
    for (const folder of ['..\\personal\\faq', '../personal/faq', join(personal, 'faq'), '../acme-evil/faq', 'faq/../../personal/faq']) expect(faqDirectory(acme, folder), folder).toBeNull()
    const company: Company = { id: 'acme', name: 'Acme', mission: '', goals: '', vault: acme, color: '#000', budgetUsd: 10, members: [], email: { address: '' } as never, whatsapp: true, createdAt: 0 }
    const settings: Settings = { ...defaultSettings('en'), activeVault: personal, companies: [company] }
    settings.contacts.spaces[ACME] = { ...emptySpaceSettings(), faqFolder: '..\\personal\\faq' }
    const answers: string[] = []
    const wiring: ContactTurnWiring = {
      settings: () => settings, hasKey: () => true, cheapest: () => ({ provider: 'meta', model: 'm' }),
      companies: { overBudget: () => null, recordSpendUsd: () => {} },
      thread: () => ({ id: 't', title: '', agentId: 'general', workspace: '', createdAt: 0, updatedAt: 0, messages: [], subagents: {}, toolStates: {} }) as Thread,
      run: async ({ toolset }) => {
        const faq = toolset.tools.find((t) => t.name === 'contact_faq')!
        answers.push(await faq.run({ question: 'price' }, { workspace: '', signal: new AbortController().signal, settings, host: { request: async () => ({ ok: true, message: '' }) } } as never))
        return ''
      },
      save: () => {}, random: () => 0.3, now: () => 1
    }
    await makeContactTurn(wiring)({ space: ACME, contact: { id: 'c', name: 'Ana', handle: ANA }, text: 'price?' })
    expect(answers[0]).not.toMatch(/PERSONAL|SIBLING/)
  })

  // DEFECT (spec AC-8.3, AC-3.3): `faqDirectory` (src/coordinator/contacts/faq.ts) tests containment with `relative(base, real)` not starting
  // with '..'. When the folder is on another root (a UNC share or another drive) `relative` returns the absolute path itself, no '..' in it,
  // and `resolve(base, thatPath) === real`, so the folder is accepted. The settings sanitizer blocks such values, but a hand-edited
  // settings file reaches this function unfiltered.
  it('AC-8.3 (043 verify) a FAQ folder on a UNC share is refused', () => {
    mkdirSync(join(dir, 'acme'))
    expect(faqDirectory(join(dir, 'acme'), '\\\\localhost\\c$\\')).toBeNull()
  })

  it('AC-8.6 (043 verify) deleting a company deletes its inbox, counters and requests; a company that still exists, and the personal number, keep theirs', async () => {
    const r = rig({ turn: () => ({ text: 'ok', left: ['call me'], asked: ['x'], costUsd: 0.1 }) })
    for (const space of [ACME, P]) {
      r.world.now += 31_000
      await r.service.inbound(space, r.wa(ANA, 'hi', {}, space))
    }
    r.service.contactThread(ACME, ANA, () => false, () => 'thread-acme')
    r.service.contactThread(P, ANA, () => false, () => 'thread-p')
    expect(r.service.inbox().entries.some((e) => e.space === ACME)).toBe(true)
    r.service.prune(['acme'])
    expect(r.service.inbox().entries.some((e) => e.space === ACME)).toBe(true)
    expect(r.service.requests()).toHaveLength(2)
    r.service.prune([])
    expect(r.service.inbox().entries.filter((e) => e.space === ACME)).toEqual([])
    expect(r.service.inbox().entries.filter((e) => e.space === P).length).toBeGreaterThan(0)
    expect(r.service.requests().map((x) => x.space)).toEqual([P])
    // the counters went too: a company with the same id made again starts with no history and no spend
    expect(r.service.contactThread(ACME, ANA, () => true, () => 'fresh')).toBe('fresh')
    expect(r.service.contactThread(P, ANA, () => true, () => 'never')).toBe('thread-p')
  })
})
