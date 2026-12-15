// An owner request: something a contact asked for that the contact agent cannot do (spec 043 AC-3.4 to AC-3.6, AC-3.9).
import type { SpaceKey } from './space'

export type RequestState = 'pending' | 'refused' | 'expired' | 'allowed' | 'reply-ready' | 'sent' | 'discarded' | 'failed'

export const REQUEST_LIFE_MS = 86_400_000
/** Ended requests are deleted after this (plan §4). */
export const REQUEST_KEEP_MS = 7 * 86_400_000

export interface OwnerRequest {
  id: string
  space: SpaceKey
  /** Digits or Telegram id of the contact; the display name is read from the list when shown. */
  handle: string
  name: string
  /** The contact agent's one-line summary, up to 500 characters. Written by the contact's run, shown as quoted text. */
  summary: string
  /** What the contact actually wrote, up to 2000 characters, for the owner's agent to read as framed data. */
  words: string
  state: RequestState
  createdAt: number
  /** The owner's agent's drafted answer, never sent until the owner presses send. */
  reply?: string
  told?: boolean
}

export type RequestEvent = 'refuse' | 'expire' | 'allow' | 'ready' | 'send' | 'discard' | 'fail'

const TRANSITIONS: Record<RequestState, Partial<Record<RequestEvent, RequestState>>> = {
  pending: { refuse: 'refused', expire: 'expired', allow: 'allowed' },
  allowed: { ready: 'reply-ready', fail: 'failed' },
  'reply-ready': { send: 'sent', discard: 'discarded' },
  refused: {},
  expired: {},
  sent: {},
  discarded: {},
  failed: {}
}

/** The next state, or null for a move that is not allowed (a refused request cannot be allowed, an allowed one cannot expire). */
export const nextRequestState = (state: RequestState, event: RequestEvent): RequestState | null => TRANSITIONS[state][event] ?? null

/** A clock that went backwards never expires anything. */
export const requestExpired = (createdAt: number, now: number): boolean => now - createdAt >= REQUEST_LIFE_MS

export type BareAnswerTarget = { kind: 'approval' } | { kind: 'request' } | { kind: 'none' } | { kind: 'many' }

/** A bare "yes" or "no" in the owner's WhatsApp self chat decides something only when exactly one thing waits (AC-3.9). */
export function bareAnswerTarget(pending: { approvals: number; requests: number }): BareAnswerTarget {
  const total = pending.approvals + pending.requests
  if (total === 0) return { kind: 'none' }
  if (total > 1) return { kind: 'many' }
  return pending.approvals === 1 ? { kind: 'approval' } : { kind: 'request' }
}
