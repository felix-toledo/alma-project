// What the browser window's bar shows (spec 036 AC-2.1, AC-4.9): main pushes it, the bar only draws it.
import type { Language } from '../i18n/language'
import type { KeepQuestion } from './logins'

export interface BrowserBarState {
  /** The current address, read-only. */
  address: string
  /** A `browser.status.*` dictionary key and its parameters. */
  status: { key: string; params?: Record<string, string> }
  language: Language
  /** A call is running: Stop is live. */
  busy: boolean
  /** The card of AC-4.9: the site and its category (`bank`, `health`, `mail`). */
  entry?: { host: string; category: string }
  /** Spec 037: the person has the browser; the reason may be empty (AC-3.4). */
  handoff?: { reason: string }
  /** Spec 037 AC-4.3, AC-4.7: the keep-login card. */
  keep?: KeepQuestion
  /** «Take control» is offered (an attended run with the actions on). */
  canTakeControl?: boolean
}

/** What the bar's preload exposes to the bar page, and nothing else. */
export interface BrowserBarApi {
  state(): Promise<BrowserBarState>
  onState(listener: (state: BrowserBarState) => void): () => void
  stop(): void
  answerEntry(allow: boolean): void
  takeControl(): void
  giveBack(): void
  answerKeep(keep: boolean): void
}
