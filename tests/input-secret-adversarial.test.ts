import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TelegramChannel, type TelegramDeps } from '../src/coordinator/channels/telegram'
import { InputBroker } from '../src/coordinator/input/broker'
import type { AuditEvent } from '../src/shared/audit'
import { defaultSettings } from '../src/shared/defaults'
import { INPUT_LIMITS, type InputOrigin, type InputRequestSpec, inputOutcomeText } from '../src/shared/input/request'
import type { Block, CoordinatorToParent, TelegramSettings } from '../src/shared/types'

// A secret whose length (47) is as telling as its text: neither may show up anywhere a model, a person or a file can see.
const SENTINEL = 'S3NT1N3L-hunter2-ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ'
const LENGTH = /\b47\b/

const telegramSettings: TelegramSettings = { enabled: true, allowedUsers: ['@Felix'], agentId: 'general', chatId: 7, ownerUserId: null, threadId: 'tg-thread' }

const spec: InputRequestSpec = {
  kind: 'secret',
  requestId: 'r1',
  label: { key: 'input.outcome.given' },
  destination: { host: 'example.com', slot: 'login' }
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
}

type Scenario = 'given' | 'cancelled' | 'expired' | 'refused' | 'deletion-failed-keep' | 'deletion-failed-cancel' | 'sink-rejected' | 'sink-throws' | 'stop' | 'delete-throws-sentinel'

/** One request run to the end, with everything a model, the window, a person, the audit trail or a log could see recorded. */
async function run(scenario: Scenario) {
  const visible: unknown[] = []
  const logs: unknown[] = []
  const thread: Block[] = []
  const audits: AuditEvent[] = []
  const supplied: string[] = []
  const settings = { ...defaultSettings('es'), telegram: telegramSettings }
  let timer: (() => void) | undefined
  const deps = { settings: () => settings, token: () => '', patch: () => {}, onEvent: () => () => {}, ask: async (_t: string, text: string) => void visible.push({ modelCall: text }) } as unknown as TelegramDeps
  const channel = new TelegramChannel(deps)
  const emitted: CoordinatorToParent[] = []
  const broker = new InputBroker({
    now: () => 0,
    after: (_ms, fn) => {
      timer = fn
      return () => {}
    },
    emit: (message) => void emitted.push(message),
    hostSupply: async (_id, value) => {
      supplied.push(value)
      if (scenario === 'sink-throws') throw new Error(`the sink failed on ${value}`)
      return scenario === 'sink-rejected' ? 'rejected' : 'ok'
    },
    audit: (entry) => void audits.push(entry),
    telegram: channel.prompts
  })
  ;(deps as { inputs: unknown }).inputs = broker
  const sent: unknown[] = []
  const inner = channel as unknown as { bot: unknown; onTextMessage(ctx: unknown): Promise<void>; onCallback(ctx: unknown): Promise<void> }
  inner.bot = {
    api: {
      sendMessage: async (chatId: number, text: string, extra?: unknown) => (sent.push({ chatId, text, extra }), { message_id: 100 + sent.length }),
      editMessageText: async (...args: unknown[]) => void sent.push(args),
      deleteMessage: async () => {
        if (scenario.startsWith('deletion-failed')) throw new Error('Bad Request: message can not be deleted')
        if (scenario === 'delete-throws-sentinel') throw new Error(`cannot delete ${SENTINEL}`)
        return true
      }
    }
  }
  vi.spyOn(console, 'error').mockImplementation((...args) => void logs.push(args))
  vi.spyOn(console, 'log').mockImplementation((...args) => void logs.push(args))
  vi.spyOn(console, 'warn').mockImplementation((...args) => void logs.push(args))

  const control = new AbortController()
  const origin: InputOrigin = scenario === 'refused' ? 'voice' : 'telegram'
  // What a consumer's tool does: ask, then write one line from the dictionary into the thread.
  const consumer = broker
    .raise(spec, origin, control.signal)
    .then((outcome) => inputOutcomeText(outcome))
    .catch((error: { text?: unknown; message: string }) => ({ key: 'input.needDesktop' as const, error: error.message }))
  await flush()
  const chat = { id: 7, type: 'private' }
  const text = (message: string) => inner.onTextMessage({ chat, from: { username: 'felix' }, message: { message_id: 42, text: message }, reply: async () => undefined })
  const press = (data: string) => inner.onCallback({ callbackQuery: { data }, chat, from: { username: 'felix' }, answerCallbackQuery: async () => undefined })
  switch (scenario) {
    case 'cancelled':
      await press('ip:r1:cancel')
      break
    case 'expired':
      timer?.()
      break
    case 'stop':
      control.abort()
      break
    case 'deletion-failed-keep':
    case 'deletion-failed-cancel':
    case 'delete-throws-sentinel': {
      const staged = text(SENTINEL)
      await flush()
      await press(scenario === 'deletion-failed-keep' ? 'ip:r1:keep' : 'ip:r1:drop')
      await staged
      break
    }
    case 'refused':
      break
    default:
      await text(SENTINEL)
  }
  const line = await consumer
  await flush()
  thread.push({ type: 'tool_result', tool_use_id: 't1', content: JSON.stringify(line) })
  // The next model call carries the thread; the window gets what the broker emits; a person reads what Telegram shows.
  visible.push({ modelCall: thread, window: emitted, chat: sent, audit: audits, logs, line })
  vi.restoreAllMocks()
  return { visible: JSON.stringify(visible), supplied, line }
}

describe('a sentinel secret in every outcome (spec 054)', () => {
  beforeEach(() => void vi.useRealTimers())
  afterEach(() => void vi.restoreAllMocks())

  const scenarios: Scenario[] = ['given', 'cancelled', 'expired', 'refused', 'deletion-failed-keep', 'deletion-failed-cancel', 'sink-rejected', 'sink-throws', 'stop', 'delete-throws-sentinel']
  for (const scenario of scenarios) {
    it(`AC-1.2 a sentinel secret appears in no model call, thread, tool input or result, approval record, audit line, log or error (${scenario})`, async () => {
      const { visible, line } = await run(scenario)
      expect(visible).not.toContain(SENTINEL)
      expect(visible).not.toMatch(LENGTH)
      expect(visible).not.toContain('hunter2')
      expect(line).toBeDefined()
    })
  }

  it('AC-4.2 the thread keeps one dictionary line per outcome', async () => {
    const { line } = await run('given')
    expect(line).toEqual({ key: 'input.outcome.given' })
    expect((await run('expired')).line).toEqual({ key: 'input.outcome.expired' })
    expect((await run('cancelled')).line).toEqual({ key: 'input.outcome.cancelled' })
  })

  it('AC-1.2 only the consumer sink ever holds the value', async () => {
    const { supplied } = await run('given')
    expect(supplied).toEqual([SENTINEL])
    for (const scenario of ['cancelled', 'expired', 'refused', 'stop', 'deletion-failed-cancel'] as const) expect((await run(scenario)).supplied).toEqual([])
    expect(INPUT_LIMITS.waitMs).toBe(600_000)
  })
})
