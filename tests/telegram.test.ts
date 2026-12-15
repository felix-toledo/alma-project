import { Bot } from 'grammy'
import { describe, expect, it } from 'vitest'
import { ApprovalBroker } from '../src/coordinator/approval'
import { authorizeChat, splitForTelegram, TelegramChannel, type TelegramDeps } from '../src/coordinator/channels/telegram'
import { defaultSettings } from '../src/shared/defaults'
import { translate } from '../src/shared/i18n/messages'
import type { LiveEvent, PendingApproval, TelegramSettings } from '../src/shared/types'

const config = (over: Partial<TelegramSettings> = {}): TelegramSettings => ({
  enabled: true,
  allowedUsers: ['@Felix'],
  agentId: 'general',
  chatId: null,
  ownerUserId: null,
  threadId: null,
  ...over
})

describe('authorizeChat', () => {
  it('binds the first allowed user in a private chat, case-insensitively and ignoring @', () => {
    expect(authorizeChat(config(), { id: 7, type: 'private' }, 'felix')).toBe('bind')
    expect(authorizeChat(config(), { id: 7, type: 'private' }, 'otro')).toBe('denied')
    expect(authorizeChat(config(), { id: 7, type: 'private' }, undefined)).toBe('denied')
  })

  it('never accepts groups, even from an allowed user', () => {
    expect(authorizeChat(config(), { id: -100, type: 'group' }, 'felix')).toBe('denied')
    expect(authorizeChat(config({ chatId: -100 }), { id: -100, type: 'supergroup' }, 'felix')).toBe('denied')
  })

  it('once bound, only that chat works, whatever the username', () => {
    const bound = config({ chatId: 7 })
    expect(authorizeChat(bound, { id: 7, type: 'private' }, 'nuevo_nombre')).toBe('ok')
    expect(authorizeChat(bound, { id: 8, type: 'private' }, 'felix')).toBe('denied')
  })
})

describe('splitForTelegram', () => {
  it('keeps short text whole and splits long text at line breaks under the limit', () => {
    expect(splitForTelegram('hola')).toEqual(['hola'])
    const long = Array.from({ length: 50 }, (_, i) => `Línea ${i} ${'x'.repeat(90)}`).join('\n')
    const pieces = splitForTelegram(long, 1000)
    expect(pieces.length).toBeGreaterThan(4)
    expect(pieces.every((p) => p.length <= 1000)).toBe(true)
    expect(pieces.join('\n')).toBe(long)
  })
})

interface Sent {
  chatId: number
  text: string
  buttons: { text: string; data: string }[]
}

/** A channel with a fake bot (no network): approvals reach `sent`, and answers go to a real broker as index.ts wires them. */
function approvalRig() {
  const sent: Sent[] = []
  const settings = { ...defaultSettings('es'), telegram: config({ chatId: 7, threadId: 'tg-thread' }) }
  const events: LiveEvent[] = []
  const broker = new ApprovalBroker((event) => events.push(event))
  const deps = {
    settings: () => settings,
    respondApproval: (approvalId: string, decision: 'allow' | 'deny' | 'always') => broker.respond(approvalId, decision, 'telegram')
  } as unknown as TelegramDeps
  const channel = new TelegramChannel(deps)
  const bot = {
    api: {
      sendMessage: async (chatId: number, text: string, extra?: { reply_markup?: { inline_keyboard: { text: string; callback_data: string }[][] } }) => {
        const rows = extra?.reply_markup?.inline_keyboard ?? []
        sent.push({ chatId, text, buttons: rows.flat().map((b) => ({ text: b.text, data: b.callback_data })) })
        return { message_id: sent.length }
      },
      editMessageText: async () => undefined
    }
  }
  const inner = channel as unknown as { bot: unknown; onEvent(event: LiveEvent): void; onCallback(ctx: unknown): Promise<void> }
  inner.bot = bot
  const ask = async (overrides: Partial<PendingApproval>) => {
    const controller = new AbortController()
    const asked = broker.askAnswer(
      { threadId: 'tg-thread', toolUseId: 'tu1', toolName: 'create_company', input: { name: 'Acme' }, flagged: false, allowAlways: false, ...overrides },
      controller.signal
    )
    const request = events.filter((event): event is Extract<LiveEvent, { type: 'approval.request' }> => event.type === 'approval.request').at(-1)
    if (!request) throw new Error('no approval requested')
    inner.onEvent(request)
    for (let i = 0; i < 5; i++) await Promise.resolve()
    return { asked, approvalId: request.approval.approvalId }
  }
  const press = async (data: string, chat = { id: 7, type: 'private' }) => {
    const toasts: unknown[] = []
    await inner.onCallback({ callbackQuery: { data }, chat, from: { username: 'felix' }, answerCallbackQuery: async (arg: unknown) => void toasts.push(arg) })
    return toasts
  }
  const first = (): Sent => {
    const message = sent[0]
    if (!message) throw new Error('nothing sent')
    return message
  }
  return { sent, broker, ask, press, first }
}

describe('photos on Telegram (spec 030)', () => {
  it('AC-8.1 (030) Telegram photos still land as telegram-<id>.jpg', async () => {
    const saved: { name: string; bytes: number }[] = []
    const told: string[] = []
    const settings = { ...defaultSettings('es'), telegram: config({ chatId: 7, threadId: 'tg-thread' }) }
    const deps = {
      settings: () => settings,
      saveImage: (bytes: Buffer, name: string) => {
        saved.push({ name, bytes: bytes.length })
        return `C:\\inbox\\1abc-${name}`
      }
    } as unknown as TelegramDeps
    const channel = new TelegramChannel(deps)
    const inner = channel as unknown as { onPhoto(ctx: unknown): Promise<void>; onText(ctx: unknown, text: string): Promise<void> }
    inner.onText = async (_ctx, text) => void told.push(text)
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(new Uint8Array([1, 2, 3]))) as typeof fetch
    try {
      await inner.onPhoto({
        chat: { id: 7, type: 'private' },
        from: { username: 'felix' },
        message: { photo: [{ file_id: 'small', file_unique_id: 'u-small' }, { file_id: 'big', file_unique_id: 'AQADxyz' }], caption: 'look' },
        api: { getFile: async () => ({ file_path: 'photos/1.jpg' }) },
        reply: async () => undefined
      })
    } finally {
      globalThis.fetch = realFetch
    }
    // the biggest size goes to the inbox under its Telegram name, not through the attachments store
    expect(saved).toEqual([{ name: 'telegram-AQADxyz.jpg', bytes: 3 }])
    expect(told).toHaveLength(1)
    expect(told[0]).toContain('C:\\inbox\\1abc-telegram-AQADxyz.jpg')
    expect(told[0]).toContain('look_at_image')
  })
})

describe('a run waiting for approval on Telegram (spec 010)', () => {
  it('the Permitir press is handled while the run that asked is still waiting (grammY dispatches one update at a time)', async () => {
    const settings = { ...defaultSettings('es'), telegram: config({ chatId: 7, threadId: 'tg-thread' }) }
    const events: LiveEvent[] = []
    const broker = new ApprovalBroker((event) => events.push(event))
    let outcome: unknown = 'pending'
    const deps = {
      settings: () => settings,
      patch: () => {},
      conversation: () => ({ id: 'tg-thread' }),
      onEvent: () => () => {},
      lastAnswer: () => 'listo',
      // the run: asks for permission and finishes only once the broker has an answer
      ask: async () => {
        outcome = await broker.askAnswer({ threadId: 'tg-thread', toolUseId: 'tu1', toolName: 'create_company', input: {}, flagged: false, allowAlways: false }, new AbortController().signal)
      },
      respondApproval: (id: string, decision: 'allow' | 'deny' | 'always') => broker.respond(id, decision, 'telegram')
    } as unknown as TelegramDeps
    const channel = new TelegramChannel(deps)
    const bot = new Bot('1:fake', { botInfo: { id: 1, is_bot: true, first_name: 'a', username: 'a_bot', can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as never })
    bot.api.config.use(async () => ({ ok: true, result: { message_id: 1 } }) as never)
    ;(channel as unknown as { wire(bot: Bot): void }).wire(bot)
    const chat = { id: 7, type: 'private' as const }
    const from = { id: 7, is_bot: false, first_name: 'F', username: 'felix' }
    const handle = (bot as unknown as { handleUpdates(updates: unknown[]): Promise<void> }).handleUpdates.bind(bot)
    const text = { update_id: 1, message: { message_id: 1, date: 0, chat, from, text: 'creá una empresa' } }
    const first = handle([text])
    await new Promise((resolve) => setTimeout(resolve, 50))
    const request = events.find((event) => event.type === 'approval.request')
    if (request?.type !== 'approval.request') throw new Error('the run never asked')
    const press = { update_id: 2, callback_query: { id: 'c1', chat_instance: 'x', from, message: { message_id: 2, date: 0, chat }, data: `ap:${request.approval.approvalId}:allow` } }
    // polling hands the next batch only after the previous update's handler returned
    void first.then(() => handle([press]))
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(outcome).toEqual({ decision: 'allow', via: 'telegram' })
  })
})

describe('approvals on Telegram (spec 029)', () => {
  const es = (key: 'tg.allow' | 'tg.deny' | 'chan.seeOnDesktop') => translate('es', key)

  it('AC-2.8 (029) company tools ask only the bound chat, with Permitir and Rechazar and no Siempre, and create on Permitir', async () => {
    const t = approvalRig()
    const { asked, approvalId } = await t.ask({})
    expect(t.sent).toHaveLength(1)
    expect(t.first().chatId).toBe(7)
    expect(t.first().buttons).toEqual([
      { text: es('tg.allow'), data: `ap:${approvalId}:allow` },
      { text: es('tg.deny'), data: `ap:${approvalId}:deny` }
    ])
    // A conversation that is not the Telegram one never reaches the chat.
    await t.ask({ threadId: 'desktop-1' })
    expect(t.sent).toHaveLength(1)
    // A stranger's tap changes nothing.
    await t.press(`ap:${approvalId}:allow`, { id: 8, type: 'private' })
    expect(t.broker.pending().map((a) => a.approvalId)).toContain(approvalId)
    await t.press(`ap:${approvalId}:allow`)
    await expect(asked).resolves.toEqual({ decision: 'allow', via: 'telegram' })
  })

  it('AC-2.12 (029) telegram offers no Permitir when the proposal does not fit', async () => {
    const t = approvalRig()
    const long = { name: 'x'.repeat(2000) }
    const { asked, approvalId } = await t.ask({ input: long })
    expect(t.first().buttons).toEqual([{ text: es('tg.deny'), data: `ap:${approvalId}:deny` }])
    expect(t.first().text).toContain(es('chan.seeOnDesktop'))
    expect(t.first().text).not.toContain('xxxxx')
    // A stale or forged Permitir tap does not answer it: the desktop card still can.
    await t.press(`ap:${approvalId}:allow`)
    expect(t.broker.pending()).toHaveLength(1)
    await t.press(`ap:${approvalId}:deny`)
    await expect(asked).resolves.toEqual({ decision: 'deny', via: 'telegram' })
  })

  it('AC-2.12 (029) other tools keep the 1500-character cut and their buttons', async () => {
    const t = approvalRig()
    const { approvalId } = await t.ask({ toolName: 'write_file', input: { content: 'x'.repeat(3000) }, allowAlways: true })
    expect(t.first().buttons.map((b) => b.data)).toEqual([`ap:${approvalId}:allow`, `ap:${approvalId}:always`, `ap:${approvalId}:deny`])
    expect(t.first().text).toContain('…')
    expect(t.first().text).not.toContain(es('chan.seeOnDesktop'))
  })
})

describe('initiatives on Telegram (spec 035 T45)', () => {
  function initiativeRig(known: string[] = ['i1']) {
    const sent: Sent[] = []
    const edits: { chatId: number; messageId: number; text: string; keyboard: boolean }[] = []
    const answers: { id: string; answer: string }[] = []
    const settings = { ...defaultSettings('es'), telegram: config({ chatId: 7, threadId: 'tg-thread' }) }
    const deps = {
      settings: () => settings,
      initiativeFeedback: (id: string, answer: string) => {
        if (!known.includes(id)) return false
        answers.push({ id, answer })
        known.splice(known.indexOf(id), 1)
        return true
      }
    } as unknown as TelegramDeps
    const channel = new TelegramChannel(deps)
    const bot = {
      api: {
        sendMessage: async (chatId: number, text: string, extra?: { reply_markup?: { inline_keyboard: { text: string; callback_data: string }[][] } }) => {
          const rows = extra?.reply_markup?.inline_keyboard ?? []
          sent.push({ chatId, text, buttons: rows.flat().map((b) => ({ text: b.text, data: b.callback_data })) })
          return { message_id: 40 + sent.length }
        },
        editMessageText: async (chatId: number, messageId: number, text: string, extra?: { reply_markup?: unknown }) => void edits.push({ chatId, messageId, text, keyboard: extra?.reply_markup !== undefined })
      }
    }
    const inner = channel as unknown as { bot: unknown; onCallback(ctx: unknown): Promise<void> }
    inner.bot = bot
    const press = async (data: string, chat = { id: 7, type: 'private' }) => {
      const toasts: unknown[] = []
      await inner.onCallback({ callbackQuery: { data }, chat, from: { username: 'felix' }, answerCallbackQuery: async (arg: unknown) => void toasts.push(arg) })
      return toasts
    }
    return { channel, inner, sent, edits, answers, press, settings }
  }

  it('AC-4.1 (035) initiative buttons answer like approval buttons', async () => {
    const t = initiativeRig()
    expect(await t.channel.notifyInitiative({ id: 'i1', text: 'The dentist is tomorrow.', why: 'Te lo muestro porque es mañana' })).toBe(true)
    expect(t.sent).toHaveLength(1)
    expect(t.sent[0].chatId).toBe(7)
    expect(t.sent[0].text).toContain('The dentist is tomorrow.')
    expect(t.sent[0].text).toContain('Te lo muestro porque es mañana')
    expect(t.sent[0].buttons).toEqual([
      { text: translate('es', 'initiative.feedback.useful'), data: 'in:i1:useful' },
      { text: translate('es', 'initiative.feedback.notNow'), data: 'in:i1:notNow' },
      { text: translate('es', 'initiative.feedback.never'), data: 'in:i1:never' }
    ])
    // A tap from another chat is ignored: nothing recorded, nothing edited.
    await t.press('in:i1:never', { id: 8, type: 'private' })
    expect(t.answers).toEqual([])
    expect(t.edits).toEqual([])
    // An unknown id answers nothing and edits nothing.
    await t.press('in:zzz:useful')
    expect(t.answers).toEqual([])
    expect(t.edits).toEqual([])
    // The bound chat answers; the keyboard is removed and the line says it was answered.
    const toasts = await t.press('in:i1:notNow')
    expect(t.answers).toEqual([{ id: 'i1', answer: 'notNow' }])
    expect(t.edits).toEqual([{ chatId: 7, messageId: 41, text: `${t.sent[0].text}\n\n${translate('es', 'tg.answered')}`, keyboard: false }])
    expect(toasts).toHaveLength(1)
    // A second tap on the same message finds nothing left to answer.
    await t.press('in:i1:never')
    expect(t.answers).toHaveLength(1)
  })

  it('AC-4.1 (035) the messages remembered to be edited on an answer are bounded, the oldest forgotten first', async () => {
    const t = initiativeRig()
    for (let n = 1; n <= 80; n++) await t.channel.notifyInitiative({ id: `i${n}`, text: 'x', why: 'y' })
    const kept = (t.inner as unknown as { initiativeMessages: Map<string, unknown> }).initiativeMessages
    expect(kept.size).toBe(50)
    expect(kept.has('i1')).toBe(false)
    expect(kept.has('i80')).toBe(true)
  })

  it('AC-4.1 (035) a message with no buttons, and no chat bound, send nothing wrong', async () => {
    const plain = initiativeRig()
    await plain.channel.notifyInitiative({ id: 'i2', text: 'Result', why: 'why', buttons: false })
    expect(plain.sent[0].buttons).toEqual([])
    const unbound = initiativeRig()
    unbound.settings.telegram = config({ chatId: null })
    expect(await unbound.channel.notifyInitiative({ id: 'i3', text: 'x', why: 'y' })).toBe(false)
    expect(unbound.sent).toEqual([])
    // A malformed callback is not an answer.
    const t = initiativeRig()
    await t.press('in:i1:maybe')
    expect(t.answers).toEqual([])
  })
})

describe('unattended approvals on Telegram (spec 035 T53, T55)', () => {
  const rig = () => {
    const sent: { chatId: number; text: string; keyboard: boolean }[] = []
    const edits: { chatId: number; messageId: number; text: string; keyboard: boolean }[] = []
    const settings = { ...defaultSettings('es'), telegram: config({ chatId: 7, threadId: 'tg-thread' }) }
    const channel = new TelegramChannel({ settings: () => settings } as unknown as TelegramDeps)
    const inner = channel as unknown as { bot: unknown; onEvent(event: LiveEvent): void }
    inner.bot = {
      api: {
        sendMessage: async (chatId: number, text: string, extra?: { reply_markup?: unknown }) => (sent.push({ chatId, text, keyboard: extra?.reply_markup !== undefined }), { message_id: 90 }),
        editMessageText: async (chatId: number, messageId: number, text: string, extra?: { reply_markup?: unknown }) => void edits.push({ chatId, messageId, text, keyboard: extra?.reply_markup !== undefined })
      }
    }
    return { channel, inner, sent, edits }
  }
  const approval: PendingApproval = { approvalId: 'a1', threadId: 'routine-thread', toolUseId: 'u', toolName: 'shell', input: { command: 'dir' }, flagged: false, allowAlways: true }

  it('AC-5.1 (035) an unattended approval is sent with its buttons and its message ids come back; one that expires is edited', async () => {
    const t = rig()
    expect(await t.channel.sendApproval(approval)).toEqual({ chatId: 7, messageId: 90 })
    expect(t.sent).toHaveLength(1)
    expect(t.sent[0].keyboard).toBe(true)
    t.inner.onEvent({ type: 'approval.resolved', approvalId: 'a1', expired: true })
    await new Promise((resolve) => setTimeout(resolve))
    expect(t.edits).toEqual([{ chatId: 7, messageId: 90, text: `${t.sent[0].text}\n\n${translate('es', 'tg.expired')}`, keyboard: false }])
  })

  it('AC-5.4 (035) a message left by an earlier run is replaced by the fixed expired line, no keyboard', async () => {
    const t = rig()
    await t.channel.expireMessage(7, 55)
    expect(t.edits).toEqual([{ chatId: 7, messageId: 55, text: translate('es', 'tg.expired'), keyboard: false }])
  })
})

describe('who the owner is on Telegram (spec 043)', () => {
  const rig = (telegram: Partial<TelegramSettings>) => {
    const settings = { ...defaultSettings('es'), telegram: config({ chatId: 7, ownerUserId: 99, threadId: 't', ...telegram }) }
    const patches: Partial<TelegramSettings>[] = []
    const inbound: unknown[] = []
    const replies: string[] = []
    const codes = new Set(['GOOD'])
    const channel = new TelegramChannel({
      settings: () => settings,
      patch: (p: Partial<TelegramSettings>) => {
        patches.push(p)
        settings.telegram = { ...settings.telegram, ...p }
      },
      contacts: { inbound: async (space: string, m: unknown) => (inbound.push({ space, m }), 'handled' as const), redeemBind: (code: string) => codes.delete(code) }
    } as unknown as TelegramDeps)
    const inner = channel as unknown as { check(ctx: unknown): boolean; deny(ctx: unknown, c?: unknown): Promise<void>; onStart(ctx: unknown): Promise<void> }
    const ctxOf = (chatId: number, fromId: number | undefined, extra: Record<string, unknown> = {}) => ({
      chat: { id: chatId, type: 'private' },
      from: { id: fromId, username: 'felix' },
      message: { text: '/start' },
      match: '',
      reply: async (text: string) => void replies.push(text),
      ...extra
    })
    return { settings, patches, inbound, replies, inner, ctxOf }
  }

  it('AC-1.2 (043) bind stores from.id and both must match', () => {
    const t = rig({ chatId: null, ownerUserId: null })
    expect(t.inner.check(t.ctxOf(7, 99))).toBe(true)
    expect(t.patches).toEqual([{ chatId: 7, ownerUserId: 99 }])
    expect(t.inner.check(t.ctxOf(7, 99))).toBe(true)
    // chat id right, from.id wrong; and the reverse
    expect(t.inner.check(t.ctxOf(7, 100))).toBe(false)
    expect(t.inner.check(t.ctxOf(8, 99))).toBe(false)
  })

  it('AC-1.3 (043) a new holder of the username is not the owner', () => {
    const t = rig({})
    expect(t.inner.check(t.ctxOf(555, 555))).toBe(false)
    expect(t.patches).toEqual([])
  })

  it('AC-1.5 (043) from.id is filled once with an audit entry', () => {
    const t = rig({ ownerUserId: null })
    expect(t.inner.check(t.ctxOf(7, 99))).toBe(true)
    expect(t.patches).toEqual([{ ownerUserId: 99 }])
    t.inner.check(t.ctxOf(7, 99))
    expect(t.patches).toHaveLength(1)
  })

  it('AC-4.2 (043) no tg.denied to unknown private chats: nothing is sent, the message goes to the inbox', async () => {
    const t = rig({})
    for (const content of [{ text: '/start' }, { text: 'hola' }, { media: true }]) await t.inner.deny(t.ctxOf(555, 555), content)
    expect(t.replies).toEqual([])
    expect(t.inbound).toHaveLength(3)
    expect(t.inbound[0]).toMatchObject({ space: 'telegram', m: { inbound: { channel: 'telegram', chatId: 555, fromId: 555 }, text: '/start' } })
    // a group stays silent and is not handed over
    await t.inner.deny(t.ctxOf(-5, 3, { chat: { id: -5, type: 'supergroup' } }), { text: 'x' })
    expect(t.inbound).toHaveLength(3)
  })

  it('AC-1.4 (043) a desktop code re-binds and a plain /start does not', async () => {
    const t = rig({})
    await t.inner.onStart(t.ctxOf(555, 555, { match: 'BAD' }))
    await t.inner.onStart(t.ctxOf(555, 555, { match: '' }))
    expect(t.patches).toEqual([])
    expect(t.replies).toEqual([])
    await t.inner.onStart(t.ctxOf(555, 556, { match: 'GOOD' }))
    expect(t.patches).toEqual([{ chatId: 555, ownerUserId: 556 }])
    expect(t.replies).toHaveLength(1)
    // spent
    await t.inner.onStart(t.ctxOf(600, 601, { match: 'GOOD' }))
    expect(t.patches).toHaveLength(1)
  })
})

describe('contact requests on Telegram (spec 043 part B)', () => {
  function requestRig(userId: number | undefined) {
    const answered: [string, string][] = []
    const sent: { chatId: number; text: string; data: string[] }[] = []
    const settings = { ...defaultSettings('en'), telegram: config({ chatId: 7, ownerUserId: 99, threadId: 't' }) }
    const channel = new TelegramChannel({ settings: () => settings, patch: () => {}, answerRequest: async (id: string, answer: string) => (answered.push([id, answer]), true) } as unknown as TelegramDeps)
    const inner = channel as unknown as { bot: unknown; onCallback(ctx: unknown): Promise<void> }
    inner.bot = { api: { sendMessage: async (chatId: number, text: string, extra?: { reply_markup?: { inline_keyboard: { callback_data: string }[][] } }) => (sent.push({ chatId, text, data: (extra?.reply_markup?.inline_keyboard ?? []).flat().map((b) => b.callback_data) }), { message_id: 1 }) } }
    const press = (data: string, chatId = 7) => inner.onCallback({ callbackQuery: { data }, chat: { id: chatId, type: 'private' }, from: { id: userId, username: 'felix' }, answerCallbackQuery: async () => {}, reply: async () => {}, message: undefined })
    return { channel, answered, sent, press }
  }

  it('AC-3.9 (043) the request goes to the bound chat with Allow and Refuse buttons', async () => {
    const r = requestRig(99)
    await r.channel.notifyRequest('r1', 'Ana asks: the price list')
    expect(r.sent[0]).toMatchObject({ chatId: 7, data: ['cr:r1:allow', 'cr:r1:refuse'] })
  })

  it('AC-5.9 (043) the push shows the summary but no conversation line is written from it', async () => {
    const lines: string[] = []
    const settings = { ...defaultSettings('en'), telegram: config({ chatId: 7, ownerUserId: 99, threadId: 't' }) }
    const channel = new TelegramChannel({ settings: () => settings, patch: () => {}, conversation: () => (lines.push('thread'), { id: 't' }) } as unknown as TelegramDeps)
    const sent: string[] = []
    ;(channel as unknown as { bot: unknown }).bot = { api: { sendMessage: async (_c: number, text: string) => (sent.push(text), { message_id: 1 }) } }
    await channel.notifyRequest('r1', 'Ana asks: wants the price list')
    expect(sent[0]).toContain('wants the price list')
    expect(lines).toEqual([])
  })

  it('AC-3.9 (043) request buttons from an unbound chat or the wrong from.id are ignored, the owner is obeyed', async () => {
    const wrongUser = requestRig(1234)
    await wrongUser.press('cr:r1:allow')
    expect(wrongUser.answered).toEqual([])
    const wrongChat = requestRig(99)
    await wrongChat.press('cr:r1:allow', 555)
    expect(wrongChat.answered).toEqual([])
    const owner = requestRig(99)
    await owner.press('cr:r1:refuse')
    expect(owner.answered).toEqual([['r1', 'refuse']])
  })
})
