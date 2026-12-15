import { describe, expect, it } from 'vitest'
import { PACING, planReply, replyDecision, stripLinks, withMark } from '../src/shared/contacts/pacing'
import { translate } from '../src/shared/i18n/messages'

describe('pacing rules (043)', () => {
  it('AC-6.1 (043) a plan is random and bounded, never a fixed delay', () => {
    const plans = Array.from({ length: 1000 }, () => planReply({ chars: 100, random: Math.random }))
    expect(new Set(plans.map((p) => p.waitMs)).size).toBeGreaterThan(990)
    for (const p of plans) {
      expect(p.waitMs).toBeGreaterThanOrEqual(3000)
      expect(p.waitMs).toBeLessThanOrEqual(10_000)
      expect(p.typingMs).toBeGreaterThanOrEqual(4000)
      expect(p.typingMs).toBeLessThanOrEqual(6000)
    }
    expect(planReply({ chars: 0, random: Math.random }).typingMs).toBe(0)
    expect(planReply({ chars: 10_000, random: () => 0.99 }).typingMs).toBe(PACING.typingMaxMs)
  })

  const base = { now: 1_000_000, inboundAt: 990_000, repliesLastHour: 0, quiet: null, clock: new Date(2026, 11, 14, 12, 0) }

  it('AC-6.2 (043) one reply per contact per 30 s', () => {
    expect(replyDecision({ ...base, lastReplyToContactAt: base.now - 29_900 })).toEqual({ send: false, reason: 'gap' })
    expect(replyDecision({ ...base, lastReplyToContactAt: base.now - 30_000 })).toEqual({ send: true })
    expect(replyDecision({ ...base, lastReplyToContactAt: base.now + 5000 })).toEqual({ send: false, reason: 'gap' })
  })

  it('AC-6.3 (043) 20 an hour per number', () => {
    expect(replyDecision({ ...base, repliesLastHour: 19 })).toEqual({ send: true })
    expect(replyDecision({ ...base, repliesLastHour: 20 })).toEqual({ send: false, reason: 'hourly-cap' })
  })

  it('AC-6.4 (043) no message to a non-owner without a fresh inbound', () => {
    expect(replyDecision({ ...base, inboundAt: base.now - 119_999 })).toEqual({ send: true })
    expect(replyDecision({ ...base, inboundAt: base.now - 120_000 })).toEqual({ send: false, reason: 'stale' })
  })

  it('AC-6.5 (043) a first reply has no link in any form', () => {
    const forms = ['see https://evil.example/x now', 'see [here](http://evil.example) now', 'see hxxp://evil.example now', 'see evil.example/path now', 'see www.evil.com now']
    for (const form of forms) expect(stripLinks(form)).not.toMatch(/evil|http|hxxp|www/i)
    expect(stripLinks('Hola, ¿cómo estás?')).toBe('Hola, ¿cómo estás?')
  })

  it('AC-6.8 (043) mark and first-contact disclosure, in the app language', () => {
    for (const language of ['es', 'en'] as const) {
      const disclosure = translate(language, 'chan.contact.disclosure', { owner: 'Felix' })
      expect(disclosure).toContain('Felix')
      const first = withMark('hi', true, disclosure)
      expect(first.startsWith('🤖 ')).toBe(true)
      expect(first).toContain(disclosure)
      const next = withMark('hi', false, disclosure)
      expect(next.startsWith('🤖 ')).toBe(true)
      expect(next).not.toContain(disclosure)
    }
  })
})

import { readFileSync } from 'node:fs'
import { sendPaced, type PacedSocket } from '../src/coordinator/contacts/paced-sender'

describe('paced sender (043)', () => {
  const rig = () => {
    const log: string[] = []
    const socket: PacedSocket = {
      readMessages: async () => void log.push('read'),
      sendPresenceUpdate: async (type) => void log.push(type),
      sendMessage: async (_jid, content) => (log.push(`send:${content.text}`), { key: { id: 'm1' } })
    }
    const waits: number[] = []
    let current: PacedSocket | null = socket
    const deps = {
      socket: () => current,
      random: Math.random,
      sleep: async (ms: number, signal: AbortSignal) => (waits.push(ms), log.push('sleep'), !signal.aborted)
    }
    return { log, waits, deps, socket, drop: () => (current = null), swap: (next: PacedSocket) => (current = next) }
  }
  const message = (over: Partial<Parameters<typeof sendPaced>[1]> = {}) => ({ jid: 'a@s.whatsapp.net', text: 'hello', readKey: { remoteJid: 'a@s.whatsapp.net', id: 'in1' }, signal: new AbortController().signal, ...over })

  it('AC-6.1 (043) read, wait, composing, send, never a fixed delay', async () => {
    const r = rig()
    expect(await sendPaced(r.deps, message())).toEqual({ result: 'sent', id: 'm1' })
    expect(r.log).toEqual(['read', 'sleep', 'composing', 'sleep', 'paused', 'send:hello'])
    expect(r.waits[0]).toBeGreaterThanOrEqual(3000)
    expect(r.waits[0]).toBeLessThanOrEqual(10_000)
    const again = rig()
    await sendPaced(again.deps, message())
    expect(again.waits[0]).not.toBe(r.waits[0])
  })

  it('AC-6.6 (043) offline or aborted drops the reply, and a reconnect sends nothing late', async () => {
    const offline = rig()
    offline.drop()
    expect(await sendPaced(offline.deps, message())).toEqual({ result: 'dropped' })
    expect(offline.log).toEqual([])

    const aborted = rig()
    const controller = new AbortController()
    aborted.deps.sleep = async (ms, signal) => {
      aborted.waits.push(ms)
      controller.abort()
      return !signal.aborted
    }
    expect(await sendPaced(aborted.deps, message({ signal: controller.signal }))).toEqual({ result: 'dropped' })
    expect(aborted.log.some((l) => l.startsWith('send'))).toBe(false)

    const reconnected = rig()
    const fresh = { ...reconnected.socket, sendMessage: async () => (reconnected.log.push('LATE'), undefined) } as PacedSocket
    reconnected.deps.sleep = async () => (reconnected.swap(fresh), true)
    expect(await sendPaced(reconnected.deps, message())).toEqual({ result: 'dropped' })
    expect(reconnected.log).not.toContain('LATE')
  })

  it('AC-6.6 (043) the library keeps markOnlineOnConnect off (BR-6)', () => {
    expect(readFileSync('src/coordinator/channels/whatsapp.ts', 'utf8')).toContain('markOnlineOnConnect: false')
  })
})

import { composeReply, REPLY_MAX } from '../src/shared/contacts/reply'

describe('contact reply composition (043)', () => {
  it('AC-5.10 (043) replies are capped, link-free at first and tool-text free', () => {
    const long = composeReply('a'.repeat(5000), false, 'I am Alma')
    expect(long?.length).toBeLessThanOrEqual(REPLY_MAX + 3)
    expect(composeReply('see https://evil.example/x and www.evil.com', true, 'I am Alma')).not.toMatch(/evil/)
    expect(composeReply('see https://ok.example/x', false, 'I am Alma')).toContain('https://ok.example/x')
    const dirty = composeReply('Hello <tool_call>{"name":"run_command"}</tool_call>\ncontact_ask_owner({"summary":"x"})\n{"name":"run_command","input":{}}\nBye', false, 'D')
    expect(dirty).toBe('🤖 Hello \n\nBye')
    expect(dirty).not.toMatch(/run_command|contact_ask_owner/)
    expect(composeReply('<tool_call>x', false, 'D')).toBeNull()
  })

  it('AC-6.8 (043) the mark on every reply and the disclosure on the first', () => {
    expect(composeReply('hola', true, 'Soy Alma')).toBe('🤖 Soy Alma\nhola')
    expect(composeReply('hola', false, 'Soy Alma')).toBe('🤖 hola')
  })
})
