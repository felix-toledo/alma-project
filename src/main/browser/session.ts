// What a page may and may not do in Alma's browser (spec 036 group 3): the rules over a `SessionLike`, so a test can fake Electron's session.
// No `electron` import here; engine.ts hands the real session and the page's web contents to these functions.
import { classifyResponse } from '../../shared/browser/url'
import { decideRequest, type RequestFacts } from '../../shared/browser/request'
import type { BrowserNote } from '../../shared/browser/reply'
import type { Language } from '../../shared/i18n/language'
import type { Refusal } from './manager'

type Handler = (...args: any[]) => any

/** The part of Electron's `Session` the rules touch. */
export interface SessionLike {
  setPermissionRequestHandler(h: Handler): void
  setPermissionCheckHandler(h: Handler): void
  setDevicePermissionHandler(h: Handler): void
  on(event: string, h: Handler): void
  webRequest: { onBeforeRequest(h: Handler): void; onHeadersReceived(h: Handler): void }
  setUserAgent(ua: string, acceptLanguages?: string): void
}

/** The part of Electron's `WebContents` the rules touch. */
export interface ContentsLike {
  on(event: string, h: Handler): void
  setWindowOpenHandler(h: Handler): void
}

export interface SessionDeps {
  rules(): { blocked: string[]; allowed: string[]; entered: ReadonlySet<string> }
  resolve(host: string): Promise<string[]>
  userAgent: string
  language: Language
  note(kind: BrowserNote): void
  /** A request the filter cancelled, with its reason and host. */
  refused(reason: Refusal, host: string): void
  /** The top-level answer is a file, not a page (AC-1.11). */
  file(): void
  /** True only while `browser_submit` clicks: the one top-level navigation that may send data (037 AC-2.5). */
  submitting?(): boolean
  /** An attended run with the actions on keeps a download (037 AC-5.1): `take` reads it, judges it and saves or drops it. */
  download?: { on(): boolean; take(item: unknown): void }
}

/** Pages run sandboxed with context isolation, no Node and no preload (AC-3.9). */
export const PAGE_WEB_PREFERENCES = { sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } as const

/** The name of a session of its own: never `persist:` (nothing is kept, AC-3.1), so never the default session nor the Instagram partition (AC-3.2). */
/** The persistent browser session of 037: its own name, never the default session's nor Instagram's (BR-6). */
export const PERSISTENT_PARTITION = 'persist:alma-browser-logins'

export function ownPartition(name: string): string {
  if (!name || name.startsWith('persist:')) throw new TypeError('The browser needs an in-memory partition of its own')
  return name
}

const header = (headers: Record<string, string[] | string> | undefined, name: string): string | undefined => {
  const hit = Object.entries(headers ?? {}).find(([key]) => key.toLowerCase() === name)?.[1]
  return Array.isArray(hit) ? hit[0] : hit
}
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase()
  } catch {
    return ''
  }
}

export function configureSession(session: SessionLike, deps: SessionDeps): void {
  session.setPermissionRequestHandler((_contents: unknown, _permission: string, callback: (granted: boolean) => void) => callback(false))
  session.setPermissionCheckHandler(() => false)
  session.setDevicePermissionHandler(() => false)
  session.setUserAgent(deps.userAgent, deps.language === 'es' ? 'es-ES,es' : 'en-US,en')
  // Nothing is written to disk and the next result says so (AC-3.4).
  session.on('will-download', (event: { preventDefault(): void }, item: { cancel(): void }) => {
    if (deps.download?.on()) return deps.download.take(item)
    event.preventDefault()
    item.cancel()
    deps.note('download')
  })
  for (const chooser of ['select-hid-device', 'select-serial-port', 'select-usb-device', 'select-bluetooth-device']) {
    session.on(chooser, (event: { preventDefault(): void }, _details: unknown, callback: () => void) => {
      event.preventDefault()
      callback()
      deps.note('chooser')
    })
  }
  // One rule for every request of every frame (AC-4.1 to AC-4.3, AC-3.5 to AC-3.7).
  session.webRequest.onBeforeRequest((details: { url: string; method: string; resourceType: string }, callback: (response: { cancel?: boolean }) => void) => {
    const isTopLevel = details.resourceType === 'mainFrame'
    // The form `browser_submit` sends is the one data navigation the person approved; every other rule still applies to it.
    const facts: RequestFacts = { url: details.url, method: isTopLevel && deps.submitting?.() ? 'GET' : details.method, resourceType: details.resourceType, isTopLevel }
    decideRequest(facts, deps.rules(), deps.resolve).then(
      (verdict) => {
        if (verdict.allow) return callback({})
        // A report that fails (the window is gone) must never leave the request hanging.
        try {
          deps.refused(verdict.reason, hostOf(details.url))
        } finally {
          callback({ cancel: true })
        }
      },
      () => callback({ cancel: true })
    )
  })
  session.webRequest.onHeadersReceived((details: { resourceType: string; statusCode?: number; responseHeaders?: Record<string, string[] | string> }, callback: (response: { cancel?: boolean }) => void) => {
    // A redirect has no document: its body type means nothing (Google sends application/binary), and the next hop is judged on its own.
    const redirect = details.statusCode !== undefined && details.statusCode >= 300 && details.statusCode < 400
    if (!redirect && details.resourceType === 'mainFrame' && classifyResponse(header(details.responseHeaders, 'content-type'), header(details.responseHeaders, 'content-disposition')) === 'file') {
      deps.file()
      return callback({ cancel: true })
    }
    callback({})
  })
}

export function configureContents(contents: ContentsLike, deps: { note(kind: BrowserNote): void; openHere(url: string): void }): void {
  // An authentication prompt is cancelled (AC-3.4).
  contents.on('login', (event: { preventDefault(): void }, _info: unknown, callback: () => void) => {
    event.preventDefault()
    callback()
    deps.note('auth')
  })
  // `beforeunload` is dismissed without letting the page hold the browser (AC-3.4); alert, confirm and prompt are dismissed by the engine through the debugger.
  contents.on('will-prevent-unload', (event: { preventDefault(): void }) => {
    event.preventDefault()
    deps.note('dialog')
  })
  // Only a web address is ever navigated to; another program is never opened (AC-3.5).
  contents.on('will-navigate', (event: { preventDefault(): void; url: string }) => {
    if (!/^https?:/i.test(event.url)) {
      event.preventDefault()
      deps.note('protocol')
    }
  })
  // No window is created (AC-3.6): an http address loads in this browser after the checks of the request filter.
  contents.setWindowOpenHandler((details: { url: string }) => {
    if (/^https?:/i.test(details.url)) deps.openHere(details.url)
    return { action: 'deny' }
  })
}
