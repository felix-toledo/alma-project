import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as z from 'zod/v4'
import { defaultSettings } from '../src/shared/defaults'
import type { Block, LiveEvent, Settings, Thread } from '../src/shared/types'
import type { Provider, TurnRequest, TurnResult } from '../src/coordinator/providers/types'
import type { ToolDefinition } from '../src/coordinator/tools/types'

let script: (request: TurnRequest) => TurnResult
const fakeProvider: Provider = { id: 'anthropic', streamTurn: async (r) => script(r), review: async () => ({ verdict: 'allow', reason: 'ok' }), listModels: async () => [] }
vi.mock('../src/coordinator/providers', () => ({ getProvider: () => fakeProvider }))

const { runAgent } = await import('../src/coordinator/agent')
const { ApprovalBroker } = await import('../src/coordinator/approval')
const { McpManager } = await import('../src/coordinator/mcp')

const text = (t: string): Block => ({ type: 'text', text: t })
const toolUse = (id: string, name: string, input: unknown): Block => ({ type: 'tool_use', id, name, input })
const turn = (content: Block[]): TurnResult => ({ content, stopReason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', model: 'fake' })

let workspace: string
let settings: Settings
let thread: Thread
let events: LiveEvent[]
let ran: string[]

const ping: ToolDefinition<{ n: number }> = { name: 'contact_ping', description: 'ping', risk: 'memory', standalone: true, schema: z.object({ n: z.number() }), run: async (i) => (ran.push('ping'), `pong ${i.n}`) }

function run(toolset: { tools: ToolDefinition[]; system: string } | undefined) {
  thread.messages.push({ role: 'user', content: [text('hola')], ts: 0 })
  const profile = { ...settings.agents.find((a) => a.id === 'general')!, allowMcp: true }
  return runAgent(profile, thread.messages, {
    getSettings: () => settings, language: 'es', thread, scope: { threadId: thread.id }, signal: new AbortController().signal, depth: 0,
    approvals: new ApprovalBroker((e) => events.push(e)), mcp: new McpManager(() => {}), host: { request: async () => ({ ok: true, message: '' }) },
    emit: (e) => events.push(e), persist: () => {}, rememberAlwaysAllow: () => {}, knowledge: null, saveRoutines: () => {}, sendTelegram: async () => false, whatsapp: null,
    ownerTurn: false, ...(toolset ? { toolset } : {})
  })
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'alma-toolset-'))
  settings = defaultSettings()
  thread = { id: 't1', title: 'x', agentId: 'general', workspace, createdAt: 0, updatedAt: 0, messages: [], subagents: {}, toolStates: {} }
  events = []
  ran = []
})
afterEach(() => rmSync(workspace, { recursive: true, force: true }))

describe('AC-3.2 (043) a run with a toolset holds exactly that list', () => {
  it('offers only the toolset tools and the fixed system text, nothing of the profile', async () => {
    let seen: TurnRequest | undefined
    script = (r) => ((seen = r), turn([text('ok')]))
    await run({ tools: [ping], system: 'FIXED SYSTEM' })
    expect(seen?.tools.map((t) => t.name)).toEqual(['contact_ping'])
    expect(seen?.system).toBe('FIXED SYSTEM')
  })

  it('runs a listed tool without asking, and refuses every other name without asking or running', async () => {
    const names = ['write_file', 'run_command', 'send_whatsapp', 'send_telegram', 'delegate_task', 'mcp__x__y', ' contact_ping', 'CONTACT_PING', 'contact_pings']
    script = (r) => {
      const results = (r.messages.at(-1)?.content ?? []).filter((b) => b.type === 'tool_result')
      if (results.length === 0) return turn([toolUse('a', 'contact_ping', { n: 1 }), ...names.map((n, i) => toolUse(`b${i}`, n, { path: 'x', content: 'y', command: 'echo', to: 'x', text: 'y' }))])
      return turn([text('fin')])
    }
    await run({ tools: [ping], system: 's' })
    expect(ran).toEqual(['ping'])
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    const results = thread.messages.flatMap((m) => m.content).filter((b): b is Extract<Block, { type: 'tool_result' }> => b.type === 'tool_result')
    expect(results.filter((r) => r.is_error)).toHaveLength(names.length)
  })

  it('without a toolset the profile tools are offered as before', async () => {
    let seen: TurnRequest | undefined
    script = (r) => ((seen = r), turn([text('ok')]))
    await run(undefined)
    expect(seen?.tools.length).toBeGreaterThan(3)
  })
})
