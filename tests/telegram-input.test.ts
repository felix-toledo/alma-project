import { describe, expect, it } from 'vitest'
import { TelegramChannel, type TelegramDeps } from '../src/coordinator/channels/telegram'
import { InputBroker } from '../src/coordinator/input/broker'
import { defaultSettings } from '../src/shared/defaults'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'
import type { Language } from '../src/shared/i18n/language'
import { INPUT_LIMITS, type InputRequestSpec } from '../src/shared/input/request'
import type { CoordinatorToParent, TelegramSettings } from '../src/shared/types'

const SENTINEL = 'S3NT1N3L-pass'

const config = (over: Partial<TelegramSettings> = {}): TelegramSettings => ({
  enabled: true,
  allowedUsers: ['@Felix'],
  agentId: 'general',
  chatId: 7,
  ownerUserId: null,
  threadId: 'tg-thread',
  ...over
})

const spec = (over: Partial<InputRequestSpec> = {}): InputRequestSpec => ({
  kind: 'secret',
  requestId: 'r1',
  label: { key: 'input.outcome.given' },
  destination: { host: 'example.com', slot: 'login' },
  ...over
})

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}

interface Sent {
  chatId: number
  text: string
  buttons: { text: string; data: string }[]
}

function rig(opts: { language?: Language; deleteOk?: boolean; hostSupply?: 'ok' | 'rejected'; chat?: Partial<TelegramSettings> } = {}) {
  const language = opts.language ?? 'es'
  const settings = { ...defaultSettings(language), telegram: config(opts.chat) }
  const sent: Sent[] = []
  const edits: { messageId: number; text: string }[] = []
  const deleted: number[] = []
  const order: string[] = []
  const asked: string[] = []
  const supplied: { requestId: string; value: string }[] = []
  const emitted: CoordinatorToParent[] = []
  const logs: unknown[][] = []
  const deps = {
    settings: () => settings,
    ask: async (_thread: string, text: string) => void asked.push(text),
    patch: () => {},
    token: () => '',
    onEvent: () => () => {},
    inputs: undefined as unknown
  } as unknown as TelegramDeps
  const channel = new TelegramChannel(deps)
  const broker = new InputBroker({
    now: () => Date.now(),
    after: (ms, fn) => {
      const timer = setTimeout(fn, ms)
      return () => clearTimeout(timer)
    },
    emit: (message) => void emitted.push(message),
    hostSupply: async (requestId, value) => {
      order.push('supply')
      supplied.push({ requestId, value })
      return opts.hostSupply ?? 'ok'
    },
    audit: () => {},
    telegram: channel.prompts
  })
  ;(deps as { inputs: unknown }).inputs = broker
  const bot = {
    isRunning: () => false,
    api: {
      sendMessage: async (chatId: number, text: string, extra?: { reply_markup?: { inline_keyboard: { text: string; callback_data: string }[][] } }) => {
        const rows = extra?.reply_markup?.inline_keyboard ?? []
        sent.push({ chatId, text, buttons: rows.flat().map((b) => ({ text: b.text, data: b.callback_data })) })
        return { message_id: 100 + sent.length }
      },
      editMessageText: async (_chat: number, messageId: number, text: string) => void edits.push({ messageId, text }),
      deleteMessage: async (_chat: number, messageId: number) => {
        order.push('delete')
        if (opts.deleteOk === false) throw new Error('cannot delete')
        deleted.push(messageId)
        return true
      }
    }
  }
  const inner = channel as unknown as {
    bot: unknown
    onTextMessage(ctx: unknown): Promise<void>
    onText(ctx: unknown, text: string): Promise<void>
    onVoice(ctx: unknown): Promise<void>
    onCallback(ctx: unknown): Promise<void>
    stop(): Promise<void>
  }
  inner.bot = bot
  inner.onText = async (_ctx, text) => void asked.push(text)
  const text = (message: string, over: { chat?: { id: number; type: string }; from?: { username?: string } } = {}) =>
    inner.onTextMessage({
      chat: over.chat ?? { id: 7, type: 'private' },
      from: over.from ?? { username: 'felix' },
      message: { message_id: 42, text: message },
      reply: async () => undefined
    })
  const press = async (data: string, chat = { id: 7, type: 'private' }) => {
    const toasts: unknown[] = []
    await inner.onCallback({ callbackQuery: { data }, chat, from: { username: 'felix' }, answerCallbackQuery: async (arg: unknown) => void toasts.push(arg) })
    return toasts
  }
  const originalError = console.error
  const spy = (...args: unknown[]) => void logs.push(args)
  return { channel, inner, broker, sent, edits, deleted, order, asked, supplied, emitted, text, press, logs, spy, originalError, language, settings }
}

const raise = (r: ReturnType<typeof rig>, over: Partial<InputRequestSpec> = {}) => {
  const controller = new AbortController()
  const outcome = r.broker.raise(spec(over), 'telegram', controller.signal)
  return { outcome, controller }
}

describe('a secret reply on Telegram (spec 054)', () => {
  it('AC-2.1 the next text from the owner is consumed', async () => {
    const r = rig()
    const { outcome } = raise(r)
    await flush()
    await r.text(SENTINEL)
    await expect(outcome).resolves.toBe('given')
    expect(r.asked).toEqual([])
    expect(r.supplied).toEqual([{ requestId: 'r1', value: SENTINEL }])
    expect(JSON.stringify([r.sent, r.edits])).not.toContain(SENTINEL)
    // a command word is the reply too; after it, the next text is ordinary
    const second = raise(r, { requestId: 'r2', destination: { host: 'other.com' } })
    await flush()
    await r.text('/start')
    await expect(second.outcome).resolves.toBe('given')
    await r.text('hola')
    expect(r.asked).toEqual(['hola'])
  })

  it('AC-1.1 a message from another chat never answers', async () => {
    const r = rig()
    const { outcome, controller } = raise(r)
    await flush()
    await r.text(SENTINEL, { chat: { id: -100, type: 'group' } })
    await r.text(SENTINEL, { chat: { id: 8, type: 'private' } })
    // a user who now holds an allowed username, in a chat that is not the bound one
    await r.text(SENTINEL, { chat: { id: 9, type: 'private' }, from: { username: 'Felix' } })
    expect(r.supplied).toEqual([])
    expect(r.order).toEqual([])
    controller.abort()
    await expect(outcome).resolves.toBe('cancelled')
  })

  it('AC-2.4 a photo, a voice note (also after transcription), a file and a sticker are not replies and the request stays', async () => {
    const r = rig()
    const told: string[] = []
    const { outcome, controller } = raise(r)
    await flush()
    // a voice note that transcribes to a password reaches onText as today and is NOT consumed
    const voiceChannel = r.inner as unknown as { deps: TelegramDeps; bot: unknown }
    voiceChannel.deps.transcribe = async () => SENTINEL
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(new Uint8Array([1]))) as typeof fetch
    try {
      await r.inner.onVoice({
        chat: { id: 7, type: 'private' },
        from: { username: 'felix' },
        message: { voice: { mime_type: 'audio/ogg' } },
        getFile: async () => ({ file_path: 'v.ogg' }),
        reply: async (text: string) => void told.push(text)
      })
    } finally {
      globalThis.fetch = realFetch
    }
    expect(r.asked).toEqual([SENTINEL])
    // a message with no text (sticker, file) is ordinary
    await r.inner.onTextMessage({ chat: { id: 7, type: 'private' }, from: { username: 'felix' }, message: { message_id: 9 }, reply: async () => undefined })
    expect(r.supplied).toEqual([])
    controller.abort()
    await expect(outcome).resolves.toBe('cancelled')
  })

  for (const language of ['es', 'en'] as const) {
    const dictionary = language === 'es' ? es : en
    it(`AC-2.5 the request message names the destination and purpose and offers the desktop (${language})`, async () => {
      const r = rig({ language })
      const { controller } = raise(r)
      await flush()
      const message = r.sent[0]
      expect(message.text).toContain('example.com')
      expect(message.text).toContain('login')
      expect(message.text).toContain(dictionary['input.outcome.given'])
      expect(message.text).toContain(dictionary['input.tg.orDesktop'])
      expect(message.buttons).toEqual([{ text: dictionary['input.tg.cancel'], data: 'ip:r1:cancel' }])
      controller.abort()
    })

    it(`AC-2.6 every secret request carries the not-encrypted and deletion lines (${language})`, async () => {
      const r = rig({ language })
      const { controller } = raise(r)
      await flush()
      expect(r.sent[0].text).toContain(dictionary['input.tg.notEncrypted'])
      expect(r.sent[0].text).toContain(dictionary['input.tg.willDelete'])
      controller.abort()
    })
  }

  it('AC-2.3 Cancel closes the request and the next text is ordinary', async () => {
    const r = rig()
    const { outcome } = raise(r)
    await flush()
    // a press from another chat does nothing
    await r.press('ip:r1:cancel', { id: 8, type: 'private' })
    await r.press('ip:r1:cancel')
    await expect(outcome).resolves.toBe('cancelled')
    await r.text('hola')
    expect(r.asked).toEqual(['hola'])
    expect(r.supplied).toEqual([])
    // a late Cancel after an answer does nothing
    const late = await r.press('ip:r1:cancel')
    expect(late).toHaveLength(1)
  })

  it('AC-2.7 the reply is deleted before the value is handed over', async () => {
    const r = rig()
    const { outcome } = raise(r)
    await flush()
    await r.text(SENTINEL)
    await outcome
    expect(r.order).toEqual(['delete', 'supply'])
    expect(r.deleted).toEqual([42])
  })

  it('AC-2.7 a failed deletion asks Keep or Cancel and hands over only on Keep', async () => {
    const kept = rig({ deleteOk: false })
    const a = raise(kept)
    await flush()
    const consumed = kept.text(SENTINEL)
    await flush()
    const question = kept.sent.at(-1)!
    expect(question.text).toContain(es['input.tg.deleteFailed'])
    expect(question.text).not.toContain(SENTINEL)
    expect(question.buttons.map((b) => b.data)).toEqual(['ip:r1:keep', 'ip:r1:drop'])
    expect(kept.supplied).toEqual([])
    await kept.press('ip:r1:keep')
    await consumed
    await expect(a.outcome).resolves.toBe('given')
    expect(kept.supplied).toEqual([{ requestId: 'r1', value: SENTINEL }])

    const dropped = rig({ deleteOk: false })
    const b = raise(dropped)
    await flush()
    const consumed2 = dropped.text(SENTINEL)
    await flush()
    await dropped.press('ip:r1:drop')
    await consumed2
    await expect(b.outcome).resolves.toBe('cancelled')
    expect(dropped.supplied).toEqual([])
  })

  it('AC-2.7 no answer within 10 minutes discards the staged value', async () => {
    const r = rig({ deleteOk: false })
    const { outcome } = raise(r)
    await flush()
    const consumed = r.text(SENTINEL)
    await flush()
    // the request's own clock runs out while the question is open
    r.broker.closeAll('cancelled')
    await consumed
    await expect(outcome).resolves.toBe('cancelled')
    // Keep after the request is gone does nothing
    await r.press('ip:r1:keep')
    expect(r.supplied).toEqual([])
    expect(INPUT_LIMITS.waitMs).toBe(600_000)
  })

  it('AC-5.1 a choice is inline buttons and only the bound chat answers', async () => {
    const r = rig()
    const { outcome } = raise(r, { kind: 'choice', options: ['red', 'blue'] })
    await flush()
    expect(r.sent[0].buttons.map((b) => b.data)).toEqual(['ip:r1:c0', 'ip:r1:c1', 'ip:r1:cancel'])
    expect(r.sent[0].buttons.slice(0, 2).map((b) => b.text)).toEqual(['red', 'blue'])
    await r.press('ip:r1:c1', { id: 8, type: 'private' })
    expect(r.supplied).toEqual([])
    await r.press('ip:r1:c1')
    await expect(outcome).resolves.toBe('given')
    expect(r.supplied).toEqual([{ requestId: 'r1', value: 'blue' }])
    // a stale button does nothing
    await r.press('ip:r1:c0')
    expect(r.supplied).toHaveLength(1)
  })

  it('AC-3.4 a token change, unbinding or stopping Telegram closes open requests', async () => {
    const r = rig()
    const { outcome } = raise(r)
    await flush()
    await r.inner.stop()
    await expect(outcome).resolves.toBe('cancelled')

    const unbound = rig()
    await unbound.channel.sync()
    const second = raise(unbound)
    await flush()
    unbound.settings.telegram = config({ chatId: null })
    await unbound.channel.sync()
    await expect(second.outcome).resolves.toBe('cancelled')
  })
})
