// The host requests the browser tools send to main (spec 036 plan §3). A request carries an address or a query, never script (BR-2).
export interface BrowserRun {
  threadId: string
  kind: 'attended' | 'unattended'
  origin: 'desktop' | 'telegram' | 'whatsapp' | 'voice' | 'remote'
  /** A Do run of spec 057: the third kind of run. `kind` is `unattended` for every rule that is not about its own tools. */
  do?: boolean
}

export type BrowserHostRequest =
  /** `entry`: the coordinator verified that the person's own text names the host (AC-4.9 a). */
  | { action: 'browser.open'; run: BrowserRun; url: string; maxChars: number; entry?: { host: string } }
  | { action: 'browser.read'; run: BrowserRun; maxChars: number }
  | { action: 'browser.find'; run: BrowserRun; query: string; role?: string; maxChars: number }
  /** The reply `outline` is the base64 JPEG of the visible part, never written to disk. */
  | { action: 'browser.look'; run: BrowserRun }
  | { action: 'browser.scroll'; run: BrowserRun; to: 'up' | 'down' | 'top' | 'bottom'; screens: number }
  | { action: 'browser.close'; run: BrowserRun }

/** Spec 037: what acts on the page. A request names a reference and, at most, text or a label: never script (BR-2). */
export type BrowserActionRequest =
  /** `snapshotId`: the card of a Do run's step (057 AC-6.17); main sends nothing to a page that is no longer the one shown. */
  | { action: 'browser.click'; run: BrowserRun; ref: string; snapshotId?: string }
  /** `lastResort`: the coordinator found that the person insisted (AC-3.13); main still refuses a site entered under 036's exception. */
  | { action: 'browser.type'; run: BrowserRun; ref: string; text: string; replace?: boolean; lastResort?: boolean; snapshotId?: string }
  | { action: 'browser.press'; run: BrowserRun; key: string; snapshotId?: string }
  | { action: 'browser.select'; run: BrowserRun; ref: string; label: string; snapshotId?: string }
  /** What the card of a Do run's acting call shows (057 AC-6.17): the page, the control and its role; nothing is sent to the page. `press` acts on the focused control. */
  | { action: 'browser.act.snapshot'; run: BrowserRun; act: 'click' | 'type' | 'press' | 'select'; ref?: string }
  /** Returns when the person gives the browser back, or on timeout. */
  | { action: 'browser.handoff'; run: BrowserRun; reason: string }
  /** Reply: `secret: { requestId, origin }`; main registers the sink of 054 and types the value itself. */
  | { action: 'browser.secret.begin'; run: BrowserRun; ref: string; label: string }
  | { action: 'browser.submit.snapshot'; run: BrowserRun; ref: string }
  | { action: 'browser.submit'; run: BrowserRun; ref: string; snapshotId: string }
  | { action: 'browser.upload.snapshot'; run: BrowserRun; ref: string; file: { attachmentId?: string; path?: string; workspace?: string } }
  | { action: 'browser.upload'; run: BrowserRun; ref: string; snapshotId: string }
  /** Sent by the coordinator's `privacy.erase` case (022, AC-4.8): clears the persistent session, the saved list and the «Always allow» list. */
  | { action: 'browser.session.erase' }
  /** The browser window's state, for the owner's Telegram turn (AC-1.10). */
  | { action: 'browser.window' }
  /** A Do run's approval is waiting or was settled (057 AC-6.20): the idle timer pauses and resumes. */
  | { action: 'browser.approval'; threadId: string; pending: boolean }

export type AnyBrowserRequest = BrowserHostRequest | BrowserActionRequest
