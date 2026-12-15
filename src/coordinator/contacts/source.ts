// The contacts source (spec 043 group 9): what waits for the owner reaches them through the initiative engine of spec 035 when it
// and this source are on, and through a small direct notice (Q7, Q8) when not. It only tells: nothing here acts outward.
import type { Language } from '../../shared/i18n/language'
import { translate } from '../../shared/i18n/messages'
import type { SpaceKey } from '../../shared/contacts/space'
import { directNotice, floodCandidate, inboxCandidate, requestCandidate } from '../../shared/contacts/source'
import type { Candidate } from '../../shared/initiative/candidate'
import { admitEvent } from '../../shared/initiative/rate'
import type { Settings } from '../../shared/types'

export interface ContactsSourceDeps {
  settings(): Settings
  now(): number
  id(): string
  offer(candidate: Candidate): Promise<void>
  /** A desktop notification (title, body); the batched notice of Q8. */
  notify(title: string, body: string): void
}

export class ContactsSource {
  /** One rate history per kind of item, so a flood is never held back by an inbox item a second earlier (035 AC-2.4 per source and kind). */
  private readonly history = new Map<string, number[]>()
  private lastInboxNotice: number | undefined

  constructor(private readonly deps: ContactsSourceDeps) {}

  /** The engine carries it only with initiatives and this source both on (C1); the card and the list exist either way (BR-13). */
  private viaEngine(): boolean {
    const { initiatives } = this.deps.settings()
    return initiatives.enabled && initiatives.sources.contacts
  }

  private language(): Language {
    return this.deps.settings().language
  }

  /** Something waits in the external inbox of a number. */
  inbox(space: SpaceKey, unread: number): void {
    const now = this.deps.now()
    if (this.viaEngine()) {
      const candidate = inboxCandidate({ space, unread, id: this.deps.id(), now, language: this.language() })
      if (candidate) this.offer(candidate)
      return
    }
    // Q8: at most one batched desktop notice an hour.
    if (!directNotice('inbox', this.lastInboxNotice, now)) return
    this.lastInboxNotice = now
    this.deps.notify(translate(this.language(), 'contacts.inbox.title'), translate(this.language(), 'initiative.contacts.inbox', { count: unread }))
  }

  /** A sender over the rate: a candidate only through the engine; with it off the inbox list is where it shows (the burst is not stored). */
  flood(space: SpaceKey, sender: { key: string; label: string; count: number }): void {
    if (!this.viaEngine()) return
    this.offer(floodCandidate({ space, senderKey: sender.key, sender: sender.label, count: sender.count, id: this.deps.id(), now: this.deps.now(), language: this.language() }))
  }

  /** A request waits (AC-9.1, Q7): through the engine when it is on, otherwise a desktop notice at once. The card exists either way. */
  request(space: SpaceKey, name: string, requestId = this.deps.id()): void {
    const now = this.deps.now()
    if (this.viaEngine()) return this.offer(requestCandidate({ space, requestId, name, id: this.deps.id(), now, language: this.language() }))
    if (directNotice('request', undefined, now)) this.deps.notify(translate(this.language(), 'contacts.inbox.title'), translate(this.language(), 'initiative.contacts.request', { name }))
  }

  private offer(candidate: Candidate): void {
    const admitted = admitEvent(this.history.get(candidate.category) ?? [], candidate.createdAt)
    this.history.set(candidate.category, admitted.history)
    if (admitted.admit) void this.deps.offer(candidate)
  }
}
