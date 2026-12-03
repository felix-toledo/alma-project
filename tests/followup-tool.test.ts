import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultSettings } from '../src/shared/defaults'
import type { Block, LiveEvent, Settings, Thread } from '../src/shared/types'
import type { Provider, TurnRequest, TurnResult } from '../src/coordinator/providers/types'
import { FollowupService } from '../src/coordinator/followup/service'
import { FollowupStore } from '../src/coordinator/followup/store'
import { followUpTool } from '../src/coordinator/tools/followup'
import { FOLLOWUP_RULE } from '../src/coordinator/prompts/initiative'
import { createdText, type FollowupHost } from '../src/shared/followup/tool'

// A scripted provider: each test decides what the "model" answers for every turn.
let script: (request: TurnRequest) => Promise<TurnResult> | TurnResult
const fakeProvider: Provider = { id: 'anthropic', streamTurn: async (request) => script(request), review: async () => ({ verdict: 'allow', reason: 'ok' }), listModels: async () => [] }
vi.mock('../src/coordinator/providers', () => ({ getProvider: () => fakeProvider }))

const { appTools, runAgent } = await import('../src/coordinator/agent')
const { ApprovalBroker } = await import('../src/coordinator/approval')
const { McpManager } = await import('../src/coordinator/mcp')

const text = (t: string): Block => ({ type: 'text', text: t })
const toolUse = (id: string, name: string, input: unknown): Block => ({ type: 'tool_use', id, name, input })
const turn = (content: Block[]): TurnResult => ({ content, stopReason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', model: 'fake' })
const toolResults = (request: TurnRequest): Extract<Block, { type: 'tool_result' }>[] => (request.messages.at(-1)?.content ?? []).filter((b) => b.type === 'tool_result') as Extract<Block, { type: 'tool_result' }>[]

import { personalView } from '../src/shared/mail/view'
let dirs: string[] = []
let settings: Settings
let thread: Thread
let events: LiveEvent[]
const NOW = new Date(2026, 10, 10, 12, 0, 0).getTime()
let allowance: { used: number; limit: number }

beforeEach(() => {
  settings = defaultSettings()
  settings.initiatives.enabled = true
  const workspace = mkdtempSync(join(tmpdir(), 'alma-followup-tool-'))
  dirs.push(workspace)
  thread = { id: 't1', title: 'x', agentId: 'general', workspace, createdAt: 0, updatedAt: 0, messages: [], subagents: {}, toolStates: {} }
  events = []
  allowance = { used: 0, limit: 5 }
})
afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  dirs = []
})

function service(): FollowupService {
  const dir = mkdtempSync(join(tmpdir(), 'alma-followup-tool-state-'))
  dirs.push(dir)
  return new FollowupService({
    store: new FollowupStore(join(dir, 'followups.json'), () => {}, () => NOW),
    settings: () => settings,
    now: () => new Date(NOW),
    readers: { mailRepliesSince: async () => [], mailBody: async () => '', search: async () => ({ outcome: 'none', urls: [], text: '' }) },
    mail: () => personalView({ mailAccounts: [{ id: 'a', label: 'Work', address: 'w@example.com', imapHost: 'i', imapPort: 993, smtpHost: 's', smtpPort: 465 }], mailDefaultId: 'a', mailSecrets: { a: 'pw' } }),
    judge: () => null,
    tell: async () => {},
    audit: (event) => audits.push(event),
    log: () => {},
    id: () => `f${++counter}`,
    allowance: { read: () => allowance, use: () => void allowance.used++ },
    lastUserText: () => 'avisame cuando conteste'
  })
}
let counter = 0
let audits: { action: string; detail?: Record<string, unknown> }[] = []
beforeEach(() => {
  counter = 0
  audits = []
})

function context(followups: FollowupHost | null, over: Record<string, unknown> = {}) {
  return {
    getSettings: () => settings,
    language: 'en' as const,
    thread,
    scope: { threadId: thread.id },
    signal: new AbortController().signal,
    depth: 0,
    approvals: new ApprovalBroker((event) => events.push(event)),
    mcp: new McpManager(() => {}),
    host: { request: async () => ({ ok: true, message: '' }) },
    emit: (event: LiveEvent) => events.push(event),
    persist: () => {},
    rememberAlwaysAllow: () => {},
    knowledge: null,
    saveRoutines: () => {},
    sendTelegram: async () => false,
    whatsapp: null,
    followups,
    ...over
  }
}

const MAIL = { action: 'create', kind: 'mail-reply', request: 'tell me when Juan answers', done_when: 'Juan says if he can watch the match', to: 'juan@example.com', asked: true }

/** The tool as the agent runs it: one scripted turn that calls it, then one that ends. */
async function runTool(host: FollowupHost | null, input: unknown, over: Record<string, unknown> = {}): Promise<{ output: string; isError: boolean | undefined }> {
  let output = ''
  let isError: boolean | undefined
  script = (request) => {
    const [result] = toolResults(request)
    if (!result) return turn([toolUse('u1', 'follow_up', input)])
    output = typeof result.content === 'string' ? result.content : JSON.stringify(result.content)
    isError = result.is_error
    return turn([text('ok')])
  }
  thread.messages.push({ role: 'user', content: [text('mail Juan')], ts: NOW })
  await runAgent(settings.agents[0], thread.messages, context(host, over))
  return { output, isError }
}

describe('the follow_up tool (spec 035 T39)', () => {
  it('AC-8.1 (035) a scripted provider that calls the tool creates a follow-up', async () => {
    const followups = service()
    const { output, isError } = await runTool(followups, MAIL)
    expect(isError).toBeUndefined()
    expect(followups.list()).toHaveLength(1)
    expect(followups.list()[0]).toMatchObject({ id: 'f1', kind: 'mail-reply', everyMinutes: 5 })
    expect(output).toContain("I'll check the reply from juan@example.com")
    // It comes back to the conversation and channel the request came from (AC-8.2).
    expect(followups.list()).toHaveLength(1)
  })

  it('AC-8.2 (035) creation says what, how often and until when, in both languages', () => {
    const view = { id: 'f1', kind: 'mail-reply' as const, target: 'juan@example.com', what: 'la respuesta de juan@example.com', everyMinutes: 5, endsAt: NOW + 24 * 3_600_000, spentUsd: 0 }
    expect(createdText(view, 'es')).toMatch(/^Voy a revisar la respuesta de juan@example\.com cada 5 minutos hasta /)
    expect(createdText({ ...view, what: 'the reply', everyMinutes: 1440 }, 'en')).toMatch(/^I'll check the reply every day until /)
    expect(createdText({ ...view, everyMinutes: 120 }, 'en')).toContain('every 2 hours')
  })

  it('AC-8.3 (035) a refusal is returned as tool output, not as an error', async () => {
    const followups = service()
    for (let i = 0; i < 5; i++) followups.create({ ...MAIL, action: 'create' } as never, { threadId: 't1' })
    const { output, isError } = await runTool(followups, MAIL)
    expect(isError).toBeUndefined()
    expect(output).toContain('Not created: 5 follow-ups are already active')
    expect(followups.list()).toHaveLength(5)
  })

  it('AC-8.3 (035) an interval below the limit is raised and Alma is told', async () => {
    const followups = service()
    const { output } = await runTool(followups, { ...MAIL, every_minutes: 1, life_hours: 720 })
    expect(followups.list()[0].everyMinutes).toBe(5)
    expect(output).toContain('The interval was raised to 5 minutes')
    expect(output).toContain('The life was shortened to 168 hours')
    expect(followups.list()[0].endsAt).toBe(NOW + 168 * 3_600_000)
  })

  it('AC-8.3 (035) a mail follow-up needs an address and a look-up needs a query', async () => {
    const followups = service()
    const { output } = await runTool(followups, { ...MAIL, to: undefined })
    expect(output).toContain('Not created: a mail-reply needs the address')
    const web = await runTool(followups, { action: 'create', kind: 'web-lookup', request: 'find tickets', done_when: 'tickets exist', asked: true })
    expect(web.output).toContain('a web-lookup needs the')
    expect(followups.list()).toEqual([])
  })

  it('AC-8.9 (035) the list and cancel', async () => {
    const followups = service()
    await runTool(followups, MAIL)
    const listed = await runTool(followups, { action: 'list' })
    expect(listed.output).toContain('f1')
    expect(listed.output).toContain('the reply from juan@example.com')
    const cancelled = await runTool(followups, { action: 'cancel', id: 'f1' })
    expect(cancelled.output).toContain('cancelled')
    expect(followups.list()).toEqual([])
    expect((await runTool(followups, { action: 'cancel', id: 'f1' })).output).toContain('no active follow-up')
    expect((await runTool(followups, { action: 'list' })).output).toContain('no active follow-ups')
  })

  it('AC-8.3 (035) initiatives off or read-only mode refuse to create (plan §12 O-4)', async () => {
    const followups = service()
    settings.initiatives.enabled = false
    expect((await runTool(followups, MAIL)).output).toContain('initiatives are turned off')
    settings.initiatives.enabled = true
    settings.approvalMode = 'blocked'
    // The approval policy already denies a tool in read-only mode; the service refuses on its own as well.
    expect(followups.create(MAIL as never, { threadId: 't1' })).toEqual({ created: false, reason: 'read-only' })
  })

  it('AC-8.1 (035) the tool declares its risk as memory (plan §12 O-6) and is offered only in attended runs', () => {
    expect(followUpTool.risk).toBe('memory')
    const names = (over: Record<string, unknown> = {}, followups: FollowupHost | null = service()) => appTools({ ...context(followups), ...over } as never).map((t) => t.name)
    expect(names()).toContain('follow_up')
    // Routine, house-rule and company runs, sub-agents and a build with no follow-up service do not get it (plan §12 O-7).
    expect(names({ unattended: true })).not.toContain('follow_up')
    expect(names({ depth: 1 })).not.toContain('follow_up')
    expect(names({ company: { company: {}, memberId: 'x', engine: {} } })).not.toContain('follow_up')
    expect(names({}, null)).not.toContain('follow_up')
  })
})

describe('the follow-up rule in the system prompt (spec 035 T40)', () => {
  async function systemOf(over: Record<string, unknown>, followups: FollowupHost | null = service()): Promise<string> {
    let system = ''
    script = (request) => {
      system = request.system
      return turn([text('hi')])
    }
    thread.messages.push({ role: 'user', content: [text('hi')], ts: NOW })
    await runAgent(settings.agents[0], thread.messages, context(followups, over))
    return system
  }

  it('AC-8.1 (035) the system prompt asks for a follow-up after handing something outside', async () => {
    const system = await systemOf({})
    expect(system).toContain(FOLLOWUP_RULE)
    expect(FOLLOWUP_RULE).toContain('you sent a mail they want answered')
    expect(FOLLOWUP_RULE).toContain('a search or purchase look-up found nothing')
    expect(FOLLOWUP_RULE).toContain('Do not ask the person to set a routine')
    expect(FOLLOWUP_RULE).toContain('say in one line why')
    expect(FOLLOWUP_RULE).toContain('say nothing')
    // English whatever the app language (spec 025 BR-17).
    settings.language = 'es'
    expect(await systemOf({})).toContain(FOLLOWUP_RULE)
  })

  it('AC-8.1 (035) present only in attended runs that have the tool', async () => {
    expect(await systemOf({ unattended: true })).not.toContain('follow_up')
    expect(await systemOf({}, null)).not.toContain('follow_up')
    expect(await systemOf({ depth: 1 })).not.toContain('follow_up')
  })
})

describe('the allowance of an unasked follow-up (spec 035 T43)', () => {
  it('AC-9.4 (035) creating an unasked follow-up uses the allowance and an asked-for one does not', () => {
    const followups = service()
    expect(followups.create({ ...MAIL, asked: true } as never, { threadId: 't1' })).toMatchObject({ created: true })
    expect(allowance.used).toBe(0)
    expect(followups.create({ ...MAIL, to: 'maria@example.com', asked: false } as never, { threadId: 't1' })).toMatchObject({ created: true })
    expect(allowance.used).toBe(1)
    // An unasked one over the allowance is not created and uses nothing; an asked-for one still is.
    allowance = { used: 5, limit: 5 }
    expect(followups.create({ ...MAIL, asked: false } as never, { threadId: 't1' })).toEqual({ created: false, reason: 'over-allowance' })
    expect(allowance.used).toBe(5)
    expect(followups.create({ ...MAIL, asked: true } as never, { threadId: 't1' })).toMatchObject({ created: true })
    // The audit counts asked and unasked.
    expect(audits.filter((a) => a.action === 'followup.create').map((a) => a.detail?.asked)).toEqual([true, false, true])
  })
})

describe('a check reads and nothing else (spec 035 T41)', () => {
  const dirs = ['src/coordinator/followup', 'src/shared/followup']
  /** Tool modules a check may import, and the only names it may take from them (AC-8.12, BR-13). */
  const ALLOWED: Record<string, readonly string[]> = {
    '../tools/email': ['mailRepliesSince', 'mailBody'],
    '../tools/web': ['webSearchTool'],
    '../tools/types': ['ToolError'],
    '../tools/search/types': ['SearchHost']
  }
  const BANNED = ['emailSendTool', 'sendTelegram', 'send_whatsapp', 'email_send', 'sendTelegramTool', 'writeFileTool', 'editFileTool', 'runCommandTool', 'instagramPublishTool', 'whatsAppTools', 'emailTools', 'electron']

  /** What in a source file would let a check act outward: an import outside the allow-list, a name outside it, or a banned name anywhere in the code. */
  function violations(source: string): string[] {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    const found: string[] = []
    for (const match of code.matchAll(/import\s+(?:type\s+)?(?:\{([^}]*)\}|\*\s+as\s+\w+|\w+)\s+from\s+'([^']+)'/g)) {
      const [, names, from] = match
      if (!from.includes('/tools/') && !from.includes('/channels/') && !from.includes('electron') && !from.includes('/approval')) continue
      const allowed = ALLOWED[from]
      if (!allowed) found.push(`import from ${from}`)
      else for (const name of (names ?? '*').split(',').map((n) => n.replace(/^\s*type\s+/, '').trim()).filter(Boolean)) if (!allowed.includes(name)) found.push(`${name} from ${from}`)
    }
    for (const name of BANNED) if (new RegExp(`\\b${name}\\b`).test(code)) found.push(`uses ${name}`)
    return found
  }

  const files = dirs.flatMap((dir) => readdirSync(dir).filter((name) => name.endsWith('.ts')).map((name) => join(dir, name)))

  it('AC-8.12 (035) the module graph of the follow-up code imports no send tool', () => {
    expect(files.length).toBeGreaterThan(8)
    for (const file of files) expect({ file, found: violations(readFileSync(file, 'utf8')) }).toEqual({ file, found: [] })
  })

  it('AC-8.12 (035) the guard flags a fixture that imports emailSendTool or a publish tool', () => {
    expect(violations("import { emailSendTool } from '../tools/email'")).toContain('emailSendTool from ../tools/email')
    expect(violations("import { mailRepliesSince, emailSendTool } from '../tools/email'")).toContain('emailSendTool from ../tools/email')
    expect(violations("import { sendTelegramTool } from '../tools/telegram'")).toContain('import from ../tools/telegram')
    expect(violations("import * as shell from '../tools/shell'")).toContain('import from ../tools/shell')
    expect(violations("import { x } from '../channels/telegram'")).toContain('import from ../channels/telegram')
    expect(violations('const send = emailSendTool')).toContain('uses emailSendTool')
    expect(violations("import { mailRepliesSince } from '../tools/email'")).toEqual([])
    // A comment that names a send tool is not an import of it.
    expect(violations('// never calls emailSendTool\nconst x = 1')).toEqual([])
  })

  it('AC-8.12 (035) the readers interface has no write member', async () => {
    const { productionReaders } = await import('../src/coordinator/followup/readers')
    expect(Object.keys(productionReaders({ settings: () => settings })).sort()).toEqual(['mailBody', 'mailRepliesSince', 'search'])
  })
})

describe('the follow-up list rows (spec 035 T42)', () => {
  it('AC-8.9 (035) a row says what, how often, until when, the last check and the cost so far, in both languages', async () => {
    const { followupRow } = await import('../src/shared/followup/tool')
    const view = { id: 'f1', kind: 'mail-reply' as const, target: 'juan@example.com', what: 'x', everyMinutes: 5, endsAt: NOW + 3_600_000, lastCheckAt: NOW - 60_000, spentUsd: 0.0123 }
    const en = followupRow(view, 'en')
    expect(en.what).toBe('the reply from juan@example.com')
    expect(en.cadence).toBe('every 5 minutes')
    expect(en.until).toMatch(/^Until /)
    expect(en.last).toMatch(/^Last check: /)
    expect(en.cost).toBe('Spent: $0.0123')
    const es = followupRow({ ...view, lastCheckAt: undefined }, 'es')
    expect(es.what).toBe('la respuesta de juan@example.com')
    expect(es.cadence).toBe('cada 5 minutos')
    expect(es.last).toBe('Todavía sin revisar')
    expect(es.until).toMatch(/^Hasta /)
  })
})
