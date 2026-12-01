// Unattended approvals (spec 035 group 5): a run nobody started in that conversation sends its approval to Telegram, and one nobody answers in 24 hours is denied.
import { translate } from '../../shared/i18n/messages'
import { approvalExpired } from '../../shared/initiative/approval'
import type { Candidate } from '../../shared/initiative/candidate'
import type { LiveEvent, PendingApproval } from '../../shared/types'
import type { InitiativeStore } from './store'

export interface UnattendedApprovalsDeps {
  onEvent(listener: (event: LiveEvent) => void): () => void
  /** A run no person started in that conversation (routine, house rule, company agent). */
  isUnattended(threadId: string): boolean
  /** The master switch and the approvals source are on (plan §12 O-5). */
  enabled(): boolean
  broker: { expire(approvalId: string): boolean; requestedAt(approvalId: string): number | undefined }
  telegram: {
    available(): boolean
    send(approval: PendingApproval): Promise<{ chatId: number; messageId: number } | null>
    /** Replaces a message of an earlier run with the fixed expired line and takes its buttons away. */
    expire(chatId: number, messageId: number): Promise<void>
  }
  store: InitiativeStore
  /** The notice of an expiry goes through the engine's one policy. */
  offer(candidate: Candidate): Promise<void>
  language(): 'es' | 'en'
  now(): number
  id(): string
  log(line: string): void
}

export class UnattendedApprovals {
  /** The unattended approvals waiting in this process. */
  private tracked = new Map<string, { requestedAt: number; tool: string }>()

  constructor(private readonly deps: UnattendedApprovalsDeps) {}

  /** Starts listening to the broker's events; returns the way to stop. */
  watch(): () => void {
    return this.deps.onEvent((event) => {
      if (event.type === 'approval.request') void this.route(event.approval)
      if (event.type === 'approval.resolved') this.forget(event.approvalId)
    })
  }

  private async route(approval: PendingApproval): Promise<void> {
    if (!this.deps.enabled() || !this.deps.isUnattended(approval.threadId)) return
    this.tracked.set(approval.approvalId, { requestedAt: this.deps.broker.requestedAt(approval.approvalId) ?? this.deps.now(), tool: approval.toolName })
    if (!this.deps.telegram.available()) return
    try {
      const sent = await this.deps.telegram.send(approval)
      if (!sent) return
      if (this.tracked.has(approval.approvalId)) this.deps.store.update((s) => ({ ...s, approvals: [...s.approvals, { approvalId: approval.approvalId, ...sent }] }))
      // Answered while the message was going out: nothing to remember, but its buttons are live and the approval is gone.
      else await this.deps.telegram.expire(sent.chatId, sent.messageId)
    } catch {
      // Telegram is down: the approval still expires on its own.
    }
  }

  private forget(approvalId: string): void {
    this.tracked.delete(approvalId)
    if (this.deps.store.state.approvals.some((a) => a.approvalId === approvalId)) this.deps.store.update((s) => ({ ...s, approvals: s.approvals.filter((a) => a.approvalId !== approvalId) }))
  }

  /** Called on boot and every 60 seconds: denies what waited 24 hours (AC-5.2) and fixes the Telegram messages a restart left behind (AC-5.4). Never rejects. */
  async sweep(): Promise<void> {
    try {
      await this.expireDue()
      await this.closeStale()
    } catch (error) {
      this.deps.log(`[initiative] the approvals sweep failed: ${error instanceof Error ? error.name : 'error'}`)
    }
  }

  private async expireDue(): Promise<void> {
    // With the switch off an unattended approval waits as before (plan §12 O-5).
    if (!this.deps.enabled()) return
    const now = this.deps.now()
    for (const [approvalId, { requestedAt, tool }] of [...this.tracked]) {
      if (!approvalExpired({ requestedAt, now, unattended: true })) continue
      this.tracked.delete(approvalId)
      // False when an answer got there first: that one wins and nobody is told of an expiry.
      if (!this.deps.broker.expire(approvalId)) continue
      const language = this.deps.language()
      await this.deps.offer({
        id: this.deps.id(),
        source: 'approvals',
        kind: 'approval-expired',
        itemKey: approvalId,
        category: 'approval-pending',
        text: translate(language, 'approvals.expired.notice', { tool }),
        why: translate(language, 'initiative.reason.approvalExpired'),
        createdAt: now
      })
    }
  }

  /** A message whose approval this process does not hold: the process that sent it is gone, so its approval ended (004 AC-8.7). */
  private async closeStale(): Promise<void> {
    for (const entry of this.deps.store.state.approvals.filter((a) => !this.tracked.has(a.approvalId))) {
      if (!this.deps.telegram.available()) return
      try {
        await this.deps.telegram.expire(entry.chatId, entry.messageId)
      } catch (error) {
        // A message the person deleted: logged by kind, never content, and not tried again.
        this.deps.log(`[initiative] could not edit an expired approval message: ${error instanceof Error ? error.name : 'error'}`)
      }
      this.deps.store.update((s) => ({ ...s, approvals: s.approvals.filter((a) => a.approvalId !== entry.approvalId) }))
    }
  }

  /** «Borrar mi historial»: nothing is tracked or remembered (the store file itself is erased with the engine's). */
  clear(): void {
    this.tracked.clear()
    if (this.deps.store.state.approvals.length) this.deps.store.update((s) => ({ ...s, approvals: [] }))
  }
}
