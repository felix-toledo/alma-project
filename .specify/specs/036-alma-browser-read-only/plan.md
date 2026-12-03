# 036 — Plan

> Amendment, 2026-12-03: the watch window, its bar view, `barUrl` and `barPreload` described below are replaced by the docked browser panel of [055](../055-alma-browser-docked-panel/plan.md) ([ADR 0027](../../../docs/adr/0027-alma-browser-docked-in-the-main-window.md)). The engine, the manager, the shared rules and the tools of this plan are unchanged.

<!-- Written 2026-12-03, after the owner answered every question and the status line was set to `ready` on his word. Contracts and signatures only. Skills loaded for the renderer parts: `console-ui` and `umbra-ui`. Follows ADR 0026 (accepted). Spec 054 is built first only where this plan says so (it is not needed by 036). -->

## 1. Approach
The rules are pure functions in `shared/browser/`: URL checks, site classification, the request decision (with an injected name resolver), the outline built from a plain accessibility-node type, the find filter, the data frame, the entry exception, the limits and who is offered the tools. `main` owns the browser: a manager that holds one browser run (own in-memory session, one view, a debugger, the window and its bar) and talks to an `Engine` interface, so everything except the thin Electron shell is tested with a fake engine; the shell (`engine.ts`) is checked by hand against real pages (the V-checks). The coordinator reaches it only through `Host.request` with six actions and gets JSON replies; its six tools are thin: validate input, check who may use them, call the host, frame page text, map error codes to dictionary keys. This is ADR 0026's option A, generalizing `src/main/instagram.ts` (partition, `webContents.debugger`, real input events).

Rejected: the Chrome DevTools MCP preset and Playwright (ADR 0026); letting the coordinator hold the page (BR-2); one tool per CDP call (the model would choose script, AC-3.8).

## 2. Layers touched
**P** = in `tests/support/remote-protected.json`: nothing here is P. If typecheck shows that a protected file must change, that task stops and goes to the owner (see tasks, rule at the top).

| Layer | Files (new **N** / changed **C**) | Why it lives there |
|---|---|---|
| shared | `src/shared/browser/url.ts` **N**: `checkUrl`, `normalizeBlockedEntry`, `hostMatches`, `browserUserAgent`, `explainLoadError`, `classifyResponse` | pure URL and network facts |
| shared | `src/shared/browser/site-data.ts` **N**: the shipped hosts and the keywords (data, one file) | BR-4: data in one file, a test per entry kind |
| shared | `src/shared/browser/sites.ts` **N**: `classifySite`, `personAskedFor`, `decideEntry` | the site rules and the exception (AC-4.x) |
| shared | `src/shared/browser/request.ts` **N**: `decideRequest` (async, injected resolver) | one rule for every request of every frame (AC-4.1 to AC-4.3, AC-3.5 to AC-3.7) |
| shared | `src/shared/browser/outline.ts` **N**: `buildOutline`, `findInOutline`, `RefTable` | AC-1.3, AC-1.4, AC-1.12, AC-1.13 |
| shared | `src/shared/browser/frame.ts` **N**: `frameBrowserText`, `PAGE_TEXT_SENTENCE`, `PREFER_OTHER_TOOLS_SENTENCE` | AC-5.1, AC-5.2, AC-6.8 |
| shared | `src/shared/browser/settle.ts` **N**: `waitUntilSettled` (injected clock) | AC-1.2 |
| shared | `src/shared/browser/limits.ts` **N**: `BROWSER_LIMITS` | BR-10 |
| shared | `src/shared/browser/offers.ts` **N**: `offersBrowser`, `runKindOf` | who gets the tools (AC-6.x, BR-11) |
| shared | `src/shared/browser/reply.ts` **N**: Zod schemas of the host replies and the error codes | the boundary between `main` and the coordinator |
| shared | `src/shared/browser/hosts-note.ts` **N**: `hostsNote` | AC-6.2 |
| shared | `src/shared/types.ts` **C**: `Settings.browser`, `HostRequest` variants `browser.*`; `src/shared/defaults.ts` **C**; `src/shared/migrate.ts` **C** (files from before this spec get the defaults); `src/shared/settings-registry.ts`, `settings-policy.ts` **C** (041: ordinary and sensitive changes, AC-7.4) | one source for the setting |
| shared | `src/shared/i18n/es/browser.ts`, `en/browser.ts` **N**, registered in `messages.ts`; `settings.tab.browser` in `settings.ts` of both | user-facing text (BR-12) |
| coordinator | `src/coordinator/tools/browser.ts` **N**: six `defineTool` tools; `src/coordinator/tools/types.ts` **C**: `ToolContext.runKind`, `personTexts`, `browserLog`; `src/coordinator/agent.ts` **C**: tools offered through `offersBrowser`, prompt sentences; `src/coordinator/index.ts` **C**: fills the run kind, adds the hosts note at the end of an unattended run | the tools reach `main` only through `Host.request` |
| main | `src/main/browser/manager.ts` **N**: `BrowserManager` (no `electron` import; takes an `Engine`); `src/main/browser/engine.ts` **N**: the Electron shell; `src/main/browser/session.ts` **N**: `configureSession(session: SessionLike, rules)`; `src/main/browser/ax.ts` **N**: CDP accessibility tree → plain nodes; `src/main/browser/window.ts` **N**: the window, the page view and the bar view; `src/main/index.ts` **C**: `handleHostRequest` cases, audit, the `browserbar:*` IPC with its own sender check, close on exit; `src/preload/browser-bar.ts` **N** | the browser lives in `main` (BR-2) |
| renderer | `src/renderer/src/components/BrowserSettings.tsx` **N**; `SettingsDialog.tsx` **C**: tab `browser`; `src/renderer/src/browser-bar/BrowserBar.tsx` **N**: the bar of the browser window (rendered from the same bundle at the route `#browser-bar`); `src/renderer/src/main.tsx` **C**: the route | AC-2.1, AC-7.1 |

No new arrow. `electron` is imported only by `src/main/browser/engine.ts`, `window.ts` and `session.ts`'s caller. The coordinator imports only `shared`.

**UI (console-ui and umbra-ui).** No new component, color, spacing or token. The Settings tab follows the other tabs: `.settings` rows, the switch markup of `ApprovalsTab`/`TelegramTab`, a text input with the existing add button (`.primary`), a list with a remove icon-button (`Icon` Lucide `X`, md 24, stroke 1.75), `.badge` for the reason of a blocked entry, `.small.muted` for hints; glass surfaces come from `.glass` and `plain-app.css`, the colors from `--surface-glass`, `--border-glass`, `--accent-solid`, `--danger`, `--text-secondary`. The bar of the window is a slim glass strip (`.glass`, blur 18) with: the read-only address (`.small.muted`, ellipsis, `.badge` for a blocked or private refusal), the status line (`aria-live="polite"`, `browser.status.*` keys), and the Stop button (`.primary` with `Icon` `Square`). States: default, hover = focus (halo), disabled when nothing runs, loading (`aria-busy` while a call runs). Keyboard: Tab order address → Stop; Esc is Stop through `useBack`. Sounds: `select` on Stop, `error` on a refusal. The entry card of AC-4.9 is the same strip expanded: the site in a `.badge danger`, the line "you asked for this", Allow (`.primary`) and Deny; it traps focus (`FocusScope trap`) because the page must not be reachable while it is open. Reduced motion and mute are inherited. Checked by hand in both languages and both themes (AC-2.1, AC-7.1 are `[manual]`).

## 3. Contracts
Signatures only.

```ts
// shared/browser/limits.ts
export const BROWSER_LIMITS = { pages: 40, loadMs: 30_000, settleMs: 10_000, idleMs: 300_000, outline: 15_000, outlineMin: 1_000, outlineMax: 60_000, screensMin: 1, screensMax: 10 } as const

// shared/browser/url.ts
export type UrlVerdict = { ok: true; url: URL } | { ok: false; reason: 'empty' | 'malformed' | 'scheme' | 'windows-path' }
export function checkUrl(raw: string): UrlVerdict
export function normalizeBlockedEntry(raw: string): { ok: true; host: string } | { ok: false; reason: 'empty' | 'wildcard' | 'spaces' | 'not-a-host' }
export function hostMatches(entry: string, host: string): boolean       // the host and its subdomains, never the parent domain
export function browserUserAgent(appFallback: string, version: string): string   // Chrome-style identification plus the product name «BROWSER»; app and Electron tokens removed
export type LoadFailure = 'offline' | 'dns' | 'certificate' | 'timeout' | 'refused' | 'other'
export function explainLoadError(errorCode: number): LoadFailure
export function classifyResponse(contentType: string | undefined, disposition: string | undefined): 'page' | 'file'

// shared/browser/sites.ts
export type SiteCategory = 'bank' | 'health' | 'mail'
export type SiteVerdict =
  | { blocked: false }
  | { blocked: true; why: { kind: 'private' } | { kind: 'category'; category: SiteCategory; source: 'shipped' | 'keyword' } | { kind: 'own-list' } }
export function classifySite(host: string, config: { blocked: string[]; allowed: string[] }): SiteVerdict   // `allowed` frees keyword-only matches, never the shipped list
export function personAskedFor(host: string, personTexts: string[]): boolean   // the host name appears in a message the person wrote
export function decideEntry(verdict: SiteVerdict, entered: ReadonlySet<string>, run: { kind: 'attended' | 'unattended' }, asked: boolean): 'open' | 'blocked' | 'needs-card'

// shared/browser/request.ts
export interface RequestFacts { url: string; method: string; resourceType: string; isTopLevel: boolean; frameHost?: string }
export type RequestVerdict = { allow: true } | { allow: false; reason: 'private' | 'dns-private' | 'category' | 'own-list' | 'non-get-navigation' | 'scheme' | 'external-protocol' }
export function decideRequest(facts: RequestFacts, rules: { blocked: string[]; allowed: string[]; entered: ReadonlySet<string> }, resolve: (host: string) => Promise<string[]>): Promise<RequestVerdict>

// shared/browser/outline.ts
export interface AxNode { role: string; name: string; hidden: boolean; href?: string; children: AxNode[]; value?: never }  // no field value is part of the type
export interface Outline { text: string; refs: Map<string, number>; generation: number; omitted: number }
export function buildOutline(tree: AxNode[], opts: { maxChars: number; generation: number }): Outline
export function findInOutline(outline: Outline, query: string, role?: string, maxChars?: number): { text: string; count: number }
export function isStale(ref: string, current: Outline): boolean

// shared/browser/frame.ts
export function frameBrowserText(origin: string, text: string): string      // fixed line + <data> … </data>, a closing tag inside is neutralized
export const PAGE_TEXT_SENTENCE: string          // system prompt, English (AC-5.2)
export const PREFER_OTHER_TOOLS_SENTENCE: string // AC-6.8

// shared/browser/offers.ts
export interface BrowserRunFacts { depth: number; unattended: boolean; unattendedAsked: boolean; hasSeat: boolean; channel?: ThreadChannel; ownerTurn: boolean; switchOn: boolean }
export function offersBrowser(run: BrowserRunFacts): boolean

// shared/browser/reply.ts  (the JSON in the host reply `message`)
export const browserErrorCode = z.enum(['no-page', 'in-use', 'bad-url', 'private', 'category', 'own-list', 'timeout', 'offline', 'dns', 'certificate', 'file', 'limit', 'no-vision', 'stale-ref', 'closed', 'cancelled', 'switch-off', 'entry-denied', 'needs-address'])
export const browserReply = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), url: z.string(), title: z.string(), outline: z.string(), notes: z.array(z.string()).default([]) }),
  z.object({ ok: z.literal(false), code: browserErrorCode, category: z.string().optional() })
])

// shared/types.ts — new HostRequest variants
export interface BrowserRun { threadId: string; kind: 'attended' | 'unattended'; origin: 'desktop' | 'telegram' | 'whatsapp' | 'voice' | 'remote' }
// { action: 'browser.open'; run: BrowserRun; url: string; maxChars: number; entry?: { host: string } }   // `entry`: the coordinator verified AC-4.9 (a)
// { action: 'browser.read'; run: BrowserRun; maxChars: number }
// { action: 'browser.find'; run: BrowserRun; query: string; role?: string; maxChars: number }
// { action: 'browser.look'; run: BrowserRun }      // reply `message`: base64 JPEG of the visible part, never written to disk
// { action: 'browser.scroll'; run: BrowserRun; to: 'up' | 'down' | 'top' | 'bottom'; screens: number }
// { action: 'browser.close'; run: BrowserRun }
// Settings.browser: { enabled: boolean; blocked: string[]; allowed: string[] }     // default { enabled: true, blocked: [], allowed: [] }

// coordinator/tools/browser.ts — inputs (Zod) and risks (BR-1: every tool `read`, `standalone`)
// browser_open  { url: string; max_chars?: number }
// browser_read  { max_chars?: number }
// browser_find  { query: string; role?: string; max_chars?: number }
// browser_look  { question?: string }
// browser_scroll{ direction: 'up' | 'down' | 'top' | 'bottom'; screens?: number }
// browser_close {}

// main/browser/manager.ts — the seam the tests fake
export interface Engine {
  create(partitionName: string, rules: EngineRules, showWindow: boolean): Promise<EnginePage>
}
export interface EnginePage {
  load(url: string, signal: AbortSignal): Promise<{ finalUrl: string; title: string } | { failed: LoadFailure | 'file' }>
  tree(): Promise<AxNode[]>
  screenshot(): Promise<Buffer>
  scroll(to: 'up' | 'down' | 'top' | 'bottom', screens: number): Promise<{ percent: number; more: boolean }>
  currentUrl(): string
  setStatus(key: string, params?: Record<string, string>): void
  askEntry(host: string): Promise<'allow' | 'deny'>        // the card of AC-4.9 in the window's bar
  onClosedByPerson(cb: () => void): void
  onStop(cb: () => void): void
  destroy(): void
}
export class BrowserManager { constructor(deps: { engine: Engine; settings(): Settings; audit(entry: AuditInput): void; now(): number; after(ms: number, fn: () => void): () => void }); handle(request: Extract<HostRequest, { action: `browser.${string}` }>): Promise<{ ok: boolean; message: string }>; closeAll(): void }

// main/browser/session.ts — the part of Electron's Session the rules touch, so a test can fake it
export interface SessionLike { setPermissionRequestHandler(h: (...a: any[]) => void): void; setPermissionCheckHandler(h: (...a: any[]) => boolean): void; setDevicePermissionHandler(h: (...a: any[]) => boolean): void; on(event: string, h: (...a: any[]) => void): void; webRequest: { onBeforeRequest(h: (...a: any[]) => void): void; onHeadersReceived(h: (...a: any[]) => void): void }; setUserAgent(ua: string): void }
export function configureSession(session: SessionLike, deps: { rules(): RulesNow; resolve(host: string): Promise<string[]>; userAgent: string; note(kind: 'download' | 'chooser' | 'auth' | 'dialog' | 'protocol' | 'non-get'): void }): void
export const PAGE_WEB_PREFERENCES: { sandbox: true; contextIsolation: true; nodeIntegration: false; webSecurity: true }   // no preload
```

Audit actions (scalars only): `browser.open`, `browser.read`, `browser.find`, `browser.look`, `browser.scroll`, `browser.close` with `{ host, outcome, kind }`; `browser.blocked.override` with `{ host, category }`.

## 4. Data and persistence
Only the setting `browser: { enabled, blocked, allowed }` in the settings file (read with its Zod schema; a file from before this spec gets the default through `migrate.ts`). Nothing else is stored: the browser's session is created with a name that has no `persist:` prefix and is destroyed with the run; no file is written for a screenshot or a page. Dictionary keys are added in both languages. The Instagram partition and the default session are never touched.

## 5. Dependency injection
The tools receive the host, the settings, the signal, the run kind and the person's own texts through `ToolContext` (new optional fields `runKind` and `personTexts`; tests fake both). `BrowserManager` receives the engine, settings, audit, the clock and the timer, so the tests use a fake engine, a manual clock and a recording audit. `configureSession` receives a `SessionLike`, a resolver and a note callback. The vision call reuses `look(settings, pictures, question, signal)` from `src/coordinator/vision.ts` and `visionModel(settings)`; the one-time provider notice of 030 is reused as it is.

## 6. Test strategy
Every test title starts with its AC id. Files (all new): U `tests/browser-url.test.ts`, X `tests/browser-sites.test.ts`, R `tests/browser-request.test.ts`, O `tests/browser-outline.test.ts`, Z `tests/browser-settle.test.ts`, M `tests/browser-manager.test.ts`, S `tests/browser-session.test.ts`, T `tests/browser-tools.test.ts`, F `tests/browser-offers.test.ts`, G `tests/browser-settings.test.ts`; existing: `tests/settings-policy.test.ts`, `tests/settings-change.test.ts`, `tests/agent.test.ts`.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | T → `AC-1.1 open returns the final address, the title and the framed outline`; M → `AC-1.1 a redirect reports the final address` | a redirect to a blocked host |
| AC-1.2 | Z → `AC-1.2 waits until the page stops changing, at most 10 s`; M → `AC-1.2 the outline is taken after settling` | a page that never settles |
| AC-1.3 | O → `AC-1.3 outline from the tree: headings, text, links with absolute address, controls by role and name with refs; no script, style, comment, attribute, hidden text or field value` | `aria-hidden`; a node with a value property is a type error; a very deep tree; a link with a `javascript:` href |
| AC-1.4 | O → `AC-1.4 cut at 15 000 keeping start and end with the marker; max_chars 1000 to 60 000`; T → `AC-1.4 max_chars outside the range is rejected` | 999, 60 001, non-integer |
| AC-1.5 | T → `AC-1.5 look sends the picture to the vision call and returns only its text; nothing is written`; `AC-1.5 with no vision model the error says where to choose one` | the picture never appears in the result |
| AC-1.6 | M → `AC-1.6 scroll reports the percentage and whether there is more`; T → `AC-1.6 screens 1 to 10, default 1` | 0, 11 |
| AC-1.7 | M → `AC-1.7 read, find, look and scroll with no page fail with use browser_open first` | after close; after the person closed the window |
| AC-1.8 | U → `AC-1.8 checkUrl` table (`file:`, `javascript:`, `data:`, `blob:`, `ftp:`, `chrome:`, `devtools:`, `view-source:`, `C:\x`, empty, `http//x`) | uppercase scheme; whitespace; a very long text |
| AC-1.9 | M → `AC-1.9 a load that does not finish in 30 s fails with timeout and the browser stays on the previous page` | |
| AC-1.10 | U → `AC-1.10 explainLoadError` (offline, DNS, certificate); M → `AC-1.10 never offers to continue` | |
| AC-1.11 | U → `AC-1.11 classifyResponse` (PDF, image, zip, octet-stream, attachment); M → `AC-1.11 nothing is downloaded and the error says it is a file` | `Content-Type` missing |
| AC-1.12 | O → `AC-1.12 refs of an older outline are stale after the page changed`; M → `AC-1.12 a tool that receives an old ref fails with stale reference` | the same ref number reused by the new outline |
| AC-1.13 | O → `AC-1.13 find returns only matching items with their refs, cut as the outline, and says when there is no match` | empty query; case; role filter |
| AC-2.1 | [manual] real run in es/en and both themes | |
| AC-2.2 | M → `AC-2.2 Stop cancels the call in flight, the window stays and nothing more reaches the model` | Stop during load; during settle |
| AC-2.3 | M → `AC-2.3 after the person closes the window, open makes a new clean browser; other tools fail as AC-1.7` | |
| AC-2.4 | R → `AC-2.4 a navigation the person started to a blocked address is stopped like Alma's`; M → `AC-2.4 the next outline shows the new page` | person-started POST |
| AC-2.5 | M → `AC-2.5 a second thread gets in use and the first is not disturbed` | |
| AC-2.6 | M → `AC-2.6 nothing in this stage clicks for Alma; the next outline shows the page behind a check the person solved` | |
| AC-3.1 | M → `AC-3.1 each run gets a new partition name without the persist prefix; it is destroyed at the end`; S → `AC-3.1 the partition name has no persist prefix` | name reuse |
| AC-3.2 | S → `AC-3.2 the session is neither the default one nor the Instagram partition` | |
| AC-3.3 | S → `AC-3.3 every permission is denied without a question` (camera, microphone, geolocation, notifications, clipboard-read, usb, serial, hid, bluetooth, midi, display-capture, persistent-storage) | a permission not on the list is denied too |
| AC-3.4 | S → `AC-3.4 a download is cancelled and nothing is written; a chooser, an authentication prompt are cancelled; a script dialog is dismissed without accepting; the next result says so` | `beforeunload` |
| AC-3.5 | R → `AC-3.5 mailto, tel, custom protocols and file paths are blocked`; S → `AC-3.5 the external-protocol handler opens nothing` | |
| AC-3.6 | R → `AC-3.6 a new window loads in the same browser after the checks or is dropped` | `window.open('javascript:…')` |
| AC-3.7 | R → `AC-3.7 a top-level non-GET navigation is cancelled; subresource POSTs are allowed` | a form auto-submit |
| AC-3.8 | T → `AC-3.8 no tool returns cookies, storage, headers or the source and no input has a script property` | tool names are an exact list |
| AC-3.9 | S → `AC-3.9 PAGE_WEB_PREFERENCES has sandbox, context isolation, no node and no preload` | |
| AC-3.10 | M → `AC-3.10 run end, five idle minutes and browser_close destroy the browser and close the window` (manual clock) | idle exactly 300 000 ms |
| AC-4.1 | R → `AC-4.1 a private host is cancelled for every resource type and frame`; T → `AC-4.1 open fails with the 016 private-address error` | `127.0.0.1`, `[::1]`, `10.x`, `169.254.x`, `localhost`, decimal and octal IPv4 forms |
| AC-4.2 | R → `AC-4.2 a name whose DNS answer includes a private address is cancelled` (fake resolver) | a mixed answer; a resolver failure |
| AC-4.3 | R → `AC-4.3 a category host is refused in any frame, a redirect never sends its first request`; X → `AC-4.3 classifySite` | a subdomain; uppercase; trailing dot |
| AC-4.4 | X → `AC-4.4 the own list blocks the host and its subdomains and says it is the person's list`; U → `AC-4.4 hostMatches` | |
| AC-4.5 | X → `AC-4.5 allowed frees a keyword-only match and never a shipped-list host` | a host that is both |
| AC-4.6 | U → `AC-4.6 normalizeBlockedEntry` table | scheme, path, wildcard, spaces, empty, IDN |
| AC-4.7 | U → `AC-4.7 hostMatches never matches the parent domain` | |
| AC-4.8 | M → `AC-4.8 the audit entry of a refusal has the host and the reason and no path or query` | |
| AC-4.9 | X → `AC-4.9 personAskedFor`, `decideEntry` tables; T → `AC-4.9 the entry is requested only when the person's own text names the site`; M → `AC-4.9 the card is shown before the site loads, per site and per task, forgotten at the end` | the name only in a tool result or in page text; an unattended run; a sub-agent; the own list; a private host |
| AC-4.10 | M → `AC-4.10 browser.blocked.override audit` | |
| AC-5.1 | O → `AC-5.1 the frame names the origin and wraps the text in data tags` | a closing tag inside the text; a nested origin |
| AC-5.2 | T → `AC-5.2 a hostile page appears only inside the frame`; `agent.test.ts` → `AC-5.2 the system prompt carries the page-text sentence when browser tools are offered` | |
| AC-5.3 | T → `AC-5.3 page text cannot change the tool list, the approval mode or any setting` | a page that names a tool |
| AC-5.6 | T → `AC-5.6 after a page was read, an approval card of that run carries the extra line` | |
| AC-5.7 | T → `AC-5.7 page text that reaches the dream or the heartbeat stays inside the untrusted frame` | see task T47 |
| AC-6.1 | F → `AC-6.1 routines and follow-ups the person asked for get six tools, never 037's; an unasked initiative gets none` | |
| AC-6.2 | M → `AC-6.2 an unattended run shows no window`; `hostsNote` test → `AC-6.2 one line per host, no path` | duplicate hosts |
| AC-6.3 | F → `AC-6.3 an unattended run has no session and the entry exception never applies` | |
| AC-6.4 | F → `AC-6.4 with the switch off no tool is offered`; T → `AC-6.4 a call by name fails not available` | |
| AC-6.5 | F → `AC-6.5 sub-agents and company agents get none` | |
| AC-6.6 | F → `AC-6.6 all six are read-class and run in «Solo lectura»` (through `authorize`) | |
| AC-6.7 | F → `AC-6.7 the owner's own Telegram, WhatsApp, voice and phone turns get the six tools; a contact does not`; T → `AC-6.7 the result says the page was opened on the PC` | |
| AC-6.8 | T → `AC-6.8 the prompt prefers other tools and connectors` | |
| AC-7.1 | [manual] Settings → Browser in es/en, both themes | |
| AC-7.2 | M → `AC-7.2 the 41st open in a run fails with the limit` | |
| AC-7.3 | M → `AC-7.3 one audit line per outcome of every tool, with host, outcome and kind, never path, query, text or question` | the sentinel path in a URL |
| AC-7.4 | `settings-policy.test.ts` → `AC-7.4 adding a blocked site and switching off are ordinary; removing a block, allowing a site and switching on are sensitive` | |
| AC-7.5 | T → `AC-7.5 the first browser_look of a run shows the provider notice` | |
| AC-7.6 | the pure files above each have negative fixtures per refusal; U, X, R, O | |
| AC-7.7 | U → `AC-7.7 browserUserAgent keeps the Chrome identification, adds BROWSER and drops the app and Electron tokens`; S → `AC-7.7 the session uses it and sends Accept-Language from the app language` | a fallback with no Alma token |

Pure logic stays in `shared`; the renderer has no component tests (typecheck, lint, the manual walk).

## 7. Security and privacy impact
Six new tools, all `read` and `standalone` (BR-1, owner decision): they only read; the controls are the blocked sites, the visible window, Stop and the data frame. New attack surface: a real browser loading hostile pages inside the app's process tree; mitigated by the sandbox, context isolation, no preload, its own in-memory session, every permission denied, a filter on every request, no tool that returns cookies or runs script. New third party: none (the vision provider the person chose gets screenshots; the sites get the person's IP and the name «BROWSER»). New stored personal data: none. Owner-accepted residual risks (spec §7): an address can carry something private to a hostile server; the blocked categories are relaxed on the person's explicit request; some sites may refuse the name «BROWSER». Docs updated in the same PR (tasks): `docs/security/CONTROLS.md`, `RISKS.md` (R-21), `PRIVACY.md`, `docs/modules/browser.md` (new), `docs/references/tools.md`, `docs/references/limits.md`, `docs/references/settings.md`.

## 8. Rollout
The switch `browser.enabled` defaults to on (owner decision) and is the way off; the six tools are offered only where `offersBrowser` says so. The engine is built last behind the manager; no tool is registered until the V-checks of tasks T1 to T5 are recorded here. First run: nothing changes until an agent calls a browser tool; then the window opens (attended). Findings of the V-checks: _pending_ (V-1 name resolution inside the filter; V-2 every frame and resource type including workers; V-3 a hidden view can capture; V-4 the accessibility tree on three real sites, and the measured outline size; V-5 `will-attach-webview` does not block a `WebContentsView`; V-6a «BROWSER» is accepted by three real sites).

**Build notes (2026-12-03).** Findings of V-1 to V-5 and V-6a are still pending (manual). The plan's default assumptions were used: the resolver is `session.resolveHost` inside the request filter; `onBeforeRequest` sees every frame; the view is attached to a window that is never shown in an unattended run. Deviations: `isStale(ref, outline, pageGeneration)` takes the page generation; `decideEntry` takes the host as a fifth argument; `browserErrorCode` adds `refused` and `load-failed`; `browserReply` gains `scroll` and typed `notes`; `EngineRules` (live rules, `note`, `refused`), `EnginePage.title()` and `askEntry(host, category)` were added; the setting is read through `sanitizeBrowserSettings` and `acceptBrowserPatch` (as the dream's), not `migrate.ts`; `ParentToCoordinator` gained `run.stop`; personTexts is computed in `agent.ts` from the thread by `personTextsOf`. The provider notice of AC-7.5 is a `ToolContext.providerNotice` seam that nothing implements yet. `startRun` call sites: chat, Telegram, WhatsApp, voice and phone turns (attended); routine and house rule (unattended, asked); company member runs (unattended, with a seat, no browser); initiatives and follow-ups do not use `startRun`. Contacts (043) are not built, so `ownerTurn` defaults to true.
