// Holds the open requests for input (spec 054): who may answer, the 10-minute clock, first answer wins. The value of a
// secret never comes back through `raise`: it goes to the consumer's sink in main (`hostSupply`).
import * as z from 'zod/v4'
import type { AuditEvent } from '../../shared/audit'
import { canRaise, channelAllowsSecret, choiceIndexOf, INPUT_LIMITS, type InputLabel, type InputOrigin, type InputOutcome, type InputRequestSpec } from '../../shared/input/request'
import type { CoordinatorToParent } from '../../shared/types'
import type { InputPromptPort } from '../tools/types'

export interface MessageRef {
  chatId: number
  messageId: number
}

export interface TelegramPromptPort {
  /** Null: no bound chat or the bot is stopped. */
  send(spec: InputRequestSpec): Promise<MessageRef | null>
  edit(ref: MessageRef, status: 'answeredElsewhere' | 'answered' | 'expired' | 'cancelled'): Promise<void>
  /** False when Telegram refused. */
  deleteReply(ref: MessageRef): Promise<boolean>
  /** After a failed deletion: the person confirms or cancels. */
  askKeep(ref: MessageRef, requestId: string): Promise<'keep' | 'cancel' | 'none'>
}

/** Why a request was refused before anything was shown; `text` is the dictionary line for the person. */
export class InputRefusedError extends Error {
  constructor(
    readonly reason: 'needDesktop' | 'busy' | 'limit',
    readonly text: InputLabel
  ) {
    super(reason)
  }
}

export interface WhatsAppPromptPort {
  /** The numbered options in the owner's self chat. */
  send(spec: InputRequestSpec): Promise<void>
}

export interface InputBrokerDeps {
  now(): number
  after(ms: number, fn: () => void): () => void
  emit(message: CoordinatorToParent): void
  hostSupply(requestId: string, value: string): Promise<'ok' | 'rejected'>
  /** Scalars only: the broker never puts a value, its length or the text in an entry. */
  audit(entry: AuditEvent): void
  telegram: TelegramPromptPort | null
  whatsapp?: WhatsAppPromptPort | null
}

// Strict: a stray property (a value, say) is rejected, so no consumer can hand a secret in through the spec.
const SpecSchema = z.strictObject({
  kind: z.enum(['secret', 'choice', 'value']),
  requestId: z.string().min(1),
  label: z.strictObject({ key: z.string().min(1), params: z.record(z.string(), z.union([z.string(), z.number()])).optional() }),
  destination: z.strictObject({ host: z.string(), slot: z.string().optional() }),
  options: z.array(z.string()).optional()
})

interface Entry {
  spec: InputRequestSpec
  origin: InputOrigin
  surfaces: ('desktop' | 'telegram' | 'whatsapp')[]
  telegramRef: MessageRef | null
  closed: boolean
  /** A reply is being processed: any further text from the chat is dropped, never a turn. */
  staging?: boolean
  closedWith?: 'answeredElsewhere' | 'answered' | 'expired' | 'cancelled'
  /** Resolves when the request closes, so a pending question to the person does not outlive it. */
  done: Promise<void>
  finish(outcome: InputOutcome): void
  stopTimer(): void
  stopListening(): void
}

type Source = 'desktop' | 'telegram' | 'system'

export class InputBroker implements InputPromptPort {
  private open = new Map<string, Entry>()
  /** Requests raised per run (its signal) and destination: nothing is retried silently, and the fourth is refused. */
  private attempts = new WeakMap<AbortSignal, Map<string, number>>()

  constructor(private deps: InputBrokerDeps) {}

  raise(spec: InputRequestSpec, origin: InputOrigin, signal: AbortSignal): Promise<InputOutcome> {
    const parsed = SpecSchema.safeParse(spec)
    if (!parsed.success) return Promise.reject(parsed.error)
    const refusal = this.refuse(spec, origin, signal)
    if (refusal) return Promise.reject(refusal)
    const onTelegram = origin === 'telegram' && this.deps.telegram !== null
    const onWhatsApp = origin === 'whatsapp' && spec.kind === 'choice' && !!this.deps.whatsapp
    return new Promise<InputOutcome>((resolve) => {
      let markDone: () => void = () => {}
      const entry: Entry = {
        spec,
        origin,
        surfaces: onTelegram ? ['desktop', 'telegram'] : onWhatsApp ? ['desktop', 'whatsapp'] : ['desktop'],
        telegramRef: null,
        closed: false,
        done: new Promise<void>((r) => (markDone = r)),
        finish: (outcome) => {
          resolve(outcome)
          markDone()
        },
        stopTimer: () => {},
        stopListening: () => {}
      }
      this.open.set(spec.requestId, entry)
      entry.stopTimer = this.deps.after(INPUT_LIMITS.waitMs, () => this.close(entry, 'expired', 'system'))
      const onAbort = (): void => this.close(entry, 'cancelled', 'system')
      if (signal.aborted) return onAbort()
      signal.addEventListener('abort', onAbort, { once: true })
      entry.stopListening = () => signal.removeEventListener('abort', onAbort)
      this.deps.emit({
        type: 'input.request',
        request: { requestId: spec.requestId, kind: spec.kind, label: spec.label, destination: spec.destination, options: spec.options, telegramToo: onTelegram }
      })
      if (onTelegram) void this.sendToTelegram(entry)
      if (onWhatsApp) void this.deps.whatsapp?.send(spec).catch(() => {})
    })
  }

  private refuse(spec: InputRequestSpec, origin: InputOrigin, signal: AbortSignal): InputRefusedError | null {
    const destination = `${spec.destination.host}|${spec.destination.slot ?? ''}`
    const counts = this.attempts.get(signal) ?? new Map<string, number>()
    let refusal: InputRefusedError | null = null
    if (spec.kind === 'secret' && !channelAllowsSecret(origin)) refusal = new InputRefusedError('needDesktop', { key: 'input.needDesktop' })
    else {
      const verdict = canRaise({ openInChat: this.open.size > 0, attemptsForDestination: counts.get(destination) ?? 0 })
      if (!verdict.ok) refusal = verdict.reason === 'busy' ? new InputRefusedError('busy', { key: 'input.busy' }) : new InputRefusedError('limit', { key: 'input.limit', params: { limit: INPUT_LIMITS.perDestination } })
    }
    if (refusal) this.record(spec, origin, 'refused')
    else {
      counts.set(destination, (counts.get(destination) ?? 0) + 1)
      this.attempts.set(signal, counts)
    }
    return refusal
  }

  private record(spec: InputRequestSpec, origin: InputOrigin, outcome: InputOutcome | 'refused'): void {
    if (spec.kind !== 'secret') return
    this.deps.audit({
      action: 'input.secret',
      actor: 'agent',
      target: spec.destination.host,
      outcome: outcome === 'refused' ? 'denied' : 'ok',
      detail: { channel: origin, outcome, host: spec.destination.host, slot: spec.destination.slot ?? null }
    })
  }

  private async sendToTelegram(entry: Entry): Promise<void> {
    const ref = await this.deps.telegram!.send(entry.spec).catch(() => null)
    entry.telegramRef = ref
    // closed while the message was on its way: it still has to say so
    if (entry.closed && ref) void this.editTelegram(entry, entry.closedWith ?? 'cancelled')
  }

  /** The desktop answered (the value, if any, went window -> main and never came here). */
  answerFromDesktop(requestId: string, outcome: 'given' | 'cancelled'): void {
    const entry = this.open.get(requestId)
    if (entry) this.close(entry, outcome, 'desktop')
  }

  /** A button of a `choice` request: the consumer's sink gets the option text and nothing else. */
  async answerChoice(requestId: string, index: number): Promise<void> {
    const entry = this.open.get(requestId)
    const option = entry?.spec.kind === 'choice' ? entry.spec.options?.[index] : undefined
    if (!entry || entry.closed || option === undefined) return
    const result = await this.deps.hostSupply(requestId, option).catch((): 'rejected' => 'rejected')
    this.close(entry, result === 'ok' ? 'given' : 'cancelled', 'telegram')
  }

  /** The owner's text in the self chat: exactly one of the printed numbers answers the open choice; anything else is ordinary. */
  async offerWhatsAppText(text: string): Promise<'consumed' | 'ordinary'> {
    const entry = [...this.open.values()].find((e) => e.surfaces.includes('whatsapp') && !e.closed)
    const index = entry ? choiceIndexOf(entry.spec.options ?? [], text) : null
    if (!entry || index === null) return 'ordinary'
    await this.answerChoice(entry.spec.requestId, index)
    return 'consumed'
  }

  cancelFromTelegram(requestId: string): void {
    const entry = this.open.get(requestId)
    if (entry) this.close(entry, 'cancelled', 'telegram')
  }

  /** The owner's next text in the bound chat. 'consumed' means it must not reach the model. */
  async offerTelegramText(_chatId: number, ref: MessageRef, text: string): Promise<'consumed' | 'ordinary'> {
    const telegram = this.deps.telegram
    const entry = [...this.open.values()].find((e) => e.surfaces.includes('telegram') && e.spec.kind === 'secret')
    if (!telegram || !entry || entry.closed) return 'ordinary'
    if (entry.staging) return 'consumed'
    entry.staging = true
    if (!(await telegram.deleteReply(ref).catch(() => false))) {
      const answer = await Promise.race([telegram.askKeep(ref, entry.spec.requestId).catch((): 'none' => 'none'), entry.done.then((): 'none' => 'none')])
      if (answer === 'cancel') this.close(entry, 'cancelled', 'telegram')
      if (answer !== 'keep') return 'consumed'
    }
    if (entry.closed) return 'consumed'
    const result = await this.deps.hostSupply(entry.spec.requestId, text).catch((): 'rejected' => 'rejected')
    this.close(entry, result === 'ok' ? 'given' : 'cancelled', 'telegram')
    return 'consumed'
  }

  /** Telegram stopped, was unbound or changed token: only what is open there is cancelled. */
  closeTelegram(_reason: 'cancelled'): void {
    for (const entry of [...this.open.values()]) if (entry.surfaces.includes('telegram')) this.close(entry, 'cancelled', 'system')
  }

  closeAll(_reason: 'cancelled'): void {
    for (const entry of [...this.open.values()]) this.close(entry, 'cancelled', 'system')
  }

  private close(entry: Entry, outcome: InputOutcome, source: Source): void {
    if (entry.closed) return
    entry.closed = true
    entry.closedWith = outcome === 'given' ? (source === 'desktop' ? 'answeredElsewhere' : 'answered') : outcome
    entry.stopTimer()
    entry.stopListening()
    this.open.delete(entry.spec.requestId)
    this.record(entry.spec, entry.origin, outcome)
    this.deps.emit({ type: 'input.closed', requestId: entry.spec.requestId, why: outcome === 'given' && source === 'telegram' ? 'answeredElsewhere' : outcome })
    if (entry.telegramRef) void this.editTelegram(entry, entry.closedWith)
    entry.finish(outcome)
  }

  private async editTelegram(entry: Entry, status: 'answeredElsewhere' | 'answered' | 'expired' | 'cancelled'): Promise<void> {
    if (entry.telegramRef) await this.deps.telegram?.edit(entry.telegramRef, status).catch(() => {})
  }
}
