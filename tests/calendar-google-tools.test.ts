import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initAudit, readAuditEntries } from '../src/shared/audit'
import { defaultSettings } from '../src/shared/defaults'
import type { Block, LiveEvent, Settings, Thread } from '../src/shared/types'
import type { Provider, ReviewVerdict, TurnRequest, TurnResult } from '../src/coordinator/providers/types'
import { googleServiceHarness, type ServiceHarness } from './support/google-harness'

let script: (request: TurnRequest) => Promise<TurnResult> | TurnResult
const reviewVerdict: ReviewVerdict = { verdict: 'allow', reason: 'ok' }
const fakeProvider: Provider = { id: 'anthropic', streamTurn: async (request) => script(request), review: async () => reviewVerdict, listModels: async () => [] }
vi.mock('../src/coordinator/providers', () => ({ getProvider: () => fakeProvider }))

const { appTools, runAgent } = await import('../src/coordinator/agent')
const { ApprovalBroker } = await import('../src/coordinator/approval')
const { McpManager } = await import('../src/coordinator/mcp')
const { createWritePort } = await import('../src/coordinator/calendar/google/write-port')

const text = (t: string): Block => ({ type: 'text', text: t })
const toolUse = (id: string, name: string, input: unknown): Block => ({ type: 'tool_use', id, name, input })
const turn = (content: Block[]): TurnResult => ({ content, stopReason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', model: 'fake' })
const results = (request: TurnRequest): Extract<Block, { type: 'tool_result' }>[] => (request.messages.at(-1)?.content ?? []).filter((b) => b.type === 'tool_result') as never

let h: ServiceHarness
let settings: Settings
let thread: Thread
let events: LiveEvent[]
let broker: InstanceType<typeof ApprovalBroker>
let dir: string
let decision: 'allow' | 'deny'
let onRequest: () => void

const EVENT = { calendar: 'ana@example.com', title: 'Dentist', start: '2026-03-10T09:00', end: '2026-03-10T10:00', location: 'Clinic' }

function context(over: Record<string, unknown> = {}) {
  const port = createWritePort({
    auth: h.auth,
    api: h.api,
    entries: () => h.settings.list,
    accounts: () => h.settings.google.accounts,
    zone: () => 'Europe/Berlin',
    changed: (entry) => h.service.invalidate(entry.id),
    onNeedsReconnect: (account) => void h.notices.push(account)
  })
  return {
    getSettings: () => ({ ...settings, calendars: h.settings }),
    language: 'en' as const,
    thread,
    scope: { threadId: thread.id },
    signal: new AbortController().signal,
    depth: 0,
    approvals: broker,
    mcp: new McpManager(() => {}),
    host: { request: async () => ({ ok: true, message: '' }) },
    emit: (event: LiveEvent) => events.push(event),
    persist: () => {},
    rememberAlwaysAllow: () => {},
    knowledge: null,
    saveRoutines: () => {},
    sendTelegram: async () => false,
    whatsapp: null,
    calendars: { zone: () => 'Europe/Berlin', eventsBetween: (range: never, opts: never, signal: never) => h.service.eventsBetween(range, opts, signal) },
    calendarsWrite: port,
    ...over
  }
}

function start(userText: string, over: Record<string, unknown> = {}): Promise<string> {
  thread.messages.push({ role: 'user', content: [text(userText)], ts: Date.now() })
  return runAgent(settings.agents.find((a) => a.id === 'general')!, thread.messages, context(over) as never)
}

/** The model calls one tool and then repeats what the tool said. */
const callOnce = (name: string, input: unknown) => {
  script = (request) => (results(request).length === 0 ? turn([toolUse('c1', name, input)]) : turn([text(results(request)[0].content as string)]))
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'alma-gtools-'))
  initAudit(dir, 'coordinator')
  h = googleServiceHarness()
  await h.signIn()
  settings = defaultSettings()
  thread = { id: 't1', title: 'x', agentId: 'general', workspace: dir, createdAt: 0, updatedAt: 0, messages: [], subagents: {}, toolStates: {} }
  events = []
  decision = 'allow'
  onRequest = () => {}
  broker = new ApprovalBroker((event) => {
    events.push(event)
    if (event.type === 'approval.request') {
      onRequest()
      queueMicrotask(() => broker.respond(event.approval.approvalId, decision, 'desktop'))
    }
  })
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const cards = () => events.filter((e) => e.type === 'approval.request') as Extract<LiveEvent, { type: 'approval.request' }>[]

describe('calendar_create_event', () => {
  it('AC-5.1 (053) calendar_create_event shows the card before anything is created', async () => {
    let createdWhenAsked = -1
    onRequest = () => (createdWhenAsked = h.fake.inserted.size)
    callOnce('calendar_create_event', EVENT)
    await start('add the dentist')
    expect(cards()).toHaveLength(1)
    expect(createdWhenAsked).toBe(0)
    expect(cards()[0].approval).toMatchObject({ toolName: 'calendar_create_event', allowAlways: false, preview: { calendar: { action: 'create', calendar: 'ana@example.com', title: 'Dentist' } } })
    expect(cards()[0].approval.preview?.calendar?.rows.map((r) => r.field)).toEqual(['title', 'start', 'end', 'location'])
  })

  it('AC-5.2 (053) allow creates and the next list shows it; deny creates nothing', async () => {
    callOnce('calendar_create_event', EVENT)
    const said = await start('add the dentist')
    expect(said).toMatch(/Created the event \w+ in the calendar ana@example\.com/)
    expect(h.fake.inserted.size).toBe(1)
    const listed = await h.service.eventsBetween({ from: new Date('2026-03-10T00:00:00Z'), to: new Date('2026-03-12T00:00:00Z') })
    expect(listed.events.map((e) => e.title)).toContain('Dentist')
    expect(h.fake.bodies.find((b) => b.includes('Dentist'))).not.toMatch(/attendees|reminders|conferenceData/)
    // denied
    h.fake.inserted.clear()
    h.fake.events.clear()
    decision = 'deny'
    callOnce('calendar_create_event', { ...EVENT, title: 'Other' })
    expect(await start('again')).toMatch(/Rejected by the user/)
    expect(h.fake.inserted.size).toBe(0)
  })

  it('AC-5.3 (053) a read-only target is refused before any card and says which', async () => {
    h.settings = { ...h.settings, list: [...h.settings.list, { id: 'f1', kind: 'ical', label: 'Feed', color: 'neutral', enabled: true, readOnly: true }, { id: 'g2', kind: 'google', label: 'Holidays', color: 'warm', enabled: true, readOnly: true, account: h.settings.google.accounts[0].id, remoteId: 'h' }, { id: 'g3', kind: 'google', label: 'Off', color: 'warm', enabled: false, readOnly: false, account: h.settings.google.accounts[0].id, remoteId: 'o' }] }
    const cases: [string, RegExp][] = [
      ['Feed', /secret-address/],
      ['Holidays', /only lets the person read/],
      ['Off', /switched off/],
      ['Nothing', /not connected/]
    ]
    for (const [calendar, message] of cases) {
      events = []
      callOnce('calendar_create_event', { ...EVENT, calendar })
      expect(await start('add')).toMatch(message)
      expect(cards()).toHaveLength(0)
    }
    expect(h.fake.inserted.size).toBe(0)
    // an account connected read only
    h.settings = { ...h.settings, google: { ...h.settings.google, accounts: [{ ...h.settings.google.accounts[0], access: 'read' }] } }
    callOnce('calendar_create_event', EVENT)
    expect(await start('add')).toMatch(/Reconnect with editing/)
    expect(cards()).toHaveLength(0)
  })

  it('AC-5.5 (053) a malformed call is an error with no card', async () => {
    const bad = [{ ...EVENT, title: '' }, { ...EVENT, end: '2026-03-10T08:00' }, { ...EVENT, start: '2026-02-30T09:00', end: '2026-03-01T09:00' }, { ...EVENT, attendees: [{ email: 'x@y.z' }] }, { calendar: EVENT.calendar, start: EVENT.start, end: EVENT.end }]
    for (const input of bad) {
      callOnce('calendar_create_event', input)
      await start('add')
      expect(thread.toolStates.c1.status).toBe('error')
    }
    expect(cards()).toHaveLength(0)
    expect(h.fake.inserted.size).toBe(0)
  })

  it('AC-5.7 (053) read-only mode denies without asking', async () => {
    settings.approvalMode = 'blocked'
    callOnce('calendar_create_event', EVENT)
    await start('add')
    expect(cards()).toHaveLength(0)
    expect(thread.toolStates.c1.status).toBe('denied')
    expect(h.fake.inserted.size).toBe(0)
  })

  it('AC-5.6 (053) a retry after a lost reply cannot create the event twice (409 returns the existing one)', async () => {
    callOnce('calendar_create_event', EVENT)
    const first = await start('add')
    callOnce('calendar_create_event', EVENT)
    const second = await start('add')
    expect(h.fake.inserted.size).toBe(1)
    expect(first.match(/event (\w+) in/)?.[1]).toBe(second.match(/event (\w+) in/)?.[1])
    expect(h.fake.calls.filter((c) => c.startsWith('POST') && c.includes('/events')).length).toBe(2)
  })

  it('AC-5.6 (053) offline or expired sign-in at allow creates nothing and says which', async () => {
    h.clock.now += 2 * 3600_000
    h.fake.mode.token = 'offline'
    callOnce('calendar_create_event', EVENT)
    expect(await start('add')).toMatch(/could not be reached/)
    h.fake.mode.token = 'invalid_grant'
    callOnce('calendar_create_event', EVENT)
    expect(await start('add')).toMatch(/sign-in expired/)
    expect(h.fake.inserted.size).toBe(0)
    expect(h.notices.length).toBe(1)
  })
})

describe('calendar_update_event and calendar_delete_event', () => {
  const series = { id: 'e1_20260310', recurringEventId: 'e1', summary: 'Standup', location: 'Room 1', start: { dateTime: '2026-03-10T09:00:00+01:00', timeZone: 'Europe/Berlin' }, end: { dateTime: '2026-03-10T09:30:00+01:00' } }
  beforeEach(() => void h.fake.events.set('ana@example.com', [{ ...series }, { id: 'e1', summary: 'Standup', start: series.start, end: series.end }]))

  it('AC-5.4 (053) update and delete read the event first and the card shows it as it is now, scope occurrence by default', async () => {
    callOnce('calendar_update_event', { calendar: 'ana@example.com', eventId: 'e1_20260310@2026-03-10T09:00:00+01:00', title: 'Daily' })
    await start('rename')
    expect(h.fake.calls.some((c) => c.startsWith('GET') && c.endsWith('/events/e1_20260310'))).toBe(true)
    expect(cards()[0].approval.preview?.calendar).toMatchObject({ action: 'update', title: 'Standup', rows: [{ field: 'title', before: 'Standup', after: 'Daily' }], recurring: { scope: 'occurrence' } })
    expect(h.fake.events.get('ana@example.com')?.find((e) => e.id === 'e1_20260310')?.summary).toBe('Daily')
    expect(h.fake.events.get('ana@example.com')?.find((e) => e.id === 'e1')?.summary).toBe('Standup')
    events = []
    callOnce('calendar_delete_event', { calendar: 'ana@example.com', eventId: 'e1_20260310', scope: 'series' })
    await start('delete all')
    expect(cards()[0].approval.preview?.calendar).toMatchObject({ action: 'delete', title: 'Daily', recurring: { scope: 'series' } })
    expect(h.fake.events.get('ana@example.com')?.map((e) => e.id)).toEqual(['e1_20260310'])
    expect(h.fake.calls).toContain('DELETE https://www.googleapis.com/calendar/v3/calendars/ana%40example.com/events/e1')
  })

  it('AC-5.5 (053) an unknown event id, or a move with only one end, is an error with no card', async () => {
    callOnce('calendar_update_event', { calendar: 'ana@example.com', eventId: 'nope', title: 'X' })
    await start('x')
    callOnce('calendar_update_event', { calendar: 'ana@example.com', eventId: 'e1', start: '2026-03-10T10:00' })
    await start('x')
    callOnce('calendar_delete_event', { calendar: 'ana@example.com', eventId: 'nope' })
    await start('x')
    expect(cards()).toHaveLength(0)
  })

  it('AC-5.8 (053) the audit has calendar.create, calendar.update, calendar.delete with calendar and event ids and the outcome, never title, location or attendee', async () => {
    callOnce('calendar_create_event', EVENT)
    await start('add')
    callOnce('calendar_update_event', { calendar: 'ana@example.com', eventId: 'e1_20260310', title: 'SecretTitle', location: 'SecretPlace' })
    await start('rename')
    callOnce('calendar_delete_event', { calendar: 'ana@example.com', eventId: 'e1_20260310' })
    await start('delete')
    const lines = readAuditEntries(dir, (entry) => entry.action.startsWith('calendar.'))
    expect(lines.map((l) => [l.action, l.outcome])).toEqual([['calendar.create', 'ok'], ['calendar.update', 'ok'], ['calendar.delete', 'ok']])
    for (const line of lines) {
      expect(line.detail).toMatchObject({ calendarId: expect.any(String) })
      expect(JSON.stringify(line)).not.toMatch(/Dentist|Clinic|SecretTitle|SecretPlace|attendee/)
    }
    expect(lines[0].detail).toHaveProperty('eventId')
  })
})

describe('who is offered the write tools', () => {
  const names = (over: Record<string, unknown>) => appTools({ ...context(), getSettings: () => ({ ...settings, calendars: h.settings }), ...over } as never).map((t) => t.name).filter((n) => /calendar_(create|update|delete)/.test(n))
  it("AC-5.9 (053) the tools are offered only to the owner's desktop agent", () => {
    expect(names({})).toEqual(['calendar_create_event', 'calendar_update_event', 'calendar_delete_event'])
    for (const channel of ['telegram', 'voice', 'whatsapp', 'remote', 'company']) expect(names({ thread: { ...thread, channel } }), channel).toEqual([])
    expect(names({ company: { company: {}, memberId: 'x', engine: {} } })).toEqual([])
    expect(names({ depth: 1 })).toEqual([])
    expect(names({ unattended: true })).toEqual([])
    expect(names({ ownerTurn: false })).toEqual([])
    expect(names({ calendarsWrite: null })).toEqual([])
    h.settings = { ...h.settings, google: { ...h.settings.google, accounts: [] } }
    expect(names({})).toEqual([])
  })

  it('every write tool is risk publish and previewRequired', async () => {
    const { calendarWriteTools } = await import('../src/coordinator/tools/calendar-write')
    for (const tool of calendarWriteTools) expect([tool.risk, tool.previewRequired]).toEqual(['publish', true])
  })

  it('the read tool receives its port in a run (050 T23 gap)', async () => {
    h.fake.events.set('ana@example.com', [{ id: 'z', summary: 'Visible', start: { dateTime: '2026-03-10T09:00:00+01:00' }, end: { dateTime: '2026-03-10T10:00:00+01:00' } }])
    callOnce('calendar_list_events', { from: '2026-03-10', to: '2026-03-11' })
    expect(await start('what is on')).toMatch(/Visible/)
  })
})
