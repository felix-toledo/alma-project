// The initiative engine (spec 035): takes candidates from sources, asks the one policy where each may go, delivers through
// one strategy per channel, keeps the sent log. It can only tell: it receives no tool list and no send function other
// than the channel strategies (BR-5, AC-7.1).
import { randomUUID } from 'node:crypto'
import type { AuditEvent } from '../../shared/audit'
import { translate } from '../../shared/i18n/messages'
import { dailyAllowance, recordPrompt } from '../../shared/initiative/allowance'
import { type Candidate, CandidateSchema, dayEdge, dayKey, dedupeKey } from '../../shared/initiative/candidate'
import { type Answer, applyAnswer, type CategoryRecord, type ChannelRun, noteDelivered, noteEngaged, reenable } from '../../shared/initiative/feedback'
import { candidateOf, heartbeatDue } from '../../shared/initiative/heartbeat'
import { awayFromDesktop, type DesktopActivity } from '../../shared/initiative/away'
import { inQuietHours } from '../../shared/initiative/quiet'
import { decideDelivery, inAllowancePool, isDesktopBusy, type PolicyInput } from '../../shared/initiative/policy'
import type { FocusState } from '../../shared/initiative/quiet'
import { INITIATIVE_CHANNELS, type InitiativeChannel } from '../../shared/initiative/settings'
import { buildDayGreeting, dayGreetingTexts, foldedBlock, type GreetingItems } from '../../shared/initiative/greeting'
import type { InitiativeStatusView } from '../../shared/initiative/status'
import type { Settings } from '../../shared/types'
import { greetingHello } from '../generated'
import type { PresenceConsumer } from '../presence'
import type { PassOutcome } from './heartbeat'
import type { InitiativeState, InitiativeStore, SentEntry } from './store'

export interface InitiativeChannelStrategy {
  name: InitiativeChannel
  available(): boolean
  /** `threadId` is the conversation the line was written in, when the channel writes one. */
  deliver(candidate: Candidate, why: string): Promise<void | { threadId: string }>
}

export interface InitiativeServiceDeps {
  store: InitiativeStore
  settings(): Settings
  now(): Date
  channels: readonly InitiativeChannelStrategy[]
  /** Windows Focus when a reader exists (plan §12 O-2: production answers `unknown`, so the clock decides). A throw counts as `unknown`. */
  focus(): FocusState
  /** The last idle and lock reading from main (plan §12 O-3), in memory only; `undefined` when there is none. */
  activity?(): DesktopActivity | undefined
  /** Identifiers and outcomes only (AC-7.2). */
  log(line: string): void
  audit(event: AuditEvent): void
  /** A run of the person's own is in progress (Q10). */
  runActive?(): boolean
  /** The heartbeat's model, for the status line (AC-1.4). */
  choice?(): InitiativeStatusView['choice']
  /** The `initiative.status` live event. */
  broadcast?(status: InitiativeStatusView): void
  /** Marks the message of an answered initiative in its conversation. */
  answered?(threadId: string | undefined, id: string, answer: Answer): void
  /** The dream's greeting delivery, which the greeting built by code goes through (spec 035 AC-6.1). */
  dream?: { canFallback(): boolean; fallbackWake(text: string, telegramAfter: Promise<void> | null): Promise<boolean> }
  /** The heartbeat pass and the day's spend of the heartbeat and the follow-up judgments together (spec 035 Q21). */
  heartbeat?: { run(signal: AbortSignal): Promise<PassOutcome>; spentToday(): number }
  /** The mail source (spec 035 AC-2.7): its own 3-hour check, the headers the next pass reads, and its status line. */
  mail?: { tick(): Promise<void>; consumed(): void; status(): InitiativeStatusView['mail'] }
  /** What the day holds, without the folded items. */
  greetingItems?(): Omit<GreetingItems, 'folded'>
  /** Spec 050 AC-5.3: today's events as one line, or null when the source is off or nothing could be read. */
  calendarLine?(): Promise<string | null>
}

const FRESH: CategoryRecord = { notNowStreak: 0, silenced: false }
const IDLE: ChannelRun = { unanswered: 0, paused: false }
/** Plan §10 G6: a desktop prompt resumes the desktop and the phone, a Telegram message resumes Telegram. */
const RESUMES: Record<InitiativeChannel, readonly InitiativeChannel[]> = { desktop: ['desktop', 'phone'], phone: ['desktop', 'phone'], telegram: ['telegram'], whatsapp: ['whatsapp'] }

/** The newest folded items kept; the greeting tells at most a few anyway (plan §10 G4). */
const FOLDED_KEEP = 20
const DAY_MS = 86_400_000
/** What cannot be written again by its source once it was told to no one: a follow-up is gone when it ends, an approval has expired. */
const irreplaceable = (candidate: Candidate): boolean => candidate.kind === 'followup-result' || candidate.kind === 'approval-expired'
/** A held item waits through these: the person or the switches may change back before the day ends. */
const WAITS: ReadonlySet<string> = new Set(['off', 'channel-off', 'paused'])

export class InitiativeService implements PresenceConsumer {
  /** Offers in the air, by dedupe key: a second offer of the same item is its duplicate (AC-3.5). */
  private readonly inFlight = new Set<string>()
  /** The channels an offer in the air is about to use, so a concurrent one sees them in the budget (AC-3.3). */
  private readonly reserved = new Map<string, InitiativeChannel[]>()
  private flushing = false
  /** The pass in the air, so «Borrar mi historial», the master switch and read-only mode can stop it. */
  private controller: AbortController | undefined
  private lastTypingAt: number | undefined
  private passing = false
  /** The last pass could not reach the network (shown in the status, in memory only). */
  private offline = false

  constructor(private readonly deps: InitiativeServiceDeps) {}

  private focus(): FocusState {
    try {
      return this.deps.focus()
    } catch {
      return 'unknown'
    }
  }

  private busy(now: Date): boolean {
    return isDesktopBusy({ runActive: this.deps.runActive?.() ?? false, lastTypingAt: this.lastTypingAt, now: now.getTime() })
  }

  /** The composer's signal (Q10): no text, only the moment. */
  typing(): void {
    this.lastTypingAt = this.deps.now().getTime()
  }

  /** Delivers what was held for the desktop once the person is free, and drops what expired. Never rejects. */
  async tick(): Promise<void> {
    try {
      await this.flushDeferred()
    } catch (error) {
      this.deps.log(`[initiative] the tick failed: ${error instanceof Error ? error.name : 'error'}`)
    }
    await this.deps.mail?.tick()
    await this.heartbeatTick()
  }

  /** One pass when it is due (AC-2.1); what it finds goes through `offer` like any other candidate. Never rejects. */
  private async heartbeatTick(): Promise<void> {
    const { heartbeat } = this.deps
    // A pass in the air is stopped when the person turns initiatives off or goes read-only (it spends money).
    if (this.passing && (!this.config.enabled || this.deps.settings().approvalMode === 'blocked')) this.controller?.abort()
    if (!heartbeat || this.passing) return
    const now = this.deps.now()
    const due = heartbeatDue({ now, lastPassAt: this.deps.store.state.heartbeat.lastPassAt, settings: this.config, focus: this.focus(), personRunActive: this.deps.runActive?.() ?? false, spentTodayUsd: heartbeat.spentToday() })
    if (!due.due) return
    this.passing = true
    try {
      this.controller = new AbortController()
      const outcome = await heartbeat.run(this.controller.signal)
      this.offline = outcome.kind === 'blocked' && outcome.by === 'offline'
      // A blocked pass is not a pass: nothing ran, so the next tick tries again (ponytail: no back-off, the checks before the model call are cheap).
      if (outcome.kind !== 'blocked') {
        // The pass read the mail headers held for it: they are not read twice.
        this.deps.mail?.consumed()
        this.deps.store.update((s) => ({ ...s, heartbeat: { lastPassAt: now.getTime(), silentPasses: s.heartbeat.silentPasses + (outcome.kind === 'silent' ? 1 : 0) } }))
      }
      if (outcome.kind === 'found') {
        for (const found of outcome.candidates) {
          const candidate = CandidateSchema.safeParse(candidateOf(found, { id: randomUUID(), now: now.getTime() }))
          if (candidate.success) await this.offer(candidate.data)
        }
      }
    } catch (error) {
      this.deps.log(`[initiative] the heartbeat failed: ${error instanceof Error ? error.name : 'error'}`)
    } finally {
      this.passing = false
      this.publish()
    }
  }

  /** Held items are decided again when the person is free: quiet hours, silenced categories and the switches may have changed meanwhile. */
  private async flushDeferred(): Promise<void> {
    if (this.flushing || this.deps.store.state.deferred.length === 0) return
    this.flushing = true
    try {
      for (const { candidate, why, day } of [...this.deps.store.state.deferred]) {
        const now = this.deps.now()
        // «Borrar mi historial» may have emptied the list while an earlier one was being delivered.
        if (!this.deps.store.state.deferred.some((d) => d.candidate.id === candidate.id)) continue
        const entry = this.entryOf(candidate, now)
        const expired = candidate.expiresAt !== undefined && now.getTime() > candidate.expiresAt
        // A candidate with no expiry of its own dies at the day edge: its dedupe key is the day's (BR-8, AC-3.5). A result nobody can write again is folded instead.
        if (expired || day !== dayKey(now)) {
          this.release(candidate.id)
          if (!expired && irreplaceable(candidate)) this.fold(candidate, now, entry)
          continue
        }
        const verdict = decideDelivery(this.policyInput(candidate, now, candidate.id))
        const desktop = verdict.outcome === 'deliver' ? verdict.channels.desktop : verdict
        if (desktop === 'defer') continue
        if (desktop !== 'now') {
          const reason = 'skip' in desktop ? desktop.skip : desktop.reason
          // Held through a switch that may come back; folded when only the hour or the budget says no; otherwise gone.
          if (WAITS.has(reason)) continue
          this.release(candidate.id)
          if ('outcome' in desktop && desktop.outcome === 'fold' || reason === 'budget' || reason === 'quiet') this.fold(candidate, now, entry)
          continue
        }
        const reached = await this.send('desktop', candidate, why)
        if (reached) {
          this.reached(entry, ['desktop'], reached.threadId)
          this.release(candidate.id)
        }
      }
    } finally {
      this.flushing = false
    }
  }

  private release(id: string): void {
    this.deps.store.update((s) => ({ ...s, deferred: s.deferred.filter((d) => d.candidate.id !== id) }))
  }

  private entryOf(candidate: Candidate, now: Date): SentEntry {
    return { id: candidate.id, source: candidate.source, itemKey: candidate.itemKey, category: candidate.category, kind: candidate.kind, day: dayKey(now), at: now.getTime(), channels: [] }
  }

  /** Into the next greeting, with its words (the only place the state keeps them). The newest 20 are kept; a heartbeat item is not told after the day that follows (plan §12). */
  private fold(candidate: Candidate, now: Date, entry: SentEntry): void {
    const expiresAt = candidate.expiresAt ?? (candidate.source === 'heartbeat' ? dayEdge(now) + DAY_MS : undefined)
    const item = { id: candidate.id, text: candidate.text, why: candidate.why, ...(expiresAt !== undefined ? { expiresAt } : {}) }
    this.deps.store.update((s) => ({
      ...s,
      sent: s.sent.some((e) => e.id === entry.id) ? s.sent : [...s.sent, entry],
      folded: [...s.folded.filter((f) => f.expiresAt === undefined || now.getTime() <= f.expiresAt), item].slice(-FOLDED_KEEP)
    }))
  }

  /** «Borrar mi historial»: the state file goes and nothing held back is delivered afterwards. */
  clear(): void {
    // The day's allowance is a cost cap, not history: erasing it would hand out a fresh one (plan §12).
    const { allowance } = this.deps.store.state
    this.controller?.abort()
    this.deps.store.clear()
    if (allowance?.day === dayKey(this.deps.now())) this.deps.store.update((s) => ({ ...s, allowance }))
    this.publish()
  }

  /** One channel's delivery; a failing one is logged by name and error kind, never text (AC-7.2). */
  private async send(channel: InitiativeChannel, candidate: Candidate, why: string): Promise<{ threadId?: string } | null> {
    try {
      const result = await this.strategy(channel)?.deliver(candidate, why)
      return result ? { threadId: result.threadId } : {}
    } catch (error) {
      this.deps.log(`[initiative] the ${channel} delivery failed: ${error instanceof Error ? error.name : 'error'}`)
      return null
    }
  }

  /** Records what reached a channel. An entry not written yet is written now, and only when something reached (AC-3.5). */
  private reached(entry: SentEntry, channels: InitiativeChannel[], threadId?: string): void {
    this.deps.store.update((s) => ({
      ...s,
      // Only what the engine starts on its own can go unanswered; results and approvals are replies (AC-4.6).
      runs: this.delivered(s.runs, entry.kind === 'initiative' || entry.kind === 'notable' ? channels : []),
      sent: s.sent.some((e) => e.id === entry.id)
        ? s.sent.map((e) => (e.id === entry.id ? { ...e, channels: [...new Set([...e.channels, ...channels])], ...(threadId && !e.threadId ? { threadId } : {}) } : e))
        : channels.length
          ? [...s.sent, { ...entry, channels, ...(threadId ? { threadId } : {}) }]
          : s.sent
    }))
  }

  // ---------------------------------------------------------------------------
  // 034's consumer: the greeting without a dream (spec 035 AC-6.1)

  enabled(): boolean {
    return this.config.enabled
  }

  /** Only when the dream cannot deliver one: its greeting is written, delivered or being caught up (R-7). */
  canUse(): boolean {
    return this.config.enabled && (this.deps.dream?.canFallback() ?? false)
  }

  /** A wake signal of 034. Never throws. */
  wake(): void {
    void this.greet(null)
  }

  /** A catch-up dream a wake signal waited for ended with no greeting. */
  onNoGreeting(telegramAfter: Promise<void> | null): void {
    void this.greet(telegramAfter)
  }

  /** The greeting built by code: no model, the day's items and what was folded; the dream's delivery does the rest. Never throws. */
  async greet(telegramAfter: Promise<void> | null): Promise<void> {
    try {
      const { dream } = this.deps
      if (!this.config.enabled || !dream?.canFallback()) return
      const now = this.deps.now()
      const { language } = this.deps.settings()
      const calendar = (await this.deps.calendarLine?.().catch(() => null)) ?? undefined
      const items: GreetingItems = { reminders: [], routines: [], approvals: 0, companyTasks: [], ...this.deps.greetingItems?.(), ...(calendar ? { calendar } : {}), folded: this.liveFolded(now) }
      const text = buildDayGreeting(items, dayGreetingTexts(language, greetingHello(language, now)), now)
      // What was folded is told once: only a greeting that was delivered uses it up (AC-3.3).
      if (await dream.fallbackWake(text, telegramAfter)) this.deps.store.update((s) => ({ ...s, folded: [] }))
    } catch (error) {
      this.deps.log(`[initiative] the greeting failed: ${error instanceof Error ? error.name : 'error'}`)
    }
  }

  /** The block the dream's own greeting gets after its text, which is not rewritten; taken once. */
  greetingExtras(): string | null {
    if (!this.config.enabled) return null
    const folded = this.liveFolded(this.deps.now())
    if (this.deps.store.state.folded.length) this.deps.store.update((s) => ({ ...s, folded: [] }))
    return foldedBlock(folded, dayGreetingTexts(this.deps.settings().language, '').folded)
  }

  /** Folded items still worth telling: one past its own expiry is dropped (plan §10 G4). */
  private liveFolded(now: Date): { text: string; why: string }[] {
    return this.deps.store.state.folded.filter((item) => item.expiresAt === undefined || now.getTime() <= item.expiresAt)
  }

  private get config() {
    return this.deps.settings().initiatives
  }

  private strategy(name: InitiativeChannel): InitiativeChannelStrategy | undefined {
    return this.deps.channels.find((channel) => channel.name === name)
  }

  /** The only entry for sources. Never throws. */
  async offer(candidate: Candidate): Promise<void> {
    try {
      await this.decide(candidate)
    } catch (error) {
      this.deps.log(`[initiative] could not handle a candidate: ${error instanceof Error ? error.name : 'error'}`)
    }
  }

  /** `own`: the id of a held candidate being decided again, which must not count against itself. */
  private policyInput(candidate: Candidate, now: Date, own?: string): PolicyInput {
    const { store, settings } = this.deps
    const state = store.state
    const config = settings().initiatives
    // A channel that is off is not even asked whether it is available (AC-1.2).
    const open = (name: InitiativeChannel): boolean => config.channels[name] && (this.strategy(name)?.available() ?? false)
    return {
      candidate,
      now,
      settings: config,
      focus: this.focus(),
      desktop: { busy: this.busy(now), away: awayFromDesktop(this.deps.activity?.(), now.getTime()) },
      phoneAvailable: open('phone'),
      whatsappAvailable: open('whatsapp'),
      telegramBound: open('telegram'),
      counts: this.counts(state, now, own),
      // A notable item already took its place in the pool when it was first decided.
      allowance: ((pool) => (own && inAllowancePool(candidate.kind) ? { ...pool, used: Math.max(0, pool.used - 1) } : pool))(this.allowance(now)),
      sent: own ? state.sent.filter((e) => e.id !== own) : state.sent,
      silenced: new Set(this.silenced(state)),
      pausedChannels: new Set(this.paused(state))
    }
  }

  /** The day's pool of things Alma starts on its own: notable messages and follow-ups it creates unasked (AC-9.4). */
  allowance(now: Date = this.deps.now()): { used: number; limit: number } {
    const { allowance, prompts } = this.deps.store.state
    return { used: allowance?.day === dayKey(now) ? allowance.used : 0, limit: dailyAllowance(prompts, now) }
  }

  /** One thing started on its own (spec 035 AC-9.4). */
  useAllowance(): void {
    const day = dayKey(this.deps.now())
    this.deps.store.update((s) => ({ ...s, allowance: { day, used: (s.allowance?.day === day ? s.allowance.used : 0) + 1 } }))
    this.publish()
  }

  /** Pushes counted today per channel; kind `initiative` only (AC-3.3). What is planned or held for the desktop counts too, so a burst of offers cannot overrun the budget. */
  private counts(state: InitiativeState, now: Date, own?: string): Record<InitiativeChannel, number> {
    const today = dayKey(now)
    const planned = [...this.reserved].filter(([id]) => id !== own).flatMap(([, channels]) => channels)
    const waiting = state.deferred.filter(({ candidate, day }) => candidate.kind === 'initiative' && candidate.id !== own && day === today).length
    return Object.fromEntries(
      INITIATIVE_CHANNELS.map((channel) => [
        channel,
        state.sent.filter((e) => e.day === today && e.kind === 'initiative' && e.channels.includes(channel)).length + planned.filter((c) => c === channel).length + (channel === 'desktop' ? waiting : 0)
      ])
    ) as Record<InitiativeChannel, number>
  }

  private silenced = (state: InitiativeState): string[] =>
    Object.entries(state.categories)
      .filter(([, record]) => record.silenced)
      .map(([category]) => category)

  private paused = (state: InitiativeState): InitiativeChannel[] => INITIATIVE_CHANNELS.filter((channel) => state.runs[channel]?.paused)

  status(): InitiativeStatusView {
    const { store, now } = this.deps
    const state = store.state
    const at = now()
    return {
      enabled: this.config.enabled,
      choice: this.deps.choice?.() ?? null,
      heartbeat: { ...state.heartbeat, spentTodayUsd: this.deps.heartbeat?.spentToday() ?? 0, ...this.blockedBy(at) },
      ...(this.config.enabled && this.config.sources.mail && this.deps.mail ? { mail: this.deps.mail.status() } : {}),
      counts: this.counts(state, at),
      budget: this.config.budgetPerChannel,
      allowance: this.allowance(at),
      silenced: this.silenced(state),
      pausedChannels: this.paused(state)
    }
  }

  /** Why no pass runs, for the status line (AC-1.4, AC-2.6). */
  private blockedBy(now: Date): { blockedBy?: InitiativeStatusView['heartbeat']['blockedBy'] } {
    const { heartbeat } = this.deps
    if (!heartbeat || !this.config.enabled || !this.config.sources.heartbeat) return {}
    const settings = this.deps.settings()
    const blockedBy = !this.deps.choice?.()
      ? 'no-key'
      : settings.approvalMode === 'blocked'
        ? 'read-only'
        : this.offline
          ? 'offline'
          : heartbeat.spentToday() >= this.config.heartbeatCapUsd
            ? 'cap'
            : inQuietHours(now, this.config.quietHours, this.focus())
              ? 'quiet'
              : undefined
    return blockedBy ? { blockedBy } : {}
  }

  private publish(): void {
    this.deps.broadcast?.(this.status())
  }

  /** An answer: recorded for its category, and the channel the person answered on is no longer unanswered (AC-4.2 to AC-4.6). Only the first answer to an initiative counts. */
  feedback(id: string, answer: Answer, channel: InitiativeChannel = 'desktop'): boolean {
    const entry = this.deps.store.state.sent.find((e) => e.id === id)
    if (!entry || entry.answer) return false
    this.deps.store.update((s) => ({
      ...s,
      sent: s.sent.map((e) => (e.id === id ? { ...e, answer } : e)),
      categories: { ...s.categories, [entry.category]: applyAnswer(s.categories[entry.category] ?? FRESH, answer) },
      runs: this.engaged(s.runs, channel)
    }))
    this.deps.answered?.(entry.threadId, id, answer)
    this.publish()
    return true
  }

  /** The settings card's "Turn back on" (AC-4.5). */
  reenable(category: string): void {
    this.deps.store.update((s) => ({ ...s, categories: { ...s.categories, [category]: reenable(s.categories[category] ?? FRESH) } }))
    this.publish()
  }

  /** One of the person's own prompts, counted when sent (BR-19, AC-9.4), and the person writing ends "stop on silence" (AC-4.6). Nothing is kept while initiatives are off. */
  personPrompt(channel: InitiativeChannel = 'desktop'): void {
    if (!this.config.enabled) return
    const now = this.deps.now()
    this.deps.store.update((s) => ({ ...s, prompts: recordPrompt(s.prompts, now), runs: this.engaged(s.runs, channel) }))
    this.publish()
  }

  private engaged(runs: InitiativeState['runs'], channel: InitiativeChannel): InitiativeState['runs'] {
    return { ...runs, ...Object.fromEntries(RESUMES[channel].map((c) => [c, noteEngaged(runs[c] ?? IDLE)])) }
  }

  /** Something delivered and nobody answered yet, per channel (AC-4.6). */
  private delivered(runs: InitiativeState['runs'], channels: readonly InitiativeChannel[]): InitiativeState['runs'] {
    return { ...runs, ...Object.fromEntries(channels.map((c) => [c, noteDelivered(runs[c] ?? IDLE)])) }
  }

  private async decide(candidate: Candidate): Promise<void> {
    // Off: nothing is read, called or delivered (AC-1.1).
    if (!this.config.enabled) return
    const now = this.deps.now()
    const key = dedupeKey(candidate.source, candidate.itemKey, now)
    // The same item is already being delivered: this one is its duplicate (AC-3.5).
    if (this.inFlight.has(key)) return
    const verdict = decideDelivery(this.policyInput(candidate, now))
    this.deps.audit({
      action: 'initiative.offer',
      actor: 'system',
      target: candidate.source,
      outcome: 'ok',
      detail: { id: candidate.id, kind: candidate.kind, category: candidate.category, verdict: verdict.outcome, ...('reason' in verdict ? { reason: verdict.reason } : {}) }
    })
    if (verdict.outcome === 'drop') return
    const entry = this.entryOf(candidate, now)
    if (verdict.outcome === 'fold') return this.fold(candidate, now, entry)
    const planned = INITIATIVE_CHANNELS.filter((channel) => verdict.channels[channel] === 'now')
    const deferred = verdict.channels.desktop === 'defer'
    const { language } = this.deps.settings()
    const why = candidate.kind === 'notable' ? translate(language, 'initiative.notable.why', { reason: candidate.why }) : translate(language, 'initiative.why', { reason: candidate.why })
    // Set before the first await: a second offer of the same item, or one that wants the budget's last place, sees it (AC-3.3, AC-3.5).
    this.inFlight.add(key)
    this.reserved.set(candidate.id, candidate.kind === 'initiative' ? planned : [])
    try {
      // A held item is written down with its words, so a restart or a failed delivery does not lose it.
      if (deferred) this.deps.store.update((s) => ({ ...s, sent: [...s.sent, entry], deferred: [...s.deferred, { candidate, why, day: dayKey(now) }] }))
      // A notable message is something Alma starts on its own: it uses the day's allowance, not the budget (AC-9.3, AC-9.4).
      if (inAllowancePool(candidate.kind)) this.useAllowance()
      const reached: InitiativeChannel[] = []
      let threadId: string | undefined
      for (const channel of planned) {
        const result = await this.send(channel, candidate, why)
        if (!result) continue
        reached.push(channel)
        threadId ??= result.threadId
      }
      // Nothing delivered and nothing held: a result that cannot be written again is kept for the greeting; anything else leaves no entry, so it can be offered again (AC-3.5).
      if (reached.length === 0 && !deferred && irreplaceable(candidate)) this.fold(candidate, now, entry)
      else this.reached(entry, reached, threadId)
    } finally {
      this.inFlight.delete(key)
      this.reserved.delete(candidate.id)
    }
    this.publish()
  }
}
