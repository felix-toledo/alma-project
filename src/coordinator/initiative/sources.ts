// Event sources (spec 035 AC-2.4): a finished routine and a house notice become candidates at once, each rate limited
// on its own (Q5). The notices the desktop already shows are unchanged: `desktopAlreadyNotified` stops a second one (plan §12 O-9).
import { createHash } from 'node:crypto'
import type { Language } from '../../shared/i18n/language'
import { translate } from '../../shared/i18n/messages'
import type { NotableItem } from '../../shared/dream/output'
import type { Candidate } from '../../shared/initiative/candidate'
import { candidateOf, isNotableLevel, MAIL_CHECK_MS, type MailHeader, mailCheckDue } from '../../shared/initiative/heartbeat'
import type { FocusState } from '../../shared/initiative/quiet'
import { admitEvent } from '../../shared/initiative/rate'
import type { InitiativeSource } from '../../shared/initiative/settings'
import { mailCheckPlan, pruneMarkers } from '../../shared/mail/background'
import type { MailView, ResolvedAccount } from '../../shared/mail/view'
import type { Settings } from '../../shared/types'

type MailMarker = { lastOkAt?: number; blockedBy?: 'login' | 'offline' }
import type { InitiativeStore } from './store'

export interface InitiativeSourcesDeps {
  offer(candidate: Candidate): Promise<void>
  settings(): Settings
  now(): Date
  id(): string
}

export class InitiativeSources {
  private history = new Map<InitiativeSource, number[]>()

  constructor(private readonly deps: InitiativeSourcesDeps) {}

  /** A task routine finished: `body` is what the legacy notice shows. */
  routineFinished(event: { routineId: string; name: string; threadId: string; body: string }): void {
    this.emit('routines', 'routine-finished', event.threadId, event.body, (language) => translate(language, 'initiative.reason.routine', { name: event.name }))
  }

  houseNotice(event: { title: string; body: string }): void {
    // The key is a digest: the sent log keeps keys, never the words of a notice (AC-7.2).
    const key = createHash('sha256').update(event.title).digest('hex').slice(0, 12)
    this.emit('house', 'house-notice', `house:${key}`, `${event.title}\n${event.body}`, (language) => translate(language, 'initiative.reason.house'))
  }

  /** What the dream found worth interrupting for (spec 035 AC-9.2); only items at or above the code's threshold are offered. */
  dreamNotable(items: readonly NotableItem[]): void {
    const settings = this.deps.settings()
    if (!settings.initiatives.enabled) return
    const now = this.deps.now().getTime()
    for (const item of items) {
      if (!isNotableLevel(item.level)) continue
      // The key is a digest, as for the house: the sent log keeps keys, never the words (AC-7.2).
      const itemKey = `dream:${createHash('sha256').update(item.text).digest('hex').slice(0, 12)}`
      void this.deps.offer(candidateOf({ itemKey, category: 'conversation', text: item.text, why: item.why, notable: { level: item.level, reason: item.why } }, { id: this.deps.id(), now, source: 'dream' }))
    }
  }

  private emit(source: InitiativeSource, category: string, itemKey: string, text: string, reason: (language: Language) => string): void {
    const settings = this.deps.settings()
    // Off means nothing is produced and none of the rate quota is used (AC-1.1, AC-1.2).
    if (!settings.initiatives.enabled || !settings.initiatives.sources[source]) return
    const now = this.deps.now().getTime()
    const admitted = admitEvent(this.history.get(source) ?? [], now)
    this.history.set(source, admitted.history)
    if (!admitted.admit) return
    void this.deps.offer({
      id: this.deps.id(),
      source,
      kind: 'initiative',
      itemKey,
      category,
      text,
      why: reason(settings.language),
      desktopAlreadyNotified: true,
      createdAt: now
    })
  }
}

export interface MailSourceDeps {
  settings(): Settings
  now(): Date
  focus(): FocusState
  /** The person's accounts; only the complete ones are read (spec 049 BR-4). */
  view(): MailView
  online(): Promise<boolean>
  /** Headers only: sender, subject, date (AC-2.7), of one account. */
  list(account: ResolvedAccount, since: number): Promise<MailHeader[]>
  store: InitiativeStore
  log(line: string): void
}

export type MailBlock = 'no-account' | 'login' | 'offline'

/** The mail source (spec 035 AC-2.7): every 3 hours inside active hours, own switch, off by default. */
export class MailSource {
  private held: MailHeader[] = []
  private blocked: MailBlock | undefined

  constructor(private readonly deps: MailSourceDeps) {}

  /** Never rejects. A source that is off is never read (AC-1.2). */
  async tick(): Promise<void> {
    try {
      const { store } = this.deps
      const now = this.deps.now()
      if (!mailCheckDue({ now, lastCheckAt: store.state.mail.lastCheckAt, settings: this.deps.settings().initiatives, focus: this.deps.focus() }).due) return
      const view = this.deps.view()
      const old = store.state.mail
      // The marker of the single old mailbox belongs to the account it became: the default one.
      const markers: Record<string, MailMarker> = Object.keys(old.accounts).length || old.lastOkAt === undefined || !view.defaultId ? old.accounts : { [view.defaultId]: { lastOkAt: old.lastOkAt } }
      const plan = mailCheckPlan(view, markers, now.getTime(), MAIL_CHECK_MS)
      if (!plan.length) return void (this.blocked = 'no-account')
      if (!(await this.deps.online())) return void (this.blocked = 'offline')
      const accounts: Record<string, MailMarker> = pruneMarkers(markers, view)
      const byId = new Map(view.accounts.map((a) => [a.id, a]))
      let failed: MailBlock | undefined
      let listed = 0
      // One account failing never stops the others (BR-10); it keeps its marker so the next check asks from the same point.
      for (const { accountId, since } of plan) {
        const account = byId.get(accountId) as ResolvedAccount
        try {
          const found = await this.deps.list(account, since)
          // ponytail: at most the 100 newest are kept for the next pass; the pass cuts the snapshot anyway.
          this.held = [...this.held, ...found.map((h) => ({ ...h, account: account.label }))].slice(-100)
          accounts[accountId] = { lastOkAt: now.getTime() }
          listed++
        } catch (error) {
          const block: MailBlock = (error as { text?: { key?: string } }).text?.key === 'tool.email.authRejected' ? 'login' : 'offline'
          failed = failed === 'login' ? 'login' : block
          const previous: number = since
          accounts[accountId] = { lastOkAt: previous, blockedBy: block }
          // Ids and counters only: no address, label or error text (spec 049 AC-5.6).
          this.deps.log(`[initiative] the mail check failed for an account: ${block} (${accountId})`)
        }
      }
      this.blocked = failed
      // An attempt counts as a check: a failed account is tried again in 3 hours, not at every tick.
      store.update((s) => ({ ...s, mail: { lastCheckAt: now.getTime(), ...(listed ? { lastOkAt: now.getTime() } : old.lastOkAt !== undefined ? { lastOkAt: old.lastOkAt } : {}), accounts } }))
    } catch (error) {
      this.deps.log(`[initiative] the mail source failed: ${error instanceof Error ? error.name : 'error'}`)
    }
  }

  /** What arrived and the heartbeat has not read yet. */
  headers(): MailHeader[] {
    const config = this.deps.settings().initiatives
    return config.enabled && config.sources.mail ? this.held : []
  }

  /** A pass read them. */
  consumed(): void {
    this.held = []
  }

  status(): { lastCheckAt?: number; blockedBy?: MailBlock } {
    const config = this.deps.settings().initiatives
    if (!config.enabled || !config.sources.mail) return {}
    const { lastCheckAt } = this.deps.store.state.mail
    return { ...(lastCheckAt !== undefined ? { lastCheckAt } : {}), ...(this.blocked ? { blockedBy: this.blocked } : {}) }
  }
}
