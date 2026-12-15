// What the window sees of the external inbox (spec 043 AC-4.1). `text` is for display only: it is never put in a model input.
import type { SpaceKey } from './space'

export type InboxKind = 'unknown' | 'media' | 'cap' | 'contact' | 'failure' | 'quiet'

export interface InboxEntry {
  id: string
  space: SpaceKey
  /** Digits, or the Telegram id: never a push name or a username. */
  label: string
  kind: InboxKind
  at: number
  text?: string
}

export interface InboxView {
  entries: InboxEntry[]
}

import type { RequestState } from './request'

/** What the window shows of an owner request. The summary and the draft are third-party and model words: shown as plain quoted text only. */
export interface OwnerRequestView {
  id: string
  space: SpaceKey
  who: string
  summary: string
  state: RequestState
  reply?: string
  expiresAt: number
}
