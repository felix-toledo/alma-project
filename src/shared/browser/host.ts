// The host requests the browser tools send to main (spec 036 plan §3). A request carries an address or a query, never script (BR-2).
export interface BrowserRun {
  threadId: string
  kind: 'attended' | 'unattended'
  origin: 'desktop' | 'telegram' | 'whatsapp' | 'voice' | 'remote'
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
  | { action: 'browser.click'; run: BrowserRun; ref: string }
  /** `lastResort`: the coordinator found that the person insisted (AC-3.13); main still refuses a site entered under 036's exception. */
  | { action: 'browser.type'; run: BrowserRun; ref: string; text: string; replace?: boolean; lastResort?: boolean }
  | { action: 'browser.press'; run: BrowserRun; key: string }
  | { action: 'browser.select'; run: BrowserRun; ref: string; label: string }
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

export type AnyBrowserRequest = BrowserHostRequest | BrowserActionRequest
