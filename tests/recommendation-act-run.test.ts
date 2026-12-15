import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initAudit } from '../src/shared/audit'
import { defaultSettings } from '../src/shared/defaults'
import type { Block, LiveEvent, Settings, Thread } from '../src/shared/types'
import type { Provider, TurnRequest, TurnResult } from '../src/coordinator/providers/types'

// Spec 057 AC-6.17, AC-6.18: one acting step of a Do run through the real agent loop: the card, the denial, the audit.
let script: (request: TurnRequest) => TurnResult
const fakeProvider: Provider = { id: 'anthropic', streamTurn: async (request) => script(request), review: async () => ({ verdict: 'allow', reason: 'ok' }), listModels: async () => [] }
vi.mock('../src/coordinator/providers', () => ({ getProvider: () => fakeProvider }))
const flag = vi.hoisted(() => ({ cardThrows: false }))
vi.mock('../src/shared/recommendation/browser', async (original) => {
  const real = await original<typeof import('../src/shared/recommendation/browser')>()
  return {
    ...real,
    doActCard: (...args: Parameters<typeof real.doActCard>) => {
      if (flag.cardThrows) throw new Error('card failed')
      return real.doActCard(...args)
    }
  }
})

const { runAgent } = await import('../src/coordinator/agent')
const { ApprovalBroker } = await import('../src/coordinator/approval')
const { McpManager } = await import('../src/coordinator/mcp')

const text = (t: string): Block => ({ type: 'text', text: t })
const toolUse = (id: string, name: string, input: unknown): Block => ({ type: 'tool_use', id, name, input })
const turn = (content: Block[]): TurnResult => ({ content, stopReason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', model: 'fake' })

let dataDir: string
let settings: Settings
let thread: Thread
let events: LiveEvent[]
let broker: InstanceType<typeof ApprovalBroker>
let hostRequests: { action: string }[]
let result: Extract<Block, { type: 'tool_result' }> | undefined

const page = (extra: Record<string, unknown> = {}) => ({ ok: true, url: 'https://shop.example/cart', title: 'Checkout', outline: '', notes: [], ...extra })
const snapshot = { id: 'snap-1', card: { origin: 'https://shop.example', pageTitle: 'Checkout', control: 'CONTROL-NAME-WORDS', destinationHost: 'shop.example', otherSite: false, fields: [], moreFields: 0 }, pageHost: 'shop.example', enteredBlocked: false, role: 'button' }

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'alma-act-run-'))
  initAudit(dataDir, 'coordinator')
  settings = defaultSettings()
  settings.browser.enabled = true
  settings.browser.actions = true
  thread = { id: 'do-1', title: 'x', agentId: 'general', workspace: dataDir, createdAt: 0, updatedAt: 0, messages: [], subagents: {}, toolStates: {} }
  events = []
  broker = new ApprovalBroker((event) => events.push(event))
  hostRequests = []
  result = undefined
  flag.cardThrows = false
})
afterEach(() => rmSync(dataDir, { recursive: true, force: true }))

const run = (): Promise<unknown> => {
  let sent = false
  script = (request) => {
    const results = (request.messages.at(-1)?.content ?? []).filter((b) => b.type === 'tool_result') as Extract<Block, { type: 'tool_result' }>[]
    if (!sent) {
      sent = true
      return turn([toolUse('u1', 'browser_click', { ref: 'e1' })])
    }
    result = results[0]
    return turn([text('done')])
  }
  thread.messages.push({ role: 'user', content: [text('task')], ts: 0 })
  return runAgent(settings.agents.find((a) => a.id === 'general')!, thread.messages, {
    getSettings: () => settings,
    language: 'en',
    thread,
    scope: { threadId: thread.id },
    signal: new AbortController().signal,
    depth: 0,
    approvals: broker,
    mcp: new McpManager(() => {}),
    host: {
      request: async (request: { action: string }) => {
        hostRequests.push(request)
        return { ok: true, message: JSON.stringify(request.action === 'browser.act.snapshot' ? page({ snapshot }) : page()) }
      }
    },
    emit: (event: LiveEvent) => events.push(event),
    persist: () => {},
    rememberAlwaysAllow: () => {},
    knowledge: null,
    saveRoutines: () => {},
    sendTelegram: async () => false,
    whatsapp: null,
    runKind: { kind: 'unattended', asked: false, do: true }
  } as never)
}

const pending = async (): Promise<string> => {
  for (let i = 0; i < 50 && !events.some((e) => e.type === 'approval.request'); i++) await new Promise((r) => setTimeout(r, 5))
  const event = events.find((e) => e.type === 'approval.request')
  if (event?.type !== 'approval.request') throw new Error('no card')
  return event.approval.approvalId
}
const actLines = (): { outcome: string; detail: Record<string, unknown> }[] =>
  readdirSync(join(dataDir, 'audit'))
    .flatMap((name) => readFileSync(join(dataDir, 'audit', name), 'utf8').split('\n').filter(Boolean))
    .map((line) => JSON.parse(line) as { action: string; outcome: string; detail: Record<string, unknown> })
    .filter((line) => line.action === 'browser.act')

describe('a Do run: one acting step through the agent', () => {
  it('AC-6.17 AC-6.18 an allowed step asks with the card, is sent with the snapshot id and writes one browser.act line with host, role and outcome', async () => {
    const done = run()
    const id = await pending()
    const card = events.find((e) => e.type === 'approval.request')
    expect(card).toMatchObject({ approval: { allowAlways: false, preview: { browserAct: { control: 'CONTROL-NAME-WORDS', pageTitle: 'Checkout' } } } })
    broker.respond(id, 'allow', 'desktop')
    await done
    expect(hostRequests.find((r) => r.action === 'browser.click')).toMatchObject({ snapshotId: 'snap-1' })
    const lines = actLines()
    expect(lines).toHaveLength(1)
    expect(lines[0].detail).toMatchObject({ host: 'shop.example', role: 'button', outcome: 'allowed' })
    expect(JSON.stringify(lines)).not.toContain('CONTROL-NAME-WORDS')
  })
  it('AC-6.18 denied and expired are told apart; nothing is sent to the page and the model hears the denial', async () => {
    for (const how of ['denied', 'expired'] as const) {
      events = []
      hostRequests = []
      const done = run()
      const id = await pending()
      if (how === 'denied') broker.respond(id, 'deny', 'desktop')
      else broker.expire(id)
      await done
      expect(hostRequests.some((r) => r.action === 'browser.click')).toBe(false)
      expect(result).toMatchObject({ is_error: true })
      expect(actLines().at(-1)?.detail).toMatchObject({ outcome: how })
      thread.messages.length = 0
    }
  })
  it('AC-6.17 a card that cannot be built denies the step with a clear result and never shows the raw call', async () => {
    flag.cardThrows = true
    await run()
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(hostRequests.some((r) => r.action === 'browser.click')).toBe(false)
    expect(result).toMatchObject({ is_error: true, content: expect.stringContaining('nothing was sent to the page') })
  })
})
