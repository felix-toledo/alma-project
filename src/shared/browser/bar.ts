// What the browser panel shows (spec 036 AC-2.1, AC-4.9, spec 055): main pushes it, the panel only draws it.
import type { Language } from '../i18n/language'
import type { Rect } from './dock'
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
  /** `typed`: the person typed this address (spec 055 AC-4.6), so the card says so. */
  entry?: { host: string; category: string; typed?: boolean }
  /** Spec 037: the person has the browser; the reason may be empty (AC-3.4). */
  handoff?: { reason: string }
  /** Spec 037 AC-4.3, AC-4.7: the keep-login card. */
  keep?: KeepQuestion
  /** «Take control» is offered (an attended run with the actions on). */
  canTakeControl?: boolean
  /** Spec 055: the page's history allows going back or forward (never back to the blank document). */
  canBack?: boolean
  canForward?: boolean
  /** A page is loading, started by whoever; with no call of Alma's running it is the person's (Stop loading). */
  loading?: boolean
  /** Why the last typed address was refused, a `browser.dock.*` key; shown under the address box only. */
  addressNote?: { key: string }
}

/** What the main window exposes for the docked panel (spec 055 BR-2): the bar's commands plus the dock's. */
export interface BrowserPanelApi {
  /** `null`: there is no panel. */
  state(): Promise<BrowserBarState | null>
  onState(listener: (state: BrowserBarState | null) => void): () => void
  stop(): void
  close(): void
  takeControl(): void
  giveBack(): void
  answerEntry(allow: boolean): void
  answerKeep(keep: boolean): void
  navigate(address: string): void
  back(): void
  forward(): void
  reload(): void
  stopLoading(): void
  setSlot(slot: Rect | null): void
  focusPage(): void
  onFocusAddress(listener: () => void): () => void
  onFocusChat(listener: () => void): () => void
}
