// The browser of a Do run (spec 057 AC-6.12, AC-6.17 to AC-6.27): the third kind of run, decided by pure functions.
import { canKeepLogins, type SavedEntry, siteKey, SSO_PROVIDERS } from '../browser/logins'
import type { BuildFacts } from '../browser/settings'
import { refusesText } from '../browser/typing'

export const BROWSER_ACTION_TOOLS = ['browser_click', 'browser_type', 'browser_press', 'browser_select', 'browser_submit', 'browser_upload'] as const

/** AC-6.17, BR-16: a per-run elevation. In a Do run each of the six action tools asks like `publish`; no tool's declared risk changes. */
export function effectiveRisk<R extends string>(kind: 'do' | 'other', tool: string, declared: R): R | 'publish' {
  return kind === 'do' && (BROWSER_ACTION_TOOLS as readonly string[]).includes(tool) ? 'publish' : declared
}

const ACT_VALUE_MAX = 200

export interface DoActCard {
  origin: string
  pageTitle: string
  control: string
  /** For typing: masked when it looks secret, cut at 200 characters. */
  value?: string
  /** The page is signed in with a saved login (AC-6.26). */
  signedIn: boolean
  /** Allow and Deny only: «Always allow» never applies to a Do step (AC-6.17). */
  buttons: ['allow', 'deny']
}

/** The host of an origin; an origin that is empty or not a URL is shown as it came, so a card never throws. */
export function hostOfOrigin(origin: string): string {
  try {
    return new URL(origin).hostname || origin
  } catch {
    return origin
  }
}

/** AC-6.17: what the person reads on the card of one acting call of a Do run. */
export function doActCard(call: { origin: string; pageTitle: string; control: string; value?: string; signedIn: boolean }, held: readonly string[]): DoActCard {
  const value = call.value === undefined ? undefined : refusesText(call.value, held) ? '••••••' : call.value.length > ACT_VALUE_MAX ? `${call.value.slice(0, ACT_VALUE_MAX)}…` : call.value
  return { origin: call.origin, pageTitle: call.pageTitle, control: call.control, ...(value !== undefined ? { value } : {}), signedIn: call.signedIn, buttons: ['allow', 'deny'] }
}

/** AC-6.22: in the shared persistent session a Do run must not reach a saved site the person did not flag for it: those hosts are closed to it. */
export function doClosedHosts(saved: readonly SavedEntry[]): string[] {
  return saved.filter((entry) => entry.forRecommended !== true).flatMap((entry) => (entry.provider ? (SSO_PROVIDERS.find((p) => p.provider === entry.provider)?.hosts ?? []) : [siteKey(entry.host)]))
}

/** Whether a Do run gets the persistent session at all: «Keep logins» on, a build that encrypts, and at least one saved site flagged for it. */
export function doUsesPersistent(saved: readonly SavedEntry[], build: BuildFacts, keepLogins: boolean): boolean {
  return keepLogins && canKeepLogins(build) && saved.some((entry) => entry.forRecommended === true)
}
