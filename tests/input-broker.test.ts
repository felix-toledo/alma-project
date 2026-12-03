import { describe, expect, it } from 'vitest'
import { InputBroker, type MessageRef, type TelegramPromptPort } from '../src/coordinator/input/broker'
import type { AuditEvent } from '../src/shared/audit'
import { INPUT_LIMITS, type InputRequestSpec } from '../src/shared/input/request'
import type { CoordinatorToParent } from '../src/shared/types'

const SENTINEL = 'S3NT1N3L-pass'

const spec = (over: Partial<InputRequestSpec> = {}): InputRequestSpec => ({
  kind: 'secret',
  requestId: 'r1',
  label: { key: 'input.tg.purpose', params: { purpose: 'x' } },
  destination: { host: 'example.com', slot: 'login' },
  ...over
})

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

/** A broker with a manual clock and timers, a recording emitter, a fake Telegram port and a spy sink. */
function rig(opts: { telegram?: boolean; hostSupply?: 'ok' | 'rejected' | 'throw'; deleteOk?: boolean; keep?: 'keep' | 'cancel' | 'none' | 'pending' } = {}) {
  let clock = 0
  const timers: { at: number; fn: () => void; live: boolean }[] = []
  const emitted: CoordinatorToParent[] = []
  const audits: AuditEvent[] = []
  const supplied: { requestId: string; value: string }[] = []
  const calls: string[] = []
  const edits: { ref: MessageRef; status: string }[] = []
  let releaseKeep: (answer: 'keep' | 'cancel' | 'none') => void = () => {}
  const telegram: TelegramPromptPort = {
    send: async () => {
      calls.push('send')
      return { chatId: 7, messageId: 100 }
    },
    edit: async (ref, status) => void edits.push({ ref, status }),
    deleteReply: async () => {
      calls.push('delete')
      return opts.deleteOk ?? true
    },
    askKeep: () => {
      calls.push('askKeep')
      if (opts.keep === 'pending') return new Promise((resolve) => (releaseKeep = resolve))
      return Promise.resolve(opts.keep ?? 'keep')
    }
  }
  const broker = new InputBroker({
    now: () => clock,
    after: (ms, fn) => {
      const timer = { at: clock + ms, fn, live: true }
      timers.push(timer)
      return () => void (timer.live = false)
    },
    emit: (message) => void emitted.push(message),
    hostSupply: async (requestId, value) => {
      calls.push('supply')
      supplied.push({ requestId, value })
      if (opts.hostSupply === 'throw') throw new Error(`sink exploded with ${value}`)
      return opts.hostSupply === 'rejected' ? 'rejected' : 'ok'
    },
    audit: (entry) => void audits.push(entry),
    telegram: opts.telegram === false ? null : telegram
  })
  const advance = (ms: number): void => {
    clock += ms
    for (const timer of timers.filter((t) => t.live && t.at <= clock)) {
      timer.live = false
      timer.fn()
    }
  }
  return { broker, emitted, audits, supplied, calls, edits, advance, releaseKeep: (a: 'keep' | 'cancel' | 'none') => releaseKeep(a) }
}

const signalOf = () => new AbortController()
const REF: MessageRef = { chatId: 7, messageId: 5 }

describe('raise', () => {
  it('AC-1.4 raise takes no value and resolves given, cancelled or expired', async () => {
    const r = rig()
    // a spec with a stray value property is rejected by the runtime schema
    await expect(r.broker.raise({ ...spec(), value: SENTINEL } as unknown as InputRequestSpec, 'desktop', signalOf().signal)).rejects.toThrow()
    expect(r.emitted).toEqual([])
    const asked = r.broker.raise(spec(), 'desktop', signalOf().signal)
    r.broker.answerFromDesktop('r1', 'given')
    await expect(asked).resolves.toBe('given')
    const second = r.broker.raise(spec({ requestId: 'r2' }), 'desktop', signalOf().signal)
    r.broker.answerFromDesktop('r2', 'cancelled')
    await expect(second).resolves.toBe('cancelled')
  })

  it('AC-1.5 a desktop run shows the desktop card only; a Telegram run shows both and the first answer closes the other', async () => {
    const desktop = rig()
    const a = desktop.broker.raise(spec(), 'desktop', signalOf().signal)
    await flush()
    expect(desktop.calls).toEqual([])
    expect(desktop.emitted[0]).toMatchObject({ type: 'input.request', request: { requestId: 'r1', telegramToo: false } })
    desktop.broker.answerFromDesktop('r1', 'given')
    await a

    // desktop answers first: the Telegram message says it was answered elsewhere
    const one = rig()
    const b = one.broker.raise(spec(), 'telegram', signalOf().signal)
    await flush()
    expect(one.emitted[0]).toMatchObject({ type: 'input.request', request: { telegramToo: true } })
    expect(one.calls).toEqual(['send'])
    one.broker.answerFromDesktop('r1', 'given')
    await expect(b).resolves.toBe('given')
    await flush()
    expect(one.emitted.at(-1)).toEqual({ type: 'input.closed', requestId: 'r1', why: 'given' })
    expect(one.edits).toEqual([{ ref: { chatId: 7, messageId: 100 }, status: 'answeredElsewhere' }])

    // Telegram answers first: the desktop card is removed
    const two = rig()
    const c = two.broker.raise(spec(), 'telegram', signalOf().signal)
    await flush()
    await expect(two.broker.offerTelegramText(7, REF, SENTINEL)).resolves.toBe('consumed')
    await expect(c).resolves.toBe('given')
    expect(two.emitted.at(-1)).toEqual({ type: 'input.closed', requestId: 'r1', why: 'answeredElsewhere' })
    // a desktop answer after that is too late
    two.broker.answerFromDesktop('r1', 'cancelled')
    expect(two.supplied).toEqual([{ requestId: 'r1', value: SENTINEL }])
  })

  it('AC-3.1 a request expires after 10 minutes', async () => {
    const r = rig()
    const asked = r.broker.raise(spec(), 'telegram', signalOf().signal)
    await flush()
    let outcome: string | undefined
    void asked.then((o) => (outcome = o))
    r.advance(INPUT_LIMITS.waitMs - 1)
    await flush()
    expect(outcome).toBeUndefined()
    r.advance(1)
    await flush()
    expect(outcome).toBe('expired')
    expect(r.edits).toEqual([{ ref: { chatId: 7, messageId: 100 }, status: 'expired' }])
    // the next text is ordinary
    await expect(r.broker.offerTelegramText(7, REF, SENTINEL)).resolves.toBe('ordinary')
    expect(r.supplied).toEqual([])
  })

  it('AC-3.3 Stop closes the request, discards the staged value and edits the message', async () => {
    const before = rig()
    const stop = signalOf()
    const asked = before.broker.raise(spec(), 'telegram', stop.signal)
    await flush()
    stop.abort()
    await expect(asked).resolves.toBe('cancelled')
    await flush()
    expect(before.edits).toEqual([{ ref: { chatId: 7, messageId: 100 }, status: 'cancelled' }])

    // abort after the intercept, while the keep question is open: nothing is handed over
    const after = rig({ deleteOk: false, keep: 'pending' })
    const stop2 = signalOf()
    const asked2 = after.broker.raise(spec(), 'telegram', stop2.signal)
    await flush()
    const offered = after.broker.offerTelegramText(7, REF, SENTINEL)
    await flush()
    stop2.abort()
    await expect(asked2).resolves.toBe('cancelled')
    await expect(offered).resolves.toBe('consumed')
    after.releaseKeep('keep')
    await flush()
    expect(after.supplied).toEqual([])
  })
})

describe('limits, kinds and origins', () => {
  const refusal = async (promise: Promise<unknown>): Promise<string> => {
    try {
      await promise
    } catch (error) {
      return (error as { reason?: string }).reason ?? 'other'
    }
    return 'none'
  }

  it('AC-2.2 the second raise rejects with busy', async () => {
    const r = rig()
    void r.broker.raise(spec(), 'telegram', signalOf().signal)
    expect(await refusal(r.broker.raise(spec({ requestId: 'r2' }), 'telegram', signalOf().signal))).toBe('busy')
  })

  it('AC-3.2 nothing is retried silently; the fourth for a destination rejects with the limit', async () => {
    const r = rig()
    const run = signalOf()
    for (const id of ['a', 'b', 'c']) {
      const asked = r.broker.raise(spec({ requestId: id }), 'desktop', run.signal)
      r.broker.answerFromDesktop(id, 'cancelled')
      await asked
    }
    expect(await refusal(r.broker.raise(spec({ requestId: 'd' }), 'desktop', run.signal))).toBe('limit')
    // another destination and another run do not share the counter
    const other = r.broker.raise(spec({ requestId: 'e', destination: { host: 'other.com' } }), 'desktop', run.signal)
    r.broker.answerFromDesktop('e', 'cancelled')
    await other
    const fresh = r.broker.raise(spec({ requestId: 'f' }), 'desktop', signalOf().signal)
    r.broker.answerFromDesktop('f', 'cancelled')
    await expect(fresh).resolves.toBe('cancelled')
  })

  it('AC-5.3 a value request is answered by an ordinary turn', async () => {
    const r = rig()
    const asked = r.broker.raise(spec({ kind: 'value' }), 'telegram', signalOf().signal)
    await flush()
    await expect(r.broker.offerTelegramText(7, REF, 'tomorrow')).resolves.toBe('ordinary')
    expect(r.calls).toEqual(['send'])
    r.broker.answerFromDesktop('r1', 'given')
    await expect(asked).resolves.toBe('given')
  })

  it('AC-6.1 a refused origin shows nothing and says the person is needed at the desktop', async () => {
    for (const origin of ['whatsapp', 'voice', 'remote', 'unattended', 'company', 'subagent'] as const) {
      const r = rig()
      const error = await r.broker.raise(spec(), origin, signalOf().signal).catch((e: { reason?: string; text?: { key: string } }) => e)
      expect(error).toMatchObject({ reason: 'needDesktop', text: { key: 'input.needDesktop' } })
      expect(r.emitted).toEqual([])
      expect(r.calls).toEqual([])
    }
  })

  it('AC-3.4 closeAll(cancelled) closes every open request and discards what is staged', async () => {
    const r = rig({ deleteOk: false, keep: 'pending' })
    const asked = r.broker.raise(spec(), 'telegram', signalOf().signal)
    await flush()
    const offered = r.broker.offerTelegramText(7, REF, SENTINEL)
    await flush()
    r.broker.closeAll('cancelled')
    await expect(asked).resolves.toBe('cancelled')
    await expect(offered).resolves.toBe('consumed')
    r.releaseKeep('keep')
    await flush()
    expect(r.supplied).toEqual([])
    expect(r.emitted.at(-1)).toEqual({ type: 'input.closed', requestId: 'r1', why: 'cancelled' })
  })
})

describe('audit', () => {
  it('AC-4.1 one input.secret line per outcome', async () => {
    const run = async (how: (r: ReturnType<typeof rig>) => Promise<void>, opts: Parameters<typeof rig>[0] = {}) => {
      const r = rig(opts)
      const asked = r.broker.raise(spec(), 'telegram', signalOf().signal).catch(() => undefined)
      await flush()
      await how(r)
      await asked
      await flush()
      return r
    }
    const given = await run((r) => r.broker.offerTelegramText(7, REF, SENTINEL).then(() => undefined))
    const cancelled = await run(async (r) => r.broker.answerFromDesktop('r1', 'cancelled'))
    const expired = await run(async (r) => r.advance(INPUT_LIMITS.waitMs))
    const rejected = await run((r) => r.broker.offerTelegramText(7, REF, SENTINEL).then(() => undefined), { hostSupply: 'rejected' })
    const refused = rig()
    await refused.broker.raise(spec(), 'voice', signalOf().signal).catch(() => undefined)
    const outcomeOf = (r: ReturnType<typeof rig>) => r.audits.map((a) => a.detail?.outcome)
    expect(outcomeOf(given)).toEqual(['given'])
    expect(outcomeOf(cancelled)).toEqual(['cancelled'])
    expect(outcomeOf(expired)).toEqual(['expired'])
    expect(outcomeOf(rejected)).toEqual(['cancelled'])
    expect(outcomeOf(refused)).toEqual(['refused'])
    for (const r of [given, cancelled, expired, rejected, refused]) {
      expect(r.audits).toHaveLength(1)
      expect(r.audits[0]).toMatchObject({ action: 'input.secret', detail: { host: 'example.com', slot: 'login' } })
      const line = JSON.stringify(r.audits)
      expect(line).not.toContain(SENTINEL)
      expect(line).not.toContain(String(SENTINEL.length))
    }
    expect(given.audits[0].detail?.channel).toBe('telegram')
  })
})

describe('staged reply and Telegram stop', () => {
  it('AC-2.7 while a reply is staged, further texts are consumed and dropped, never ordinary', async () => {
    const r = rig({ deleteOk: false, keep: 'pending' })
    const asked = r.broker.raise(spec(), 'telegram', signalOf().signal)
    await flush()
    const first = r.broker.offerTelegramText(7, REF, SENTINEL)
    await flush()
    await expect(r.broker.offerTelegramText(7, { chatId: 7, messageId: 6 }, SENTINEL)).resolves.toBe('consumed')
    expect(r.supplied).toEqual([])
    r.releaseKeep('keep')
    await first
    await expect(asked).resolves.toBe('given')
    expect(r.supplied).toEqual([{ requestId: 'r1', value: SENTINEL }])
  })

  it('AC-3.4 closeTelegram cancels only requests with a Telegram surface', async () => {
    const r = rig()
    const desk = r.broker.raise(spec({ requestId: 'd' }), 'desktop', signalOf().signal)
    r.broker.closeTelegram('cancelled')
    r.broker.answerFromDesktop('d', 'given')
    await expect(desk).resolves.toBe('given')
    const tg = r.broker.raise(spec({ requestId: 't', destination: { host: 'x.com' } }), 'telegram', signalOf().signal)
    await flush()
    r.broker.closeTelegram('cancelled')
    await expect(tg).resolves.toBe('cancelled')
  })
})
