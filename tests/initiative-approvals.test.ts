import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ApprovalBroker, authorize, type AuthorizationRequest } from '../src/coordinator/approval'
import { defaultSettings } from '../src/shared/defaults'
import { translate } from '../src/shared/i18n/messages'
import { UnattendedApprovals } from '../src/coordinator/initiative/approvals'
import { InitiativeStore } from '../src/coordinator/initiative/store'
import { type Candidate, CandidateSchema } from '../src/shared/initiative/candidate'
import type { LiveEvent, PendingApproval } from '../src/shared/types'

// Spec 035 group 5 — unattended approvals (plan §6, file A).
const newBroker = (): { broker: ApprovalBroker; events: LiveEvent[] } => {
  const events: LiveEvent[] = []
  return { broker: new ApprovalBroker((event) => events.push(event)), events }
}

const request = (broker: ApprovalBroker): AuthorizationRequest => ({
  settings: { ...defaultSettings(), language: 'en', approvalMode: 'needs-approval' },
  threadId: 't1',
  toolUseId: 'u1',
  toolName: 'shell',
  risk: 'exec',
  input: { command: 'dir' },
  workspace: '',
  taskContext: '',
  autoApprove: [],
  signal: new AbortController().signal,
  broker,
  setState: () => {},
  rememberAlwaysAllow: () => {}
})

describe('the broker can expire (spec 035 T52)', () => {
  it('AC-5.2 (035) expiry denies, tells the model the BR-14 text and notifies once', async () => {
    const { broker, events } = newBroker()
    const run = authorize(request(broker))
    const [pending] = broker.pending()
    expect(broker.expire(pending.approvalId)).toBe(true)
    const result = await run
    expect(result.allowed).toBe(false)
    if (result.allowed) return
    // The card note is the new key; the model's text is the existing denial of 004 BR-14 (plan §10 G12).
    expect(result.note).toBe(translate('en', 'approvals.note.expired'))
    expect(result.denial).toEqual({ key: 'tool.denied.rejectedByYou' })
    expect(events.filter((e) => e.type === 'approval.resolved')).toEqual([{ type: 'approval.resolved', approvalId: pending.approvalId, expired: true }])
    // Once: a second expiry or an answer afterwards does nothing.
    expect(broker.expire(pending.approvalId)).toBe(false)
    broker.respond(pending.approvalId, 'allow', 'desktop')
    expect(events.filter((e) => e.type === 'approval.resolved')).toHaveLength(1)
  })

  it('AC-5.2 (035) an answer at the same moment wins once and the tool is not denied by the expiry', async () => {
    const { broker, events } = newBroker()
    const run = authorize(request(broker))
    const [pending] = broker.pending()
    broker.respond(pending.approvalId, 'allow', 'telegram')
    expect(broker.expire(pending.approvalId)).toBe(false)
    expect(await run).toMatchObject({ allowed: true, via: 'telegram' })
    expect(events.filter((e) => e.type === 'approval.resolved')).toEqual([{ type: 'approval.resolved', approvalId: pending.approvalId }])
  })
})

const approval = (id: string, threadId: string): PendingApproval => ({ approvalId: id, threadId, toolUseId: 'u', toolName: 'shell', input: { command: 'dir' }, flagged: false, allowAlways: true })

const NOW = 1_800_000_000_000
const HOUR = 3_600_000

const rig = (over: { unattended?: (t: string) => boolean; enabled?: boolean; available?: boolean; dir?: string; gate?: Promise<void> } = {}) => {
  let listener: (event: LiveEvent) => void = () => {}
  let now = NOW
  const sent: string[] = []
  const edited: [number, number][] = []
  const offered: Candidate[] = []
  const expired: string[] = []
  const logs: string[] = []
  let telegramUp = over.available ?? true
  const dir = over.dir ?? mkdtempSync(join(tmpdir(), 'alma-approvals-'))
  const store = new InitiativeStore(join(dir, 'initiative-state.json'), (line) => logs.push(line))
  const requested = new Map<string, number>()
  const service = new UnattendedApprovals({
    onEvent: (l) => ((listener = l), () => {}),
    isUnattended: over.unattended ?? ((t) => t === 'routine-thread'),
    enabled: () => over.enabled ?? true,
    broker: { expire: (id) => (expired.push(id), true), requestedAt: (id) => requested.get(id) },
    telegram: {
      available: () => telegramUp,
      send: async (a) => {
        await over.gate
        sent.push(a.approvalId)
        return { chatId: 7, messageId: 70 }
      },
      expire: async (chatId, messageId) => void edited.push([chatId, messageId])
    },
    store,
    offer: async (c) => void offered.push(c),
    language: () => 'en',
    now: () => now,
    id: () => 'n1',
    log: (line) => logs.push(line)
  })
  service.watch()
  const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve))
  return {
    emit: (event: LiveEvent) => listener(event),
    request: async (a: PendingApproval) => {
      requested.set(a.approvalId, now)
      listener({ type: 'approval.request', approval: a })
      await settle()
    },
    sent,
    edited,
    offered,
    expired,
    logs,
    store,
    service,
    dir,
    advance: (ms: number) => (now += ms),
    telegram: (up: boolean) => (telegramUp = up)
  }
}

describe('unattended routing (spec 035 T53)', () => {
  it('AC-5.1 (035) an unattended approval goes to Telegram with the same buttons', async () => {
    const r = rig()
    await r.request(approval('a1', 'routine-thread'))
    expect(r.sent).toEqual(['a1'])
  })

  it('AC-5.3 (035) an approval in a conversation the person is using keeps 004', async () => {
    const r = rig()
    await r.request(approval('a2', 'my-chat'))
    expect(r.sent).toEqual([])
  })

  it('AC-5.1 (035) needs the master switch and the approvals source; Telegram unbound sends nothing', async () => {
    const off = rig({ enabled: false })
    await off.request(approval('a3', 'routine-thread'))
    const unbound = rig({ available: false })
    await unbound.request(approval('a4', 'routine-thread'))
    expect(off.sent).toEqual([])
    expect(unbound.sent).toEqual([])
  })
})

describe('the watcher (spec 035 T54)', () => {
  it('AC-5.2 (035) an unanswered unattended approval expires after the timeout and the person is told once on the desktop and Telegram', async () => {
    const r = rig()
    await r.request(approval('a1', 'routine-thread'))
    r.advance(24 * HOUR - 60_000)
    await r.service.sweep()
    expect(r.expired).toEqual([])
    r.advance(60_000)
    await r.service.sweep()
    await r.service.sweep()
    expect(r.expired).toEqual(['a1'])
    // One notice through the engine's policy (desktop and Telegram are its channels), outside the budget.
    expect(r.offered).toHaveLength(1)
    expect(r.offered[0]).toMatchObject({ source: 'approvals', kind: 'approval-expired', itemKey: 'a1' })
    expect(r.offered[0].text).toContain('shell')
    expect(CandidateSchema.safeParse(r.offered[0]).success).toBe(true)
  })

  it('AC-5.3 (035) an attended approval is never tracked, so it never expires', async () => {
    const r = rig()
    await r.request(approval('a2', 'my-chat'))
    r.advance(100 * HOUR)
    await r.service.sweep()
    expect(r.expired).toEqual([])
  })

  it('AC-5.2 (035) an answered approval is forgotten; Telegram unbound still expires; the switch off pauses expiry', async () => {
    const r = rig({ available: false })
    await r.request(approval('a3', 'routine-thread'))
    await r.request(approval('a4', 'routine-thread'))
    r.emit({ type: 'approval.resolved', approvalId: 'a3' })
    r.advance(25 * HOUR)
    await r.service.sweep()
    expect(r.expired).toEqual(['a4'])
    const off = rig({ enabled: false })
    await off.request(approval('a5', 'routine-thread'))
    off.advance(25 * HOUR)
    await off.service.sweep()
    expect(off.expired).toEqual([])
  })

  it('AC-5.4 (035) an approval answered while its Telegram message was going out gets that message closed, not left with live buttons', async () => {
    let open = (): void => {}
    const r = rig({ gate: new Promise((resolve) => (open = resolve)) })
    await r.request(approval('a8', 'routine-thread'))
    r.emit({ type: 'approval.resolved', approvalId: 'a8' })
    open()
    await new Promise((resolve) => setTimeout(resolve))
    expect(r.edited).toEqual([[7, 70]])
    expect(r.store.state.approvals).toEqual([])
  })

  it('AC-5.2 (035) clear forgets what is tracked and stored', async () => {
    const r = rig()
    await r.request(approval('a6', 'routine-thread'))
    r.service.clear()
    r.advance(25 * HOUR)
    await r.service.sweep()
    expect(r.expired).toEqual([])
    expect(r.store.state.approvals).toEqual([])
  })
})

describe('restart (spec 035 T55)', () => {
  it('AC-5.4 (035) after a restart the Telegram message is edited to expired', async () => {
    const first = rig()
    await first.request(approval('a7', 'routine-thread'))
    // The state holds ids only.
    expect(JSON.stringify(first.store.state.approvals)).toBe('[{"approvalId":"a7","chatId":7,"messageId":70}]')
    // A new process: a fresh store on the same file, nothing live in the broker.
    const second = rig({ dir: first.dir })
    await second.service.sweep()
    expect(second.edited).toEqual([[7, 70]])
    await second.service.sweep()
    expect(second.edited).toHaveLength(1)
    expect(second.store.state.approvals).toEqual([])
  })

  it('AC-5.4 (035) Telegram being down keeps it for later', async () => {
    const first = rig()
    await first.request(approval('a8', 'routine-thread'))
    const second = rig({ dir: first.dir, available: false })
    await second.service.sweep()
    expect(second.edited).toEqual([])
    expect(second.store.state.approvals).toHaveLength(1)
    second.telegram(true)
    await second.service.sweep()
    expect(second.edited).toEqual([[7, 70]])
  })
})
