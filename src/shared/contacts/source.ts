// The contacts source of the initiative engine (spec 043 group 9): candidates built from fixed keys and counts, never from a sender's
// words (AC-9.3). Pure: language, clock and ids are parameters.
import type { Language } from '../i18n/language'
import { translate } from '../i18n/messages'
import type { Candidate } from '../initiative/candidate'
import { REQUEST_LIFE_MS } from './request'
import type { SpaceKey } from './space'

export type ContactsKind = 'contact-request' | 'contact-inbox' | 'contact-flood'

const base = { source: 'contacts', kind: 'contact' } as const

/** AC-9.2: one candidate per number per day while messages wait (the engine's dedupe key carries the day). */
export function inboxCandidate(input: { space: SpaceKey; unread: number; id: string; now: number; language: Language }): Candidate | null {
  if (input.unread <= 0) return null
  return {
    ...base,
    id: input.id,
    itemKey: `inbox:${input.space}`,
    space: input.space,
    category: 'contact-inbox',
    text: translate(input.language, 'initiative.contacts.inbox', { count: input.unread }),
    why: translate(input.language, 'initiative.reason.contactInbox'),
    createdAt: input.now
  }
}

/** AC-9.2: one candidate per sender per day. `sender` is the digits or the Telegram id (what the owner already sees in the inbox), `senderKey` the audit hash. */
export function floodCandidate(input: { space: SpaceKey; senderKey: string; sender: string; count: number; id: string; now: number; language: Language }): Candidate {
  return {
    ...base,
    id: input.id,
    itemKey: `flood:${input.space}:${input.senderKey}`,
    space: input.space,
    category: 'contact-flood',
    text: translate(input.language, 'initiative.contacts.flood', { sender: input.sender, count: input.count }),
    why: translate(input.language, 'initiative.reason.contactFlood'),
    createdAt: input.now
  }
}

/** AC-9.2: an owner request raised by a contact's run. `name` is the one the owner gave the contact; nothing the contact wrote goes in (AC-9.3). */
export function requestCandidate(input: { space: SpaceKey; requestId: string; name: string; id: string; now: number; language: Language }): Candidate {
  return {
    ...base,
    id: input.id,
    itemKey: `request:${input.requestId}`,
    space: input.space,
    category: 'contact-request',
    text: translate(input.language, 'initiative.contacts.request', { name: input.name }),
    why: translate(input.language, 'initiative.reason.contactRequest'),
    createdAt: input.now,
    // The request itself lives 24 hours (AC-3.4): after that it is not worth telling.
    expiresAt: input.now + REQUEST_LIFE_MS
  }
}

export interface ContactsSnapshot {
  spaces: { space: SpaceKey; label: string; waiting: number; requestsPending: number; flooding: { senderKey: string; lastHour: number }[]; pushedToday: string[] }[]
}

/** AC-9.5: counts and ages only; no message text, no name. One line per number. */
export function renderContactsSnapshot(snapshot: ContactsSnapshot): string[] {
  return snapshot.spaces
    .filter((s) => s.waiting > 0 || s.requestsPending > 0 || s.flooding.length > 0)
    .map((s) => {
      const flooding = s.flooding.map((f) => `${f.senderKey}: ${f.lastHour} in the last hour`).join('; ')
      const pushed = s.pushedToday.length ? `; already told today: ${s.pushedToday.join(', ')}` : ''
      return `${s.label}: ${s.waiting} message(s) waiting, ${s.requestsPending} request(s) pending${flooding ? `; flooding: ${flooding}` : ''}${pushed}`
    })
}

export const INBOX_NOTICE_MS = 3_600_000

/** Q7 and Q8 when the engine or the source is off: a request goes at once, the inbox at most one batched desktop notice an hour. */
export function directNotice(kind: 'request' | 'inbox', last: number | undefined, now: number): boolean {
  if (kind === 'request') return true
  return last === undefined || now < last || now - last >= INBOX_NOTICE_MS
}
