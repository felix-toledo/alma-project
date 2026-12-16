import { describe, expect, it } from 'vitest'
import { WhatsAppChannel, type WhatsAppDeps } from '../src/coordinator/channels/whatsapp'
import { InputBroker } from '../src/coordinator/input/broker'
import { defaultSettings } from '../src/shared/defaults'
import type { InputRequestSpec } from '../src/shared/input/request'

const OWN = '5491100000000@s.whatsapp.net'
const OTHER = '5491122223333@s.whatsapp.net'

function rig() {
  const sent: string[] = []
  const supplied: string[] = []
  const asked: string[] = []
  const emitted: unknown[] = []
  let channel: WhatsAppChannel
  const broker = new InputBroker({
    now: Date.now,
    after: () => () => {},
    emit: (m) => void emitted.push(m),
    hostSupply: async (_id, value) => (supplied.push(value), 'ok'),
    audit: () => {},
    telegram: null,
    whatsapp: { send: (spec) => channel.sendInputPrompt(spec) }
  })
  channel = new WhatsAppChannel({
    settings: () => defaultSettings('en'),
    dataDir: '.',
    patch: () => {},
    conversation: () => ({ id: 't1' }) as never,
    ask: async (_id: string, text: string) => void asked.push(text),
    lastAnswer: () => 'done',
    onEvent: () => () => {},
    respondApproval: () => {},
    onStatus: () => {},
    inputs: broker
  } as unknown as WhatsAppDeps)
  const inner = channel as unknown as { onMessage(socket: unknown, message: unknown): Promise<void>; socket: unknown }
  const socket = {
    user: { id: '5491100000000:12@s.whatsapp.net' },
    sendMessage: async (_jid: string, content: { text: string }) => (sent.push(content.text), { key: { id: `out${sent.length}` } })
  }
  inner.socket = socket
  const say = (text: string, jid = OWN, fromMe = true) => inner.onMessage(socket, { key: { id: `k${Math.random()}`, remoteJid: jid, fromMe }, message: { conversation: text }, messageTimestamp: Math.floor(Date.now() / 1000) })
  const spec = (kind: InputRequestSpec['kind'] = 'choice'): InputRequestSpec => ({ kind, requestId: 'r1', label: { key: 'input.tg.choiceHow' }, destination: { host: 'home' }, options: ['red', 'blue'] })
  return { broker, say, sent, supplied, asked, spec }
}

describe('numbered choices in the WhatsApp self chat (054)', () => {
  it('AC-5.2 numbers in the self chat answer a choice, other text is ordinary', async () => {
    const t = rig()
    const outcome = t.broker.raise(t.spec(), 'whatsapp', new AbortController().signal)
    await new Promise((r) => setTimeout(r, 0))
    expect(t.sent[0]).toContain('1. red')
    expect(t.sent[0]).toContain('2. blue')
    for (const text of ['1 ', '01', 'one', '3', 'hello']) await t.say(text)
    await t.say('2', OTHER, false)
    expect(t.supplied).toEqual([])
    expect(t.asked).toEqual(['1', '01', 'one', '3', 'hello'])
    await t.say('2')
    expect(t.supplied).toEqual(['blue'])
    expect(await outcome).toBe('given')
    expect(t.asked).toHaveLength(5)
  })

  it('AC-5.2 with no choice open, a number is an ordinary message', async () => {
    const t = rig()
    await t.say('1')
    expect(t.asked).toEqual(['1'])
  })

  it('AC-6.1 a secret on WhatsApp is refused before anything is sent', async () => {
    const t = rig()
    await expect(t.broker.raise(t.spec('secret'), 'whatsapp', new AbortController().signal)).rejects.toMatchObject({ reason: 'needDesktop' })
    expect(t.sent).toEqual([])
  })
})
