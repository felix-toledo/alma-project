// Follow-ups (spec 035 group 8): its own store and its own tick, not a routine. A check is plain code against two read-only readers; the model is called only when something changed, only to judge, with no tools (BR-14, BR-13).
import type { AuditEvent } from '../../shared/audit'
import { plainlyAsks } from '../../shared/followup/asked'
import { newUrls, repliesFrom } from '../../shared/followup/compare'
import { type FollowupRecord, FollowupRecordSchema } from '../../shared/followup/model'
import { decideAfterJudgment, decideCreate, type EndReason, isCheckDue, isExpired, judgmentBudget } from '../../shared/followup/rules'
import { type CreateResult, type FollowupCreateInput, type FollowupHost, type FollowupView, viewOf } from '../../shared/followup/tool'
import { dayKey } from '../../shared/initiative/candidate'
import { followupAccount } from '../../shared/mail/background'
import { accountForRead } from '../../shared/mail/choose'
import type { MailView } from '../../shared/mail/view'
import type { Settings } from '../../shared/types'
import { estimateJudgment, type Judge, type JudgeInput, judgeChange } from './judge'
import type { FollowupReaders } from './readers'
import type { FollowupStore } from './store'

/** What the person is told: a found result, or why it stopped (AC-8.6, AC-8.7). */
export type FollowupOutcome = { kind: 'found'; summary: string } | { kind: 'ended'; reason: 'expired' | 'cannot' | 'capped' }

/** URLs remembered per web look-up, newest kept: a URL is new once (plan §11 R-1). */
const SEEN_KEEP = 200
/** One check (read and judgment) gets this long: a hung mailbox must not stall the other follow-ups. */
const CHECK_TIMEOUT_MS = 120_000
/** Judgments in a row that threw before the follow-up is given up. */
const MAX_JUDGE_FAILURES = 3

export interface FollowupServiceDeps {
  store: FollowupStore
  settings(): Settings
  now(): Date
  readers: FollowupReaders
  /** The person's mail accounts: a mail follow-up reads the one that sent the mail (spec 049). */
  mail(): MailView
  /** The economy model for judgments; null when none has a key. */
  judge(): Judge | null
  /** Tells the person through the initiative engine's policy (spec 035 AC-8.15). */
  tell(record: FollowupRecord, outcome: FollowupOutcome): Promise<void>
  /** Ids, kinds, counters and outcomes only (AC-8.14). */
  audit(event: AuditEvent): void
  log(line: string): void
  id(): string
  /** The day's pool of things Alma starts on its own, shared with notable messages (AC-9.4). */
  allowance: { read(): { used: number; limit: number }; use(): void }
  /** The `followup.list` live event. */
  broadcast?(items: FollowupView[]): void
  /** Per check, in milliseconds; a test shortens it. */
  checkTimeoutMs?: number
  /** The words of the person's last message in that conversation: `asked` and `urgent` are Alma's claims, believed only when those words plainly ask (AC-10.5). */
  lastUserText?(threadId: string): string | undefined
}

type Read = { kind: 'cannot' } | { kind: 'failed' } | { kind: 'nothing' } | { kind: 'change'; input: JudgeInput; after: FollowupRecord['target'] }

export class FollowupService implements FollowupHost {
  private running = false
  private readonly controllers = new Map<string, AbortController>()

  constructor(protected readonly deps: FollowupServiceDeps) {}

  private get config() {
    return this.deps.settings().initiatives
  }

  private find(id: string): FollowupRecord | undefined {
    return this.deps.store.state.active.find((record) => record.id === id)
  }

  private change(id: string, edit: (record: FollowupRecord) => FollowupRecord): void {
    this.deps.store.update((s) => ({ ...s, active: s.active.map((record) => (record.id === id ? edit(record) : record)) }))
  }

  // ---------------------------------------------------------------------------
  // Spend: shared with the heartbeat's daily cap (Q21)

  spentToday(): number {
    const spend = this.deps.store.state.spend
    return spend && spend.day === dayKey(this.deps.now()) ? spend.usd : 0
  }

  /** The day's judgment spend; the heartbeat's own spend is added here too (plan §11 R-3). */
  recordSpend(usd: number): void {
    const day = dayKey(this.deps.now())
    this.deps.store.update((s) => ({ ...s, spend: { day, usd: (s.spend?.day === day ? s.spend.usd : 0) + usd } }))
  }

  // ---------------------------------------------------------------------------
  // The tick

  /** Every active follow-up that is due, one at a time. With the master switch off they are paused, not deleted (plan §10 G8). Never rejects. */
  async check(): Promise<void> {
    if (this.running || !this.config.enabled) return
    this.running = true
    try {
      for (const { id } of [...this.deps.store.state.active]) {
        const record = this.find(id)
        if (!record) continue
        const now = this.deps.now().getTime()
        if (isExpired(record, now)) await this.end(record, 'expired')
        else if (isCheckDue(record, now)) await this.checkOne(record)
      }
    } catch (error) {
      this.deps.log(`[followup] the tick failed: ${error instanceof Error ? error.name : 'error'}`)
    } finally {
      this.running = false
    }
  }

  /** A presence `resume`: what slept through checks gets exactly one, because a check records its own time (AC-8.11). */
  resumed(): Promise<void> {
    return this.check()
  }

  private async checkOne(record: FollowupRecord): Promise<void> {
    const controller = new AbortController()
    this.controllers.set(record.id, controller)
    const at = this.deps.now().getTime()
    const timeout = AbortSignal.timeout(this.deps.checkTimeoutMs ?? CHECK_TIMEOUT_MS)
    const signal = AbortSignal.any([controller.signal, timeout])
    try {
      const reading = this.read(record, signal)
      // A read that never answers (a mailbox with no timeout of its own) is cut here; its late result, or error, is ignored.
      reading.catch(() => {})
      const found = await Promise.race([reading, new Promise<never>((_, reject) => timeout.addEventListener('abort', () => reject(timeout.reason), { once: true }))])
      // Cancelled while reading: nothing is kept and nobody is told (AC-8.9).
      if (!this.find(record.id)) return
      // The account that sent the mail is gone or incomplete: it ends, with no other account tried (spec 049 AC-5.5).
      if (found.kind === 'cannot') return await this.end(record, 'cannot')
      if (found.kind === 'failed') {
        // Counts no check, but the cadence goes on: a mailbox or a search that is down is not asked every tick.
        this.change(record.id, (r) => ({ ...r, lastCheckAt: at }))
        return
      }
      if (found.kind === 'nothing') {
        this.change(record.id, (r) => ({ ...r, checks: r.checks + 1, lastCheckAt: at }))
        this.audit('followup.check', record, 'nochange')
        return
      }
      await this.judge(record, found.input, found.after, at, signal)
    } catch (error) {
      if (!controller.signal.aborted) {
        // The error kind only: what the person wrote or a page said never reaches the log (AC-8.14).
        this.deps.log(`[followup] a check failed: ${error instanceof Error ? error.name : 'error'}`)
        if (this.find(record.id)) this.change(record.id, (r) => ({ ...r, lastCheckAt: at }))
      }
    } finally {
      this.controllers.delete(record.id)
    }
  }

  /** The cheap test (AC-8.4): code only. `after` is the target once the change has been judged. */
  private async read(record: FollowupRecord, signal: AbortSignal): Promise<Read> {
    const { target } = record
    if ('to' in target) {
      const account = followupAccount(this.deps.mail(), target.accountId)
      if (!account.ok) return { kind: 'cannot' }
      const replies = repliesFrom(await this.deps.readers.mailRepliesSince(account.value, target.to, target.sentAt), target)
      if (!replies.length) return { kind: 'nothing' }
      const newest = replies.reduce((a, b) => (b.date > a.date ? b : a))
      const body = await this.deps.readers.mailBody(account.value, newest.uid)
      // A reply judged not-yet must not be judged again: only a newer one is a change.
      return { kind: 'change', input: { kind: record.kind, request: record.request, doneWhen: record.doneWhen, content: body }, after: { ...target, sentAt: newest.date } }
    }
    const result = await this.deps.readers.search(target.query, this.deps.settings().language, signal)
    // Every engine resting is not "no change" (AC-8.8).
    if (result.outcome === 'blocked') return { kind: 'failed' }
    const fresh = newUrls(target.seenUrls, result.urls)
    if (!fresh.length) return { kind: 'nothing' }
    const after = { ...target, seenUrls: [...target.seenUrls, ...fresh].slice(-SEEN_KEEP) }
    return { kind: 'change', input: { kind: record.kind, request: record.request, doneWhen: record.doneWhen, content: `New links: ${fresh.join(', ')}\n${result.text}` }, after }
  }

  /** One bounded judgment, no tools. A cap that would be crossed ends it as `capped` and the call is not made (AC-8.10). */
  private async judge(record: FollowupRecord, input: JudgeInput, after: FollowupRecord['target'], at: number, signal: AbortSignal): Promise<void> {
    const judge = this.deps.judge()
    // No key, or read-only mode (which stops the model calls of the engine): the change stays unseen and is judged when that changes.
    if (!judge || this.deps.settings().approvalMode === 'blocked') {
      this.deps.log(judge ? '[followup] read-only: no judgment' : '[followup] no model to judge with')
      this.change(record.id, (r) => ({ ...r, lastCheckAt: at }))
      return
    }
    const estimate = estimateJudgment(judge.row, input)
    const budget = judgmentBudget(record, estimate, this.spentToday(), this.config.heartbeatCapUsd)
    if (budget === 'own-cap') {
      await this.end(record, 'capped')
      return
    }
    if (budget === 'day-cap') {
      // The day's shared pool is spent, not this follow-up's own: it waits (the change stays unseen) until the day rolls over or its life ends.
      this.change(record.id, (r) => ({ ...r, lastCheckAt: at }))
      return
    }
    let result: Awaited<ReturnType<typeof judgeChange>>
    try {
      result = await judgeChange(judge, input, signal, at)
    } catch (error) {
      // Cancelled meanwhile: nothing is kept. Otherwise the call may have been billed, so the estimate is recorded, and a few failures in a row end it.
      if (!this.find(record.id)) throw error
      this.recordSpend(estimate)
      const failures = (record.failures ?? 0) + 1
      this.deps.log(`[followup] a judgment failed: ${error instanceof Error ? error.name : 'error'}`)
      const failed: FollowupRecord = { ...record, spentUsd: record.spentUsd + estimate, failures, lastCheckAt: at }
      if (failures >= MAX_JUDGE_FAILURES) await this.end(failed, 'cannot')
      else this.change(record.id, () => failed)
      return
    }
    const { judgment, usd } = result
    this.recordSpend(usd)
    if (!this.find(record.id)) return
    const judged: FollowupRecord = { ...record, ...(record.failures ? { failures: 0 } : {}), target: after, checks: record.checks + 1, judgments: record.judgments + 1, spentUsd: record.spentUsd + usd, lastCheckAt: at }
    const decision = decideAfterJudgment(judged, judgment, at, this.config.followupLimits)
    this.audit('followup.judgment', record, decision.keep ? judgment.kind : decision.reason, { costUsd: Number(usd.toFixed(6)) })
    if (decision.keep) this.change(record.id, () => decision.record)
    else await this.end(judged, decision.reason, judgment.kind === 'done' ? judgment.summary : undefined)
  }

  /** Removes it, keeps its id, kind, reason and counters, and tells the person once (AC-8.6, AC-8.7). */
  private async end(record: FollowupRecord, reason: EndReason, summary?: string): Promise<void> {
    const at = this.deps.now().getTime()
    this.deps.store.update((s) => ({
      ...s,
      active: s.active.filter((r) => r.id !== record.id),
      ended: [...s.ended, { id: record.id, kind: record.kind, reason, at, checks: record.checks, judgments: record.judgments, spentUsd: record.spentUsd }]
    }))
    this.audit('followup.end', record, reason, { costUsd: Number(record.spentUsd.toFixed(6)) })
    this.publish()
    if (reason === 'cancelled') return
    const outcome: FollowupOutcome = reason === 'done' ? { kind: 'found', summary: summary ?? '' } : { kind: 'ended', reason }
    try {
      await this.deps.tell(record, outcome)
    } catch (error) {
      this.deps.log(`[followup] could not tell the person: ${error instanceof Error ? error.name : 'error'}`)
    }
  }

  private audit(action: string, record: FollowupRecord, outcome: string, extra: Record<string, number> = {}): void {
    this.deps.audit({ action, actor: 'system', target: record.kind, outcome: 'ok', detail: { id: record.id, outcome, checks: record.checks, judgments: record.judgments, ...extra } })
  }

  // ---------------------------------------------------------------------------
  // The person's side

  list(): FollowupView[] {
    const { language } = this.deps.settings()
    return this.deps.store.state.active.map((record) => viewOf(record, language))
  }

  /** AC-8.2, AC-8.3, AC-9.4, AC-9.6: validated, inside the limits, and counted against the allowance only when Alma started it on its own. */
  create(input: FollowupCreateInput, at: { threadId: string; channel?: string }): CreateResult {
    const { language, approvalMode } = this.deps.settings()
    const config = this.config
    // Master switch off stops new follow-ups (plan §10 G8); read-only mode stops them as it stops the dream (plan §12 O-4).
    if (!config.enabled) return { created: false, reason: 'off' }
    if (approvalMode === 'blocked') return { created: false, reason: 'read-only' }
    // `asked` and `urgent` are the model's claims: the person's last message plainly asking is the least that backs them, and urgent (a way past quiet hours) needs asked.
    const asked = input.asked && plainlyAsks(this.deps.lastUserText?.(at.threadId))
    const mail = input.kind === 'mail-reply'
    const to = input.to?.trim()
    const query = input.query?.trim()
    if (mail ? !to : !query) return { created: false, reason: 'bad-target' }
    // The account that sent it is recorded by id, so a rename or a new default does not change which mailbox is read (spec 049 BR-1).
    const sender = mail ? (input.account?.trim() ? accountForRead(this.deps.mail(), input.account) : followupAccount(this.deps.mail(), undefined)) : undefined
    if (sender && !sender.ok) return { created: false, reason: 'bad-target' }
    const now = this.deps.now().getTime()
    const decision = decideCreate({
      kind: input.kind,
      everyMinutes: input.every_minutes,
      lifeHours: input.life_hours,
      active: this.deps.store.state.active.length,
      limits: config.followupLimits,
      asked,
      allowance: this.deps.allowance.read()
    })
    if (!decision.create) return { created: false, reason: decision.reason }
    const parsed = FollowupRecordSchema.safeParse({
      id: this.deps.id(),
      kind: input.kind,
      request: input.request,
      doneWhen: input.done_when,
      target: mail ? { to, sentAt: now, accountId: sender?.ok ? sender.value.id : undefined } : { query, seenUrls: [] },
      everyMinutes: decision.everyMinutes,
      createdAt: now,
      endsAt: now + decision.lifeHours * 3_600_000,
      reportTo: { threadId: at.threadId, ...(at.channel ? { channel: at.channel } : {}) },
      urgent: asked && input.urgent === true,
      asked,
      checks: 0,
      judgments: 0,
      spentUsd: 0,
      capUsd: config.followupCapUsd
    })
    if (!parsed.success) return { created: false, reason: 'bad-target' }
    if (!asked) this.deps.allowance.use()
    this.deps.store.update((s) => ({ ...s, active: [...s.active, parsed.data] }))
    this.deps.audit({ action: 'followup.create', actor: 'agent', target: input.kind, outcome: 'ok', detail: { id: parsed.data.id, asked, everyMinutes: decision.everyMinutes, lifeHours: decision.lifeHours } })
    this.publish()
    return { created: true, view: viewOf(parsed.data, language), clamped: decision.clamped }
  }

  /** Cancelling during a check ends it with no message (AC-8.9). */
  cancel(id: string): boolean {
    const record = this.find(id)
    if (!record) return false
    this.controllers.get(id)?.abort()
    void this.end(record, 'cancelled')
    return true
  }

  clear(): void {
    for (const controller of this.controllers.values()) controller.abort()
    // The day's spend is a cost cap shared with the heartbeat, not history: erasing it would hand out a fresh one.
    const { spend } = this.deps.store.state
    this.deps.store.clear()
    if (spend?.day === dayKey(this.deps.now())) this.deps.store.update((s) => ({ ...s, spend }))
    this.publish()
  }

  private publish(): void {
    this.deps.broadcast?.(this.list())
  }
}
