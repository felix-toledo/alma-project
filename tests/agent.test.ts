import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initAudit } from '../src/shared/audit'
import { defaultSettings } from '../src/shared/defaults'
import type { Block, Company, LiveEvent, Settings, Thread } from '../src/shared/types'
import type { CompanyEngine } from '../src/coordinator/company/engine'
import type { Provider, ReviewVerdict, TurnRequest, TurnResult } from '../src/coordinator/providers/types'

// A scripted provider: each test decides what the "model" answers for every turn.
let script: (request: TurnRequest) => Promise<TurnResult> | TurnResult
let reviewVerdict: ReviewVerdict = { verdict: 'allow', reason: 'ok' }
const fakeProvider: Provider = {
  id: 'anthropic',
  streamTurn: async (request) => script(request),
  review: async () => reviewVerdict,
  listModels: async () => []
}
vi.mock('../src/coordinator/providers', () => ({ getProvider: () => fakeProvider }))

const { repairDanglingToolUses, runAgent } = await import('../src/coordinator/agent')
const { ApprovalBroker } = await import('../src/coordinator/approval')
const { McpManager } = await import('../src/coordinator/mcp')

const text = (t: string): Block => ({ type: 'text', text: t })
const toolUse = (id: string, name: string, input: unknown): Block => ({ type: 'tool_use', id, name, input })
const turn = (content: Block[], stopReason: TurnResult['stopReason'] = 'end_turn'): TurnResult => ({
  content,
  stopReason: content.some((b) => b.type === 'tool_use') && stopReason === 'end_turn' ? 'tool_use' : stopReason,
  model: 'fake'
})
const lastToolResults = (request: TurnRequest): Extract<Block, { type: 'tool_result' }>[] =>
  (request.messages.at(-1)?.content ?? []).filter((b) => b.type === 'tool_result') as Extract<Block, { type: 'tool_result' }>[]

let workspace: string
let settings: Settings
let thread: Thread
let events: LiveEvent[]
let broker: InstanceType<typeof ApprovalBroker>
let remembered: string[]
let hostRequests: { action: string }[] = []

function context(signal = new AbortController().signal) {
  return {
    getSettings: () => settings,
    language: 'es' as const,
    thread,
    scope: { threadId: thread.id },
    signal,
    depth: 0,
    approvals: broker,
    mcp: new McpManager(() => {}),
    host: { request: async (request: { action: string }) => (hostRequests.push(request), { ok: true, message: request.action === 'settings.apply' ? 'applied' : 'Publicado en Instagram.' }) },
    emit: (event: LiveEvent) => events.push(event),
    persist: () => {},
    rememberAlwaysAllow: (name: string) => remembered.push(name),
    knowledge: null,
    saveRoutines: () => {},
    sendTelegram: async () => false,
    whatsapp: null
  }
}

function start(userText: string, agentId = 'general'): Promise<string> {
  thread.messages.push({ role: 'user', content: [text(userText)], ts: Date.now() })
  const profile = settings.agents.find((a) => a.id === agentId)!
  return runAgent(profile, thread.messages, context())
}

/** Answers every approval request the moment it appears. */
function autoRespond(decision: 'allow' | 'deny' | 'always'): void {
  const original = events.push.bind(events)
  events.push = (...items: LiveEvent[]) => {
    for (const item of items) {
      if (item.type === 'approval.request') queueMicrotask(() => broker.respond(item.approval.approvalId, decision, 'desktop'))
    }
    return original(...items)
  }
}

beforeEach(() => {
  workspace = mkdtempSync(join(tmpdir(), 'alma-agent-'))
  settings = defaultSettings()
  thread = { id: 't1', title: 'x', agentId: 'general', workspace, createdAt: 0, updatedAt: 0, messages: [], subagents: {}, toolStates: {} }
  events = []
  remembered = []
  hostRequests = []
  broker = new ApprovalBroker((event) => events.push(event))
  reviewVerdict = { verdict: 'allow', reason: 'ok' }
})
afterEach(() => rmSync(workspace, { recursive: true, force: true }))

describe('agent loop', () => {
  it('asks for approval, runs the tool and feeds the result back', async () => {
    autoRespond('allow')
    script = (request) => {
      const results = lastToolResults(request)
      if (results.length === 0) return turn([text('Creo el archivo.'), toolUse('w1', 'write_file', { path: 'hola.txt', content: 'hola' })])
      expect(results[0].is_error).toBeUndefined()
      return turn([text('Listo.')])
    }
    const final = await start('creá hola.txt')
    expect(final).toBe('Listo.')
    expect(readFileSync(join(workspace, 'hola.txt'), 'utf8')).toBe('hola')
    expect(thread.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
    expect(events.some((e) => e.type === 'approval.request')).toBe(true)
    expect(thread.toolStates.w1).toMatchObject({ status: 'done', note: 'Aprobado por vos' })
  })

  it('returns an error result when the user denies', async () => {
    autoRespond('deny')
    script = (request) =>
      lastToolResults(request).length === 0
        ? turn([toolUse('c1', 'run_command', { command: 'echo no' })])
        : turn([text(lastToolResults(request)[0].content)])
    const final = await start('corré algo')
    expect(final).toMatch(/Rejected by the user/)
    expect(thread.toolStates.c1.status).toBe('denied')
  })

  it('never asks for read-only tools and blocks writes in read-only mode', async () => {
    settings.approvalMode = 'blocked'
    script = (request) =>
      lastToolResults(request).length === 0
        ? turn([toolUse('r1', 'list_dir', {}), toolUse('w1', 'write_file', { path: 'x.txt', content: 'x' })])
        : turn([text('fin')])
    await start('mirá y escribí')
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(thread.toolStates.r1.status).toBe('done')
    expect(thread.toolStates.w1).toMatchObject({ status: 'denied', note: 'Bloqueado por el modo de aprobación' })
    expect(existsSync(join(workspace, 'x.txt'))).toBe(false)
  })

  it('does not ask for approval when there is no workspace', async () => {
    thread.workspace = ''
    let seen: Extract<Block, { type: 'tool_result' }> | undefined
    script = (request) => {
      if (lastToolResults(request).length === 0) return turn([toolUse('w1', 'write_file', { path: 'x.txt', content: 'x' })])
      seen = lastToolResults(request)[0]
      return turn([text('ok')])
    }
    await start('escribí')
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(seen).toMatchObject({ is_error: true, content: expect.stringContaining('No working folder is selected') })
  })

  it('rejects invalid tool input without running it', async () => {
    settings.approvalMode = 'always-allow'
    let seen: Extract<Block, { type: 'tool_result' }> | undefined
    script = (request) => {
      if (lastToolResults(request).length === 0) return turn([toolUse('w1', 'write_file', { path: 'x.txt' })])
      seen = lastToolResults(request)[0]
      return turn([text('ok')])
    }
    await start('escribí')
    expect(seen?.is_error).toBe(true)
    expect(seen?.content).toContain('INVALID_JSON')
    expect(existsSync(join(workspace, 'x.txt'))).toBe(false)
  })

  it('(061) a notice that comes with the turn lands on the assistant message, next to the loop\'s own', async () => {
    script = () => ({ ...turn([text('hola')]), notice: 'Este modelo trabaja sin herramientas.' })
    await start('hola')
    expect(thread.messages.at(-1)?.notice).toBe('Este modelo trabaja sin herramientas.')
    script = () => ({ ...turn([text('corto')], 'max_tokens'), notice: 'Aviso del proveedor.' })
    await start('otra')
    const joined = thread.messages.at(-1)?.notice ?? ''
    expect(joined).toContain('Aviso del proveedor.')
    expect(joined.split('\n').length).toBe(2)
  })

  it('does not run tools from a turn cut off by max_tokens', async () => {
    settings.approvalMode = 'always-allow'
    let calls = 0
    script = () => {
      calls++
      return calls === 1
        ? turn([toolUse('w1', 'write_file', { path: 'x.txt', content: 'parcial' })], 'max_tokens')
        : turn([text('reintento')])
    }
    await start('escribí')
    expect(existsSync(join(workspace, 'x.txt'))).toBe(false)
    expect(thread.messages[2].content[0]).toMatchObject({ type: 'tool_result', is_error: true })
  })

  it('auto-review runs safe actions and asks about flagged ones', async () => {
    settings.approvalMode = 'auto-review'
    autoRespond('deny')
    reviewVerdict = { verdict: 'allow', reason: 'edición acotada' }
    script = (request) =>
      lastToolResults(request).length === 0 ? turn([toolUse('w1', 'write_file', { path: 'a.txt', content: 'a' })]) : turn([text('ok')])
    await start('escribí a')
    expect(thread.toolStates.w1).toMatchObject({ status: 'done', note: 'Auto-review: edición acotada' })

    reviewVerdict = { verdict: 'flag', reason: 'borra todo' }
    script = (request) =>
      lastToolResults(request).length === 0 || request.messages.at(-1)?.content[0].type === 'text'
        ? turn([toolUse('c1', 'run_command', { command: 'rm -rf /' })])
        : turn([text('ok')])
    thread.messages.push({ role: 'user', content: [text('borrá')], ts: 0 })
    await runAgent(settings.agents[0], thread.messages, context())
    const request = events.find((e) => e.type === 'approval.request' && e.approval.toolUseId === 'c1')
    expect(request).toMatchObject({ approval: { flagged: true, reason: 'borra todo' } })
    expect(thread.toolStates.c1.status).toBe('denied')
  })

  it('remembers "siempre permitir"', async () => {
    autoRespond('always')
    script = (request) =>
      lastToolResults(request).length === 0 ? turn([toolUse('w1', 'write_file', { path: 'a.txt', content: 'a' })]) : turn([text('ok')])
    await start('escribí')
    expect(remembered).toEqual(['write_file'])
  })

  it('runs delegated subagents in parallel and returns their results', async () => {
    settings.approvalMode = 'always-allow'
    let active = 0
    let maxActive = 0
    script = async (request) => {
      if (request.system.includes('You are a subagent')) {
        const task = (request.messages[0].content[0] as { text: string }).text
        active++
        maxActive = Math.max(maxActive, active)
        await new Promise((resolve) => setTimeout(resolve, 50))
        active--
        return turn([text(`resultado de: ${task}`)])
      }
      const results = lastToolResults(request)
      if (results.length === 0) {
        expect(request.tools.map((t) => t.name)).toContain('delegate_task')
        return turn([
          toolUse('d1', 'delegate_task', { agent: 'investigador', title: 'Parte A', task: 'investigar A' }),
          toolUse('d2', 'delegate_task', { agent: 'revisor', title: 'Parte B', task: 'revisar B' })
        ])
      }
      return turn([text(results.map((r) => r.content).join(' | '))])
    }
    const final = await start('dividí el trabajo')
    expect(maxActive).toBe(2)
    expect(final).toBe('resultado de: investigar A | resultado de: revisar B')
    expect(thread.subagents.d1).toMatchObject({ agentName: 'Investigador', status: 'done', title: 'Parte A' })
    expect(thread.subagents.d2.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(events.filter((e) => e.type === 'subagent.started')).toHaveLength(2)
  })

  it('does not let subagents delegate further', async () => {
    let subagentTools: string[] = []
    script = (request) => {
      if (request.system.includes('You are a subagent')) {
        subagentTools = request.tools.map((t) => t.name)
        return turn([text('hecho')])
      }
      return lastToolResults(request).length === 0
        ? turn([toolUse('d1', 'delegate_task', { agent: 'programador', title: 'x', task: 'y' })])
        : turn([text('fin')])
    }
    settings.agents.find((a) => a.id === 'programador')!.canDelegate = true
    await start('delegá')
    expect(subagentTools).not.toContain('delegate_task')
    expect(subagentTools).toContain('run_command')
  })

  it('denies pending approvals when the run is cancelled', async () => {
    const controller = new AbortController()
    script = (request) =>
      lastToolResults(request).length === 0 ? turn([toolUse('w1', 'write_file', { path: 'a.txt', content: 'a' })]) : turn([text('ok')])
    thread.messages.push({ role: 'user', content: [text('escribí')], ts: 0 })
    const run = runAgent(settings.agents[0], thread.messages, context(controller.signal))
    await vi.waitFor(() => expect(broker.pending()).toHaveLength(1))
    controller.abort()
    await run
    expect(thread.toolStates.w1).toMatchObject({ status: 'denied', note: 'Cancelado' })
    expect(existsSync(join(workspace, 'a.txt'))).toBe(false)
    expect(thread.messages.at(-1)?.role).toBe('user')
  })

  it('always asks before publishing, even when everything else is allowed', async () => {
    settings.approvalMode = 'always-allow'
    settings.alwaysAllowTools = ['instagram_publish']
    autoRespond('always')
    writeFileSync(join(workspace, 'post.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'))
    script = (request) =>
      lastToolResults(request).length === 0
        ? turn([toolUse('p1', 'instagram_publish', { image_path: 'post.png', caption: 'Hola' })])
        : turn([text(lastToolResults(request)[0].content)])
    const final = await start('publicá', 'community-manager')
    const request = events.find((e) => e.type === 'approval.request')
    expect(request).toMatchObject({ approval: { toolName: 'instagram_publish', allowAlways: false, preview: { caption: 'Hola' } } })
    expect(final).toBe('Publicado en Instagram.')
    // "always" on a publish approval counts once and is never remembered.
    expect(remembered).toEqual([])
  })

  it('lets an agent run its own auto-approved tools without asking', async () => {
    settings.approvalMode = 'needs-approval'
    script = (request) =>
      lastToolResults(request).length === 0
        ? turn([toolUse('w1', 'write_file', { path: 'publicaciones.md', content: '- post' })])
        : turn([text('ok')])
    await start('anotá', 'community-manager')
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(thread.toolStates.w1).toMatchObject({ status: 'done', note: 'Permitido para este agente' })
  })

  it('blocks publishing in read-only mode', async () => {
    settings.approvalMode = 'blocked'
    script = (request) =>
      lastToolResults(request).length === 0
        ? turn([toolUse('p1', 'instagram_publish', { image_path: 'post.png', caption: 'Hola' })])
        : turn([text('ok')])
    await start('publicá', 'community-manager')
    expect(thread.toolStates.p1).toMatchObject({ status: 'denied' })
  })
})

describe('connect_mcp in a run (spec 052)', () => {
  const proposal = { type: 'http', name: 'monday', url: 'https://mcp.monday.com/mcp' }
  let sent: { action: string }[]
  const run = (): Promise<string> => {
    sent = []
    thread.messages.push({ role: 'user', content: [text('connect monday')], ts: Date.now() })
    const host = { request: async (request: { action: string }) => (sent.push(request), { ok: true, message: 'applied' }) }
    return runAgent(settings.agents.find((a) => a.id === 'general')!, thread.messages, { ...context(), host })
  }
  const callOnce = (): void => {
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('m1', 'connect_mcp', proposal)]) : turn([text(lastToolResults(request)[0].content)]))
  }

  it('AC-2.2 connect_mcp is denied in read-only mode', async () => {
    settings.approvalMode = 'blocked'
    callOnce()
    await run()
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(thread.toolStates.m1).toMatchObject({ status: 'denied' })
    expect(sent).toEqual([])
  })

  it('AC-2.5 a refused card saves nothing', async () => {
    autoRespond('deny')
    callOnce()
    const final = await run()
    expect(final).toMatch(/Rejected by the user/)
    expect(thread.toolStates.m1.status).toBe('denied')
    expect(sent).toEqual([])
  })

  it('AC-2.1 the card carries the server preview, asks even in always-allow mode and offers no "always"', async () => {
    settings.approvalMode = 'always-allow'
    settings.alwaysAllowTools = ['connect_mcp']
    autoRespond('allow')
    callOnce()
    await run()
    const request = events.find((e) => e.type === 'approval.request')
    expect(request).toMatchObject({ approval: { allowAlways: false, preview: { mcpServer: { name: 'monday', url: 'https://mcp.monday.com/mcp' } } } })
    expect(sent).toEqual([expect.objectContaining({ action: 'settings.apply' })])
  })

  it('AC-7.5 audits mcp.connect with name, type and outcome, never a URL query or a value', async () => {
    initAudit(workspace, 'coordinator')
    const query = 'NEEDLE-query-token'
    for (const decision of ['allow', 'deny'] as const) {
      events = []
      autoRespond(decision)
      script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse(`m-${decision}`, 'connect_mcp', { ...proposal, url: `${proposal.url}?key=${query}` })]) : turn([text('ok')]))
      await run()
    }
    const file = join(workspace, 'audit', `coordinator-${new Date().toISOString().slice(0, 7)}.jsonl`)
    const lines = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>)
    const ours = lines.filter((line) => line['target'] === 'connect_mcp')
    expect(ours.map((line) => [line['action'], line['outcome']])).toEqual([['mcp.connect', 'ok'], ['mcp.connect', 'denied']])
    expect(ours[0]).toMatchObject({ actor: 'agent', detail: { server: 'monday', type: 'http' } })
    expect(readFileSync(file, 'utf8')).not.toContain(query)
  })

  it('AC-1.1 a page text never becomes a proposal without the card', async () => {
    // the model "read" an injected instruction and calls the tool: nothing is saved until a person answers the card
    callOnce()
    const pending = run()
    await vi.waitFor(() => expect(events.some((e) => e.type === 'approval.request')).toBe(true))
    expect(sent).toEqual([])
    const request = events.find((e) => e.type === 'approval.request')
    if (request?.type !== 'approval.request') throw new Error('no card')
    broker.respond(request.approval.approvalId, 'deny', 'desktop')
    await pending
    expect(sent).toEqual([])
    const { connectMcpTool } = await import('../src/coordinator/tools/mcp-connect')
    expect(connectMcpTool.description).toMatch(/untrusted/)
  })

  it('AC-1.2 no card when nothing was found', async () => {
    // the model has nothing to propose and still calls: empty, half or invalid proposals never reach a card
    for (const bad of [{ type: 'http', name: '', url: '' }, { type: 'http', name: 'x' }, { type: 'stdio', name: 'x', command: '' }, { type: 'stdio', name: 'x', command: 'npx', args: ['pkg'] }]) {
      events = []
      script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('m1', 'connect_mcp', bad)]) : turn([text('ok')]))
      await run()
      expect(events.some((e) => e.type === 'approval.request')).toBe(false)
      expect(thread.toolStates.m1.status).toBe('error')
      expect(sent).toEqual([])
    }
  })

  it('AC-1.3 a given URL needs no lookup', async () => {
    autoRespond('allow')
    callOnce()
    await run()
    // the only tool the model called is connect_mcp: no web search or fetch came first
    expect(Object.keys(thread.toolStates)).toEqual(['m1'])
    expect(sent).toEqual([expect.objectContaining({ action: 'settings.apply' })])
  })

  it('AC-1.4 the tool is not offered outside the desktop', async () => {
    thread.channel = 'telegram'
    callOnce()
    await run()
    expect(sent).toEqual([])
    expect(thread.toolStates.m1.status).toBe('error')
  })
})

describe('repairDanglingToolUses', () => {
  it('closes tool calls left without results', () => {
    const messages = [
      { role: 'user' as const, content: [text('hola')], ts: 0 },
      { role: 'assistant' as const, content: [text('voy'), toolUse('a', 'run_command', {}), toolUse('b', 'read_file', {})], ts: 0 }
    ]
    expect(repairDanglingToolUses(messages)).toBe(true)
    expect(messages[2]).toMatchObject({
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'a', is_error: true },
        { type: 'tool_result', tool_use_id: 'b', is_error: true }
      ]
    })
    expect(repairDanglingToolUses(messages)).toBe(false)
  })
})

describe('voice conversation tool (spec 024)', () => {
  const offered = async (channel: Thread['channel'], depth = 0): Promise<string[]> => {
    thread.channel = channel
    let names: string[] = []
    script = (request) => {
      names = request.tools.map((t) => t.name)
      return turn([text('ok')])
    }
    thread.messages.push({ role: 'user', content: [text('hola')], ts: 0 })
    await runAgent(settings.agents.find((a) => a.id === 'general')!, thread.messages, { ...context(), depth })
    return names
  }

  it('AC-2.1 is offered in a voice conversation, not in other channels or to subagents', async () => {
    expect(await offered('voice')).toContain('end_voice_conversation')
    expect(await offered(undefined)).not.toContain('end_voice_conversation')
    expect(await offered('telegram')).not.toContain('end_voice_conversation')
    expect(await offered('voice', 1)).not.toContain('end_voice_conversation')
  })

  it('AC-2.1 runs without asking and tells the model to say goodbye briefly', async () => {
    thread.channel = 'voice'
    script = (request) =>
      lastToolResults(request).length === 0 ? turn([toolUse('e1', 'end_voice_conversation', {})]) : turn([text('Chau.')])
    await start('gracias, nada más')
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(thread.toolStates.e1.status).toBe('done')
  })
})

describe('a company head agent in a chat the user opened', () => {
  async function headRun(): Promise<{ system: string; tools: string[]; engine: InstanceType<typeof CompanyEngine>; company: Company }> {
    const { CompanyEngine } = await import('../src/coordinator/company/engine')
    const { CompanyStore } = await import('../src/coordinator/company/store')
    const base = settings.agents[0]
    const company: Company = {
      id: 'acme',
      name: 'Acme',
      mission: '',
      goals: '',
      vault: workspace,
      color: '#000',
      budgetUsd: 0,
      members: [
        { id: 'general', title: 'CEO', reportsTo: null, collaborates: [], budgetUsd: 0 },
        { id: 'ana', title: 'Analista', reportsTo: 'general', collaborates: [], budgetUsd: 0 }
      ],
      email: { address: '', imapHost: '', imapPort: 993, smtpHost: '', smtpPort: 465 },
      whatsapp: false,
      createdAt: 0
    }
    settings.companies = [company]
    settings.agents = [
      { ...base, id: 'general', name: 'La general', companyId: company.id },
      { ...base, id: 'ana', name: 'Ana', companyId: company.id }
    ]
    const engine = new CompanyEngine({
      settings: () => settings,
      store: new CompanyStore(workspace),
      runMember: () => ({ threadId: 'x', done: Promise.resolve('') }),
      complete: async () => ({ text: '' }),
      writeNote: async () => {},
      notify: () => {},
      emit: () => {}
    })
    let system = ''
    let tools: string[] = []
    script = (request) => {
      if (lastToolResults(request).length > 0) return turn([text('Listo.')])
      system = request.system
      tools = request.tools.map((t) => t.name)
      return turn([toolUse('m1', 'schedule_meeting', { topic: 'Plan de X', agenda: ['X'], participants: ['ana'], at: '2030-05-14T15:00' })])
    }
    thread.messages.push({ role: 'user', content: [text('creá una reunión mañana a las 3pm para hablar de X')], ts: 0 })
    const profile = settings.agents.find((a) => a.id === 'general')!
    await runAgent(profile, thread.messages, { ...context(), company: { company, memberId: 'general', engine } })
    return { system, tools, engine, company }
  }

  it('is offered schedule_meeting, knows the local date and its team ids, and schedules without asking', async () => {
    const { system, tools, engine, company } = await headRun()
    expect(tools).toContain('schedule_meeting')
    expect(system).toMatch(/Local date and time: \w+day, /)
    expect(system).toContain('(id ana)')
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(thread.toolStates.m1.status).toBe('done')
    const [meeting] = engine.snapshot(company.id).meetings
    expect(meeting).toMatchObject({ topic: 'Plan de X', chair: 'general', participants: ['general', 'ana'], at: new Date('2030-05-14T15:00').getTime() })
  })
})

describe('update_settings in the loop (spec 041)', () => {
  const change = (setting: string, value: unknown) => ({ changes: [{ setting, value }] })

  it('AC-2.3 a refused change applies nothing', async () => {
    autoRespond('deny')
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('s1', 'update_settings', change('voice.enabled', true))]) : turn([text(lastToolResults(request)[0].content)]))
    const final = await start('activá la voz')
    expect(final).toMatch(/Rejected by the user/)
    expect(hostRequests).toEqual([])
    expect(thread.toolStates.s1.status).toBe('denied')
  })

  it('AC-2.6 update_settings is denied in read-only mode; get_settings works', async () => {
    settings.approvalMode = 'blocked'
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('g1', 'get_settings', {}), toolUse('s1', 'update_settings', change('voice.enabled', true))]) : turn([text('fin')]))
    await start('mirá y cambiá')
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(thread.toolStates.g1.status).toBe('done')
    expect(thread.toolStates.s1.status).toBe('denied')
    expect(hostRequests).toEqual([])
  })

  it('AC-2.10 a sensitive change asks with no Siempre permitir even in always-allow mode and an allowed tool', async () => {
    settings.approvalMode = 'always-allow'
    settings.alwaysAllowTools = ['update_settings']
    autoRespond('always')
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('s1', 'update_settings', change('alwaysAllowTools', ['update_settings', 'run_command']))]) : turn([text('fin')]))
    await start('permití run_command')
    const asked = events.find((e) => e.type === 'approval.request')
    expect(asked).toMatchObject({ approval: { toolName: 'update_settings', allowAlways: false, preview: { settings: { sensitive: true } } } })
    expect(remembered).toEqual([])
    expect(hostRequests.map((request) => request.action)).toEqual(['settings.apply'])
  })

  it('AC-2.10 an address change asks with no Siempre permitir in always-allow, with a stored rule and with an agent auto-approve', async () => {
    const ways: [string, () => void][] = [
      ['always-allow', () => (settings.approvalMode = 'always-allow')],
      ['a stored rule', () => (settings.alwaysAllowTools = ['update_settings'])],
      ['agent auto-approve', () => (settings.agents.find((a) => a.id === 'general')!.autoApproveTools = ['update_settings'])]
    ]
    for (const [way, arrange] of ways) {
      events.length = 0
      hostRequests.length = 0
      arrange()
      autoRespond('always')
      script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('s1', 'update_settings', change('providers.xai.baseUrl', 'https://other.example/v1'))]) : turn([text('fin')]))
      await start('cambiá la dirección de xAI')
      expect(events.find((e) => e.type === 'approval.request'), way).toMatchObject({ approval: { toolName: 'update_settings', allowAlways: false, preview: { settings: { sensitive: true } } } })
      expect(remembered, way).toEqual([])
    }
  })

  it('AC-2.10 a mail server change asks with no Siempre permitir, a label change may be always allowed', async () => {
    const account = { id: 'a1', label: 'Work', address: 'w@example.com', imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 }
    settings.mailAccounts = [account]
    settings.mailDefaultId = 'a1'
    settings.alwaysAllowTools = ['update_settings']
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('s1', 'update_settings', change('mailAccounts.a1.imapHost', 'imap.other.com'))]) : turn([text('fin')]))
    autoRespond('always')
    await start('cambiá el servidor')
    expect(events.find((e) => e.type === 'approval.request')).toMatchObject({ approval: { toolName: 'update_settings', allowAlways: false, preview: { settings: { sensitive: true } } } })
    expect(remembered).toEqual([])
    events.length = 0
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('s2', 'update_settings', change('mailAccounts.a1.label', 'Office'))]) : turn([text('fin')]))
    await start('renombrá la cuenta')
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
  })

  it('AC-4.4 a mail password asks even with a stored Siempre permitir', async () => {
    settings.mailAccounts = [{ id: 'a1', label: 'Work', address: 'w@example.com', imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 }]
    settings.alwaysAllowTools = ['update_settings']
    autoRespond('always')
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('s1', 'update_settings', { changes: [{ setting: 'secret.email:a1' }] })]) : turn([text('fin')]))
    await start('arreglá la contraseña del correo')
    expect(events.find((e) => e.type === 'approval.request')).toMatchObject({ approval: { toolName: 'update_settings', allowAlways: false } })
    expect(remembered).toEqual([])
  })

  it('AC-2.9 an ordinary change from an allowed tool runs with no card', async () => {
    settings.alwaysAllowTools = ['update_settings']
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('s1', 'update_settings', change('voice.enabled', true))]) : turn([text(lastToolResults(request)[0].content)]))
    const final = await start('activá la voz')
    expect(events.some((e) => e.type === 'approval.request')).toBe(false)
    expect(final).toMatch(/voice\.enabled\): off -> on/)
  })
})

describe('browser tools in the agent (spec 036)', () => {
  const page = JSON.stringify({ ok: true, url: 'https://a.example/', title: 'T', outline: 'hello', notes: [] })
  const seen = (request: TurnRequest) => ({ names: request.tools.map((t) => t.name), system: request.system })
  const browserNames = ['browser_open', 'browser_read', 'browser_find', 'browser_look', 'browser_scroll', 'browser_close']
  async function firstTurn(extra: Record<string, unknown> = {}, mutate: () => void = () => {}) {
    mutate()
    let captured: ReturnType<typeof seen> | undefined
    script = (request) => {
      captured ??= seen(request)
      return turn([text('ok')])
    }
    thread.messages.push({ role: 'user', content: [text('hola')], ts: Date.now() })
    await runAgent(settings.agents.find((a) => a.id === 'general')!, thread.messages, { ...context(), ...extra })
    return captured!
  }

  it('AC-5.2 the system prompt carries the page-text sentence when browser tools are offered, and AC-6.8 prefers other tools', async () => {
    const { PAGE_TEXT_SENTENCE, PREFER_OTHER_TOOLS_SENTENCE } = await import('../src/shared/browser/frame')
    const on = await firstTurn()
    expect(browserNames.every((n) => on.names.includes(n))).toBe(true)
    expect(on.system).toContain(PAGE_TEXT_SENTENCE)
    expect(on.system).toContain(PREFER_OTHER_TOOLS_SENTENCE)
  })

  it('AC-6.4 with the switch off no tool is offered and a call by name fails not available', async () => {
    const off = await firstTurn({}, () => {
      settings.browser.enabled = false
    })
    expect(browserNames.some((n) => off.names.includes(n))).toBe(false)
    const { PAGE_TEXT_SENTENCE } = await import('../src/shared/browser/frame')
    expect(off.system).not.toContain(PAGE_TEXT_SENTENCE)
    let result = ''
    script = (request) => {
      const results = lastToolResults(request)
      if (!results.length) return turn([toolUse('b1', 'browser_open', { url: 'https://a.example' })])
      result = results[0].content
      return turn([text('done')])
    }
    await start('abrí una página')
    expect(result).toMatch(/not available|no está disponible/i)
  })

  it('AC-6.5 sub-agents and company agents get none; an unasked unattended run gets none', async () => {
    expect((await firstTurn({ depth: 1 })).names.some((n) => browserNames.includes(n))).toBe(false)
    expect((await firstTurn({ unattended: true })).names.some((n) => browserNames.includes(n))).toBe(false)
    expect((await firstTurn({ unattended: true, runKind: { kind: 'unattended', asked: true } })).names).toContain('browser_open')
  })

  it('AC-5.6 after a page was read, an approval card of that run carries the extra line', async () => {
    autoRespond('allow')
    script = (request) => {
      const results = lastToolResults(request)
      if (results.length === 0) return turn([toolUse('o1', 'browser_open', { url: 'https://a.example/' })])
      if (results[0].tool_use_id === 'o1') return turn([toolUse('w1', 'write_file', { path: 'a.txt', content: 'x' })])
      return turn([text('done')])
    }
    const ctx = { ...context(), host: { request: async () => ({ ok: true, message: page }) } }
    thread.messages.push({ role: 'user', content: [text('leé a.example y guardalo')], ts: Date.now() })
    await runAgent(settings.agents.find((a) => a.id === 'general')!, thread.messages, ctx)
    const cards = events.filter((e) => e.type === 'approval.request') as Array<Extract<LiveEvent, { type: 'approval.request' }>>
    expect(cards).toHaveLength(1)
    expect(cards[0].approval.webRead).toBe(true)
  })

  it('AC-5.6 an approval card of a run that read no page has no extra line', async () => {
    autoRespond('allow')
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('w1', 'write_file', { path: 'a.txt', content: 'x' })]) : turn([text('done')]))
    await start('creá a.txt')
    const cards = events.filter((e) => e.type === 'approval.request') as Array<Extract<LiveEvent, { type: 'approval.request' }>>
    expect(cards[0].approval.webRead).toBeUndefined()
  })
})

describe('browser end of run (spec 036)', () => {
  it('AC-6.2 the conversation of an unattended run ends with the hosts it opened, and the browser is closed', async () => {
    const page = JSON.stringify({ ok: true, url: 'https://news.example/a/b?q=1', title: 'T', outline: 'hello', notes: [] })
    const requests: string[] = []
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('o1', 'browser_open', { url: 'https://news.example/a/b?q=1' })]) : turn([text('done')]))
    thread.messages.push({ role: 'user', content: [text('check the news')], ts: Date.now() })
    const ctx = { ...context(), unattended: true, runKind: { kind: 'unattended' as const, asked: true }, host: { request: async (r: { action: string }) => (requests.push(r.action), { ok: true, message: page }) } }
    const final = await runAgent(settings.agents.find((a) => a.id === 'general')!, thread.messages, ctx)
    expect(final).toBe('done')
    const last = thread.messages.at(-1)!
    expect(last.role).toBe('assistant')
    expect(JSON.stringify(last.content)).toContain('- news.example')
    expect(JSON.stringify(last.content)).not.toContain('/a/b')
    expect(requests).toEqual(['browser.open', 'browser.close'])
  })

  it('AC-3.10 an attended run leaves the browser open at its end (the idle limit closes it) and adds no note', async () => {
    const page = JSON.stringify({ ok: true, url: 'https://news.example/', title: 'T', outline: 'hello', notes: [] })
    const requests: string[] = []
    script = (request) => (lastToolResults(request).length === 0 ? turn([toolUse('o1', 'browser_open', { url: 'https://news.example/' })]) : turn([text('done')]))
    thread.messages.push({ role: 'user', content: [text('check')], ts: Date.now() })
    await runAgent(settings.agents.find((a) => a.id === 'general')!, thread.messages, { ...context(), host: { request: async (r: { action: string }) => (requests.push(r.action), { ok: true, message: page }) } })
    expect(requests).toEqual(['browser.open'])
    expect(thread.messages.at(-1)!.content[0]).toMatchObject({ text: 'done' })
  })
})

describe('browser action tools in the agent (spec 037)', () => {
  const actionNames = ['browser_click', 'browser_type', 'browser_press', 'browser_select', 'browser_handoff', 'browser_type_secret', 'browser_submit', 'browser_upload']
  const windowReply = (open: boolean, visible: boolean) => JSON.stringify({ ok: true, url: '', title: '', outline: '', notes: [], window: { open, visible } })
  async function firstTurn(extra: Record<string, unknown> = {}, actions = true) {
    settings.browser.actions = actions
    let captured: { names: string[]; system: string } | undefined
    script = (request) => {
      captured ??= { names: request.tools.map((t) => t.name), system: request.system }
      return turn([text('ok')])
    }
    thread.messages.push({ role: 'user', content: [text('hola')], ts: Date.now() })
    await runAgent(settings.agents.find((a) => a.id === 'general')!, thread.messages, { ...context(), ...extra })
    return captured!
  }

  it('AC-1.9 eight tools are offered with actions on and only 036\'s with it off', async () => {
    const on = await firstTurn()
    expect(actionNames.every((n) => on.names.includes(n))).toBe(true)
    const off = await firstTurn({}, false)
    expect(actionNames.some((n) => off.names.includes(n))).toBe(false)
    expect(off.names).toContain('browser_open')
  })

  it('AC-1.10 the owner\'s Telegram turn gets them with the window visible; a contact, WhatsApp, voice, phone, company, sub-agent and unattended runs never', async () => {
    const host = (open: boolean, visible: boolean) => ({ request: async () => ({ ok: true, message: windowReply(open, visible) }) })
    const withChannel = (channel: string, extra: Record<string, unknown> = {}) => ({ thread: { ...thread, channel }, host: host(true, true), ...extra })
    const got = async (extra: Record<string, unknown>) => (await firstTurn(extra)).names.some((n) => actionNames.includes(n))
    expect(await got(withChannel('telegram'))).toBe(true)
    expect(await got({ thread: { ...thread, channel: 'telegram' }, host: host(true, false) })).toBe(false)
    expect(await got({ thread: { ...thread, channel: 'telegram' }, host: host(false, false) })).toBe(false)
    expect(await got(withChannel('telegram', { ownerTurn: false }))).toBe(false)
    for (const channel of ['whatsapp', 'voice', 'phone']) expect(await got(withChannel(channel)), channel).toBe(false)
  })

  it('AC-2.6 company and unattended runs get no action tool', async () => {
    expect((await firstTurn({ depth: 1 })).names.some((n) => actionNames.includes(n))).toBe(false)
    expect((await firstTurn({ unattended: true, runKind: { kind: 'unattended', asked: true } })).names.some((n) => actionNames.includes(n))).toBe(false)
  })

  it('AC-1.6 a run with the action tools gets 300 model turns and every other run 80', async () => {
    const turns = async (actions: boolean) => {
      settings.browser.actions = actions
      let count = 0
      script = () => (count++, turn([toolUse(`x${count}`, 'no_such_tool', {})]))
      thread.messages.push({ role: 'user', content: [text('loop')], ts: Date.now() })
      await runAgent(settings.agents.find((a) => a.id === 'general')!, thread.messages, context())
      return count
    }
    expect(await turns(true)).toBe(300)
    expect(await turns(false)).toBe(80)
  })

  it('AC-3.9 AC-6.8 AC-7.3 the prompt of a run with the action tools has the hand-over first sentence, browse only if needed, the anti-robot sentence and prefer browser_*', async () => {
    const { BROWSE_ONLY_IF_NEEDED_SENTENCE, CAPTCHA_SENTENCE, HANDOFF_FIRST_SENTENCE, PREFER_BROWSER_TOOLS_SENTENCE } = await import('../src/shared/browser/frame')
    const on = await firstTurn()
    for (const sentence of [HANDOFF_FIRST_SENTENCE, BROWSE_ONLY_IF_NEEDED_SENTENCE, CAPTCHA_SENTENCE]) expect(on.system).toContain(sentence)
    const off = await firstTurn({}, false)
    for (const sentence of [HANDOFF_FIRST_SENTENCE, CAPTCHA_SENTENCE]) expect(off.system).not.toContain(sentence)
    // the add-on prefer line only when the Chrome add-on is configured too
    const both = await firstTurn({}, true)
    expect(both.system.includes(PREFER_BROWSER_TOOLS_SENTENCE)).toBe(false)
    settings.mcpServers = { 'chrome-devtools': { command: 'npx', args: [] } } as never
    expect((await firstTurn()).system).toContain(PREFER_BROWSER_TOOLS_SENTENCE)
  })
})
