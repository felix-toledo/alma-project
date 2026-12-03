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
