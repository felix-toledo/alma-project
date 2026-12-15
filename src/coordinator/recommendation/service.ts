// The recommendation service (spec 057): the chain that turns a heartbeat pass or a completed dream into cards, and, in the Do path, the person's press.
// Generation never starts work: nothing here can run an agent until the person presses Do (AC-6.11).
import type { AuditEvent } from '../../shared/audit'
import { dayKey } from '../../shared/initiative/candidate'
import type { ScheduledItem } from '../../shared/initiative/scheduled'
import { admitAll, expire, sentEntryOf } from '../../shared/recommendation/admit'
import { answerCard, type FeedbackState, removeKindCards } from '../../shared/recommendation/answer'
import { doCallWouldCross } from '../../shared/recommendation/cost'
import { isPassDue } from '../../shared/recommendation/due'
import type { Card, RecommendationOrigin, RecommendationStoreState, SkipReason } from '../../shared/recommendation/model'
import { type PanelView, panelView, resultLineOf } from '../../shared/recommendation/panel'
import { canRun, type RecommendationSettings } from '../../shared/recommendation/settings'
import type { RecommendationInput } from '../../shared/recommendation/snapshot'
import { transition } from '../../shared/recommendation/state'
import { doFirstMessage } from '../../shared/recommendation/task'
import type { Settings } from '../../shared/types'
import type { DreamFinished } from '../dream/service'
import type { PassOutcome } from '../initiative/heartbeat'
import type { RecommendationPassOutcome } from './pass'
import type { RecommendationStore } from './store'

export interface RecommendationServiceDeps {
  store: RecommendationStore
  recommendations(): RecommendationSettings
  settings(): Settings
  now(): Date
  id(): string
  /** The cheap model's cost estimate for one pass, null when no key makes one available. */
  economy(): { estimateUsd: number } | null
  online(): Promise<boolean>
  /** What the pass reads, gathered only when the pass is due: the sources that are off are never touched (AC-1.1). */
  input(origin: RecommendationOrigin, dream?: DreamFinished): Promise<RecommendationInput>
  /** One recommendation pass (`recommendationPass` with its model, reader and recorder). */
  pass(input: RecommendationInput, night?: { spent: number; cap: number }): Promise<RecommendationPassOutcome>
  scheduled(): ScheduledItem[]
  /** The day's spend shared with the heartbeat and the follow-up judgments (035 Q21). */
  spentToday(): number
  /** 035's per-category records, where `recommendation:<kind>` lives. */
  feedback: { get(): FeedbackState; set(next: FeedbackState): void }
  /** 035's sent log. */
  sent: { add(entry: ReturnType<typeof sentEntryOf>): void }
  broadcast(view: PanelView): void
  /** Identifiers, kinds, states, counts, outcomes and costs only (AC-7.2). */
  audit(event: AuditEvent): void
  log(line: string): void
  /** The main agent has a key: a Do run uses it, not the cheap model (Q17). */
  mainHasKey(): boolean
  /** The conversation's title, from the dictionary (recommendation.thread.title). */
  threadTitle(title: string): string
  /** A new conversation with no channel; returns its id. */
  createThread(title: string): string
  /** The one run entry (the same as routines use). */
  startRun(threadId: string, text: string, options: { doRun: { cardId: string } }): { done: Promise<void> }
  /** The main window opens that conversation. */
  openConversation(threadId: string): void
  /** Aborts the run of that conversation. */
  abort(threadId: string): void
  /** The text of the conversation's last assistant message. */
  lastAssistantText(threadId: string): string
  /** An assistant line in a conversation. */
  appendLine(threadId: string, text: string): void
  /** What a Do run says when it reaches a sign-in with nobody there (a dictionary key). */
  needsPersonText(): string
  /** One desktop notification, never Telegram or the phone. */
  notifyDone(title: string, threadId: string): void
}

export class RecommendationService {
  private busy = false
  private readonly taskSpend = new Map<string, number>()
  private openThread: string | null = null

  constructor(private readonly deps: RecommendationServiceDeps) {}

  /** AC-2.1: told by the heartbeat after each pass. Never rejects. */
  onHeartbeat(outcome: PassOutcome): Promise<void> {
    return this.chain('heartbeat', outcome.kind === 'blocked' ? 'blocked' : 'ran')
  }

  /** AC-2.2: told by the dream after it applied its changes. Never rejects. */
  onDream(info: DreamFinished): Promise<void> {
    return this.chain('dream', 'ran', info)
  }

  view(): PanelView {
    this.sweep()
    return panelView(this.deps.store.state, this.deps.recommendations(), this.deps.now())
  }

  /** AC-5.1 to AC-5.3: the person's no. A repeated tap, an unknown card or a state that does not take it changes nothing. */
  answer(id: string, answer: 'dismiss' | 'notNow' | 'never'): void {
    const card = this.deps.store.state.cards.find((c) => c.id === id)
    if (!card) return
    const now = this.deps.now().getTime()
    // `doRunsRunning` only matters for Do, which does not come through here.
    const out = answerCard(card, answer, this.deps.feedback.get(), now, 0)
    if ('refused' in out) return
    this.deps.feedback.set(out.feedback)
    this.deps.store.update((s) => {
      const rest = s.cards.filter((c) => c.id !== id)
      const swept = out.removeKind ? removeKindCards(rest, out.removeKind, now) : { keep: rest, removed: [] }
      return { ...s, cards: swept.keep, history: [...s.history, out.card, ...swept.removed] }
    })
    this.publish()
  }

  /** AC-4.7: a ready card the person has read leaves the panel and stays in the history. */
  markDone(id: string): void {
    const card = this.deps.store.state.cards.find((c) => c.id === id)
    const next = card && transition(card.state, 'done', { doRunsRunning: 0 })
    if (!card || typeof next !== 'string') return
    this.deps.store.update((s) => ({ ...s, cards: s.cards.filter((c) => c.id !== id), history: [...s.history, { ...card, state: next, decidedAt: this.deps.now().getTime() }] }))
    this.publish()
  }

  /**
   * AC-6.1, AC-6.10: the person's press. The one way work starts. Nothing starts and nothing queues when it is refused; the card keeps its state.
   */
  async do(id: string): Promise<{ started: true } | { refused: 'wrong-state' | 'too-many' | 'no-key' | 'offline' | 'failed' }> {
    const check = (): { refused: 'wrong-state' | 'too-many' } | null => {
      const card = this.deps.store.state.cards.find((c) => c.id === id)
      if (!card) return { refused: 'wrong-state' }
      const next = transition(card.state, 'do', { doRunsRunning: this.runningCount() })
      return typeof next === 'string' ? null : next
    }
    const refused = check()
    if (refused) return refused
    if (!this.deps.mainHasKey()) return { refused: 'no-key' }
    if (!(await this.deps.online())) return { refused: 'offline' }
    // A second press during the check above finds the card already running.
    const again = check()
    if (again) return again
    const card = this.deps.store.state.cards.find((c) => c.id === id) as Card
    const now = this.deps.now().getTime()
    const answered = answerCard(card, 'do', this.deps.feedback.get(), now, this.runningCount())
    if ('refused' in answered) return answered
    const threadId = this.deps.createThread(this.deps.threadTitle(card.title))
    let run: { done: Promise<void> }
    try {
      run = this.deps.startRun(threadId, doFirstMessage(card), { doRun: { cardId: id } })
    } catch {
      // The entry refused (a run is already going in that thread): the card says why instead of staying silent.
      this.patch(id, { state: 'failed', decidedAt: now })
      return { refused: 'failed' }
    }
    this.deps.feedback.set(answered.feedback)
    this.patch(id, { state: 'running', threadId, waitingApproval: false })
    this.deps.openConversation(threadId)
    this.deps.audit({ action: 'recommendation.do', actor: 'user', target: id, outcome: 'ok', detail: { kind: card.kind } })
    void run.done.then(
      () => this.ended(id, 'finish'),
      () => this.ended(id, 'fail')
    )
    return { started: true }
  }

  /** AC-6.13: whether a conversation was started by a Do (the card keeps its id until the history prunes it). */
  isDoThread(threadId: string): boolean {
    const { cards, history } = this.deps.store.state
    return [...cards, ...history].some((c) => c.threadId === threadId)
  }

  /** AC-6.9: on start, a run that was in progress cannot have survived the restart (018 AC-2.2); it is interrupted and never resumed by itself. */
  sweepStart(): void {
    const at = this.deps.now().getTime()
    if (!this.deps.store.state.cards.some((c) => c.state === 'running')) return
    this.deps.store.update((s) => ({ ...s, cards: s.cards.map((c) => (c.state === 'running' ? { ...c, state: 'interrupted' as const, waitingApproval: false, decidedAt: at } : c)) }))
    this.publish()
  }

  /**
   * AC-6.27: a Do run that is not open on screen cannot hand the browser over (nobody is there for 10 minutes): it says so, the step ends and the card is ready
   * with that line, so the person can open the chat and press Do again while watching. False: the conversation is open (or no Do), the hand-over goes ahead.
   */
  needsPerson(threadId: string): boolean {
    const card = this.deps.store.state.cards.find((c) => c.state === 'running' && c.threadId === threadId)
    if (!card || !this.isUnattended(threadId)) return false
    const line = this.deps.needsPersonText()
    this.deps.appendLine(threadId, line)
    this.patch(card.id, { state: 'ready', waitingApproval: false, resultLine: resultLineOf(line), decidedAt: this.deps.now().getTime() })
    this.deps.abort(threadId)
    return true
  }

  /** AC-6.6: the person's Stop. The run is aborted at once; its own ending afterwards changes nothing. */
  stop(id: string): boolean {
    const card = this.deps.store.state.cards.find((c) => c.id === id)
    const next = card && transition(card.state, 'stop', { doRunsRunning: 0 })
    if (!card?.threadId || typeof next !== 'string') return false
    this.patch(id, { state: next, waitingApproval: false, decidedAt: this.deps.now().getTime() })
    this.deps.abort(card.threadId)
    return true
  }

  /** AC-6.7: asked before each model call of a Do run; false means "do not make it": the card is capped and the run aborted, its work kept in the conversation. */
  beforeCall(threadId: string, nextUsd: number): boolean {
    const card = this.deps.store.state.cards.find((c) => c.state === 'running' && c.threadId === threadId)
    if (!card) return true
    const settings = this.deps.recommendations()
    const today = this.deps.store.state.spend?.day === dayKey(this.deps.now()) ? this.deps.store.state.spend.doUsd : 0
    const crossed = doCallWouldCross({ spent: this.taskSpend.get(card.id) ?? 0, next: nextUsd, cap: settings.doCapPerTaskUsd }, { spent: today, next: nextUsd, cap: settings.doCapPerDayUsd })
    if (!crossed) return true
    this.patch(card.id, { state: 'capped', waitingApproval: false, decidedAt: this.deps.now().getTime() })
    this.deps.abort(threadId)
    return false
  }

  /** What a Do run's model call cost, to the task and to the day. */
  recordUsage(threadId: string, usd: number): void {
    // A call that finishes after Stop, a cap or a hand-over still cost money: it counts for the day (AC-1.5, AC-6.7).
    const card = this.deps.store.state.cards.find((c) => c.threadId === threadId)
    if (!card) return
    this.taskSpend.set(card.id, (this.taskSpend.get(card.id) ?? 0) + usd)
    this.deps.store.update((s) => ({ ...s, spend: addSpend(s, this.deps.now(), { doUsd: usd }) }))
    this.publish()
  }

  /** The conversation the main window shows now (null: none). */
  setOpenThread(threadId: string | null): void {
    this.openThread = threadId
  }

  /** AC-6.4: a running Do is unattended while its conversation is not open on screen; every other conversation is decided as before. */
  isUnattended(threadId: string): boolean {
    return this.deps.store.state.cards.some((c) => c.state === 'running' && c.threadId === threadId) && this.openThread !== threadId
  }

  private runningCount(): number {
    return this.deps.store.state.cards.filter((c) => c.state === 'running').length
  }

  /** A Do run is going: its approvals route even when initiatives are off (AC-6.4). */
  hasRunning(): boolean {
    return this.deps.store.state.cards.some((c) => c.state === 'running')
  }

  approvalPending(threadId: string): void {
    this.waiting(threadId, true)
  }

  approvalResolved(threadId: string): void {
    this.waiting(threadId, false)
  }

  private waiting(threadId: string, value: boolean): void {
    const card = this.deps.store.state.cards.find((c) => c.state === 'running' && c.threadId === threadId)
    if (card && (card.waitingApproval ?? false) !== value) this.patch(card.id, { waitingApproval: value || undefined })
  }

  private patch(id: string, change: Partial<Card>): void {
    this.deps.store.update((s) => ({ ...s, cards: s.cards.map((c) => (c.id === id ? { ...c, ...change } : c)) }))
    this.publish()
  }

  /** A run ended by itself. A card the person already stopped, or a cap already ended, is not touched again. */
  private ended(id: string, event: 'finish' | 'fail'): void {
    const card = this.deps.store.state.cards.find((c) => c.id === id)
    if (!card) return
    const next = transition(card.state, event, { doRunsRunning: 0 })
    if (typeof next !== 'string') return
    const resultLine = event === 'finish' && card.threadId ? resultLineOf(this.deps.lastAssistantText(card.threadId)) : undefined
    this.patch(id, { state: next, waitingApproval: false, decidedAt: this.deps.now().getTime(), ...(resultLine ? { resultLine } : {}) })
    // One desktop notification (main shows it only while the window is not focused); never Telegram or the phone (AC-6.8).
    if (event === 'finish') this.deps.notifyDone(card.title, card.threadId ?? '')
  }

  private async chain(origin: RecommendationOrigin, upstream: 'ran' | 'blocked', dream?: DreamFinished): Promise<void> {
    const recommendations = this.deps.recommendations()
    const settings = this.deps.settings()
    const up = { initiativesOn: settings.initiatives.enabled, heartbeatSourceOn: settings.initiatives.sources.heartbeat, dreamOn: settings.dream.enabled }
    // Off: nothing is read, called or created; the cards that exist stay (AC-1.1, AC-1.6).
    if (!canRun(recommendations, origin, up) || this.busy) return
    this.busy = true
    try {
      this.sweep()
      const economy = this.deps.economy()
      const now = this.deps.now()
      const state = this.deps.store.state
      const night = dream ? { spent: dream.spentUsd, cap: dream.capUsd } : undefined
      const due = isPassDue({
        settings: recommendations,
        origin,
        upstream,
        cardsRecommended: state.cards.filter((card) => card.state === 'recommended').length,
        spentToday: this.deps.spentToday(),
        capUsd: settings.initiatives.heartbeatCapUsd,
        ...(night ? { nightSpent: night.spent, nightCapUsd: night.cap } : {}),
        estimateUsd: economy?.estimateUsd ?? 0,
        approvalMode: settings.approvalMode,
        hasKey: economy !== null,
        online: economy ? await this.deps.online() : true,
        ...up
      })
      if (!due.due) return this.skip(due.reason)
      const outcome = await this.deps.pass(await this.deps.input(origin, dream), night)
      if (outcome.kind === 'blocked') return this.skip(outcome.by)
      this.admit(outcome, origin, now)
    } catch (error) {
      // The chain is never a reason for the heartbeat or the dream to fail.
      this.deps.log(`[recommendation] a pass failed: ${error instanceof Error ? error.name : 'error'}`)
    } finally {
      this.busy = false
    }
  }

  private admit(outcome: Extract<RecommendationPassOutcome, { kind: 'done' }>, origin: RecommendationOrigin, now: Date): void {
    const state = this.deps.store.state
    const silenced = new Set(Object.entries(this.deps.feedback.get()).flatMap(([key, record]) => (record.silenced ? [key] : [])))
    const { admitted, dropped } = admitAll(outcome.drafts, { live: state.cards, history: state.history, silenced, scheduled: this.deps.scheduled(), origin, now: now.getTime() }, () => this.deps.id())
    this.deps.store.update((s) => ({ ...s, cards: [...s.cards, ...admitted], spend: addSpend(s, now, { generationUsd: outcome.spentUsd }), lastSkip: 'none' }))
    for (const card of admitted) this.deps.sent.add(sentEntryOf(card, now.getTime()))
    this.deps.audit({ action: 'recommendation.admit', actor: 'system', target: origin, outcome: 'ok', detail: { admitted: admitted.length, dropped: dropped.length } })
    this.publish()
  }

  private skip(reason: SkipReason): void {
    // An upstream that did not run says nothing: the last real reason stays on the header.
    if (reason !== 'none') {
      this.deps.store.update((s) => ({ ...s, lastSkip: reason }))
      this.publish()
    }
  }

  /** AC-3.6: an unanswered card past 7 days leaves the panel for the history. */
  private sweep(): void {
    const { keep, expired } = expire(this.deps.store.state.cards, this.deps.now().getTime())
    if (expired.length === 0) return
    this.deps.store.update((s) => ({ ...s, cards: keep, history: [...s.history, ...expired] }))
  }

  private publish(): void {
    this.deps.broadcast(panelView(this.deps.store.state, this.deps.recommendations(), this.deps.now()))
  }
}

/** The day's spend shown in the header; a new day (02:00) starts from zero. */
function addSpend(state: RecommendationStoreState, now: Date, add: { generationUsd?: number; doUsd?: number }): NonNullable<RecommendationStoreState['spend']> {
  const day = dayKey(now)
  const base = state.spend?.day === day ? state.spend : { day, generationUsd: 0, doUsd: 0 }
  return { day, generationUsd: base.generationUsd + (add.generationUsd ?? 0), doUsd: base.doUsd + (add.doUsd ?? 0) }
}
