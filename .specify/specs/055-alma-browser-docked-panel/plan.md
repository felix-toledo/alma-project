# 055 — Plan

<!-- Written 2026-12-03, after the owner approved the design in his request and the status line was set to `ready`. Contracts and signatures only. Skills loaded for the renderer parts: `console-ui` and `umbra-ui`. Follows ADR 0027 (proposed) and ADR 0026 (accepted). Built on 036 and 037, which are built; it changes where their surface lives and adds the address box. -->

## 1. Approach
The manager (`main/browser/manager.ts`) and every rule of 036 and 037 stay. What moves is the surface. The page view is attached to the main window for an attended run; the bar becomes a React component of the main renderer that talks to `main` over a fixed set of `browserpanel:*` channels checked with the window's existing `isTrusted`; unattended runs keep a hidden window. The renderer owns the layout and reports the page's slot (a rectangle or `null`); `main` owns the view and shows it only for a slot that is not `null` in a window that is visible. Everything with a rule in it (sizing, the slot decision, typed-address normalization, history flags, which controls are enabled, shortcuts, the address box's editing state, command validation) is a pure function in `shared/browser/dock.ts`. The Electron-facing code (`window.ts`, `engine.ts`, the parts of `index.ts`) stays thin and is checked by hand.

Rejected: a second `WebContentsView` for the bar over the main window (a second preload, a second sender check, overlapping native views; ADR 0027); a still picture of the page behind a modal (a later improvement); a search on a bare word (BR-4); counting the person's typed addresses toward the 40 pages (AC-4.12).

## 2. Layers touched
**P** = in `tests/support/remote-protected.json`: nothing here is P. If typecheck shows that a protected file must change, that task stops and goes to the owner. **N** new, **C** changed, **D** deleted.

| Layer | Files | Why it lives there |
|---|---|---|
| shared | `src/shared/browser/dock.ts` **N**: `PANEL`, `clampFraction`, `fractionFromWidth`, `widthForKey`, `panelLayout`, `initialExpanded`, `slotToReport`, `pageViewShown`, `placeholderFor`, `SlotSchema`, `slotToBounds`, `normalizeTypedAddress`, `addressBox`, `historyFlags`, `navControls`, `isInsecure`, `shortcutFor`, `PanelCommandSchema`, `showOnOpen` | AC-2.x, AC-3.x, AC-4.x, AC-6.1, AC-5.3 |
| shared | `src/shared/browser/bar.ts` **C**: `BrowserBarState` gains `canBack`, `canForward`, `loading`, `addressNote`; new `BrowserPanelApi` (the bar's api plus the dock's) | the state the panel draws |
| shared | `src/shared/ui-prefs.ts` **C**: `WindowPrefs.browserPanel` and its reader | AC-2.2 (stored in `umbra.prefs`) |
| shared | `src/shared/desktop-api.ts` **C**: `browser.panel: BrowserPanelApi` | the one bridge (BR-2) |
| shared | `src/shared/i18n/{es,en}/browser.ts` **C**: `browser.dock.*` keys; the texts of `browser.status.hidden` and the `window-hidden` error say «panel»; one new status key for a refused non-GET reload | BR-10, BR-11 |
| main | `src/main/browser/dock.ts` **N**: `PanelDock` over a `DockHost` interface (no `electron` import) | AC-1.3, AC-3.3, AC-3.4 |
| main | `src/main/browser/panel-ipc.ts` **N**: `registerPanelChannels` over an `IpcLike` interface (no `electron` import) | AC-5.3 |
| main | `src/main/browser/manager.ts` **C**: `EnginePage` gains `setBusy`, `setAddressNote`, `onPanelEvent`, `goBack`, `goForward`, `reload`, `stopLoading`; `personAction`; busy around `guarded`; notes dropped during a person command; `touch` on `navigated` | AC-4.x, AC-5.2, AC-4.12 |
| main | `src/main/browser/window.ts` **C**: `createWatchWindow` is replaced by `createPageHost` with two shells, docked (a child of the main window, a `DockHost`) and hidden (a hidden `BrowserWindow`, today's behavior); the bar view, `BAR_HEIGHT`, `CARD_HEIGHT` and the `browserbar:*` listeners go | AC-1.2, BR-1 |
| main | `src/main/browser/engine.ts` **C**: `EngineDeps` loses `barUrl` and `barPreload`, gains `mainWindow()`; pushes state to the panel; person navigation events, history flags, loading flags, `before-input-event` shortcuts; `load` no longer sets `busy` | AC-4.x, AC-6.1 |
| main | `src/main/browser/page-actions.ts` **C**: `window()` reads `PanelDock.windowFacts()` (docked) instead of a `BrowserWindow` | AC-3.4 |
| main | `src/main/index.ts` **C**: no `barUrl` or `barPreload`; passes `mainWindow`; registers the panel channels once with `isTrusted` and an audited reject (a `listen` helper next to `handle`); pushes the state to `mainWindow.webContents`; `browser.person.navigate` audit | AC-5.3 |
| main | `src/preload/index.ts` **C**, `src/preload/api.d.ts` **C**: `browser.panel`; `src/preload/browser-bar.ts` **D**; `electron.vite.config.ts` **C**: the `browser-bar` preload entry goes | BR-2 |
| renderer | `src/renderer/src/browser-dock/BrowserDock.tsx` **N**, `browser-dock.css` **N**, `useBrowserPanel.ts` **N**: the panel, the splitter, the rail, the placeholders, the cards | AC-1.1, AC-2.x, AC-5.1, AC-7.x |
| renderer | `src/renderer/src/App.tsx` **C**: mounts the dock as a third grid column, reports the slot, observes modals, sets `--dock-inset`; `styles.css` **C**: `.app.has-dock`; `vault/vault.css` **C**: `.reminder-stack` uses `--dock-inset`; `components/ChatView.tsx` **C**: `data-chat-composer` on the message box; `umbra/useUISound.ts` **C**: keeps `browserPanel` in the prefs; `main.tsx` **C**: the `#browser-bar` route and its root class go; `browser-bar/BrowserBar.tsx` and `browser-bar.css` **D** | AC-3.5, AC-6.1 |
| docs | ADR 0027 (done with this plan), `docs/modules/browser.md`, `docs/security/CONTROLS.md`, `RISKS.md`, `PRIVACY.md`, `docs/context.md` (done with the spec) | Constitution V |

No new arrow. The renderer imports only `shared` and `window.desktop`; `electron` stays in `main/browser/window.ts`, `engine.ts` and the Electron parts of `main/index.ts`; `dock.ts` and `panel-ipc.ts` import no `electron` and are tested with fakes. No `coordinator` file changes.

**UI (console-ui and umbra-ui).** Components and tokens by name, nothing invented except what BR-14 states.
- Surface: the `.glass` class (`--surface-glass`, `--border-glass`, `--blur-glass`), `--radius-card` on the panel's left edge, spacing from the 4/8 scale (`--space-2` to `--space-4`), text `--text-primary` and `--text-secondary`, accent `--accent` for the focus halo and the loading line, `--accent-warm` is not used. The third column of `.app` (`grid-template-columns: 260px 1fr var(--browser-panel-width)` with `.app.has-dock`).
- Bar, row one: `Icon` `ArrowLeft`, `ArrowRight`, `RotateCw` (becomes `X` as "Stop loading"), each an `.icon-button` of 44 px with `aria-label`; the address box is an `input` re-themed by `plain-app.css` (`type="text"`, `inputmode="url"`, `spellcheck="false"`, `autocomplete="off"`), the host part of the current address in `--text-primary` and the rest in `--text-secondary` when not editing; a `.badge.warn` «Not secure» for `http:`; `Icon` `PanelRightClose` (collapse) and `X` (Close, `.icon-button`). Row two: `Icon` `Globe`, the status line (`role="status"`, `aria-live="polite"`, `.small`), «Take control» (`.small` with `Icon` `Hand`) and Stop (`.primary.small` with `Icon` `Square`). Under the address box a refused address shows a `.small` line in `--danger` with `role="alert"`.
- Cards: the entry card and the keep-login card keep today's markup (`FocusScope trap`, `role="alertdialog"` with `aria-modal`, `.badge.danger` for the host, `.primary.small` and `.small` buttons, `Icon` `TriangleAlert` sm for the provider warning), now placed below the bar so the slot shrinks; the new person-typed text is `browser.dock.card.person.text`. The hand-over strip is today's `.glass` strip with `Icon` `Hand` and «Give back».
- New pieces (BR-14, the explicit extension): the splitter, `role="separator"` `aria-orientation="vertical"`, `aria-label`, `tabIndex=0`, `data-consumes-lr` (so the focus manager does not hijack Left and Right), a 12 px hit area with a 2 px line in `--border-strong` that takes `--focus-ring` and `--glow-focus` on hover and focus; the rail (44 px wide, `.glass`, the expand `Icon` `PanelRightOpen`, Stop, the status as a `title`); the loading line (a 2 px bar of `--accent` at the foot of the bar, `aria-busy`, only `transform` animated, static under reduced motion); two placeholders in the slot (`browser.dock.waiting` with `Icon` `Globe`, `browser.dock.paused` with `Icon` `PanelRight`, both `.glass` and centered). No new color, spacing or typeface.
- Motion: on open the panel fades and slides 12 px over 320 ms with `--ease-out`; the renderer reports the slot only on `transitionend` (at once under `html[data-motion='reduced']` or `prefers-reduced-motion`). Sounds: `page-transition` on open, `back` on Close, `error` on a refused address.
- States: every control has default, hover = focus, active, disabled (with the hint of AC-4.9) and, for the bar, `aria-busy`. Esc is the cautious answer on cards only (`useBack`).

## 3. Contracts
Signatures only.

```ts
// shared/browser/dock.ts
export interface Rect { x: number; y: number; width: number; height: number }
export const PANEL: { defaultFraction: 0.45; minPanel: 360; minChat: 360; sideBySideMin: 720; step: 24; splitterHit: 12 }

export function clampFraction(stored: unknown): number                                   // AC-2.2: bad or out-of-range reads as the default
export function fractionFromWidth(width: number, windowWidth: number): number
export function widthForKey(current: number, key: 'ArrowLeft' | 'ArrowRight' | 'Home', limits: { min: number; max: number; fallback: number }): number
export type PanelLayout = { mode: 'side'; width: number } | { mode: 'cover'; width: number } | { mode: 'rail' }
export function panelLayout(input: { windowWidth: number; areaWidth: number; fraction: number; expanded: boolean }): PanelLayout   // AC-2.1, AC-2.3
export function initialExpanded(areaWidth: number): boolean                              // false below sideBySideMin

export interface ViewFacts { expanded: boolean; hasPage: boolean; modalOpen: boolean; dragging: boolean }
export function slotToReport(facts: ViewFacts, rect: Rect): Rect | null                 // AC-3.1, AC-2.5
export function placeholderFor(facts: ViewFacts): 'waiting' | 'paused' | null            // AC-3.2
export function pageViewShown(facts: { slotShown: boolean; windowVisible: boolean; minimized: boolean }): boolean   // main side; BR-6
export const SlotSchema: z.ZodType<Rect | null>                                          // whole non-negative numbers, or null
export function slotToBounds(slot: Rect, zoom: number, content: { width: number; height: number }): Rect | null   // AC-3.3: scaled, rounded, clamped; null if nothing remains
export function showOnOpen(facts: { visible: boolean; minimized: boolean }): 'show-inactive' | 'leave'   // AC-1.3

export type TypedAddress = { ok: true; url: string } | { ok: false; reason: 'empty' | 'not-an-address' | 'scheme' | 'windows-path' | 'malformed' }
export function normalizeTypedAddress(raw: string): TypedAddress                         // AC-4.3 to AC-4.5; builds on checkUrl

export interface AddressBoxState { text: string; current: string; editing: boolean }
export type AddressBoxEvent = { type: 'page'; address: string } | { type: 'edit'; text: string } | { type: 'escape' } | { type: 'submit' }
export function addressBox(state: AddressBoxState, event: AddressBoxEvent): { state: AddressBoxState; submit?: string; focusPage?: true }   // AC-4.1

export function historyFlags(urls: string[], index: number): { canBack: boolean; canForward: boolean }   // AC-4.8: never back to the initial blank document
export function navControls(s: { callRunning: boolean; personHasIt: boolean; loadingByPerson: boolean; canBack: boolean; canForward: boolean }): { address: boolean; back: boolean; forward: boolean; reload: 'reload' | 'stop-loading'; reloadEnabled: boolean }   // AC-4.9, AC-4.10
export function isInsecure(address: string): boolean                                    // AC-4.11

export type PanelShortcut = 'address' | 'toggle-focus' | 'back' | 'forward'
export function shortcutFor(input: { type: string; key: string; control: boolean; alt: boolean; shift: boolean; meta: boolean }): PanelShortcut | null   // AC-6.1: exactly four

export const PanelCommandSchema: z.ZodType<
  | { cmd: 'stop' | 'take' | 'give' | 'close' | 'back' | 'forward' | 'reload' | 'stop-loading' | 'focus-page' }
  | { cmd: 'answer-entry' | 'answer-keep'; value: boolean }
  | { cmd: 'navigate'; address: string }
  | { cmd: 'slot'; slot: Rect | null }>                                                  // AC-5.3, one schema for every channel

// shared/browser/bar.ts (additions)
export interface BrowserBarState { /* existing fields */ canBack?: boolean; canForward?: boolean; loading?: boolean; addressNote?: { key: string } }
export interface BrowserPanelApi {
  state(): Promise<BrowserBarState | null>                    // null: no panel
  onState(listener: (state: BrowserBarState | null) => void): () => void
  stop(): void; close(): void; takeControl(): void; giveBack(): void
  answerEntry(allow: boolean): void; answerKeep(keep: boolean): void
  navigate(address: string): void; back(): void; forward(): void; reload(): void; stopLoading(): void
  setSlot(slot: Rect | null): void; focusPage(): void
  onFocusAddress(listener: () => void): () => void; onFocusChat(listener: () => void): () => void
}

// shared/ui-prefs.ts (addition)
export interface WindowPrefs { /* existing */ browserPanel: number }                    // a fraction; default PANEL.defaultFraction
```

```ts
// main/browser/manager.ts (additions to EnginePage; the manager stays free of `electron`)
export type PanelEvent =
  | { kind: 'navigate'; address: string }
  | { kind: 'back' | 'forward' | 'reload' | 'stop-loading' }
  | { kind: 'navigated' }                                  // any navigation, whoever started it: restarts the idle timer (AC-4.12)
interface EnginePage {
  setBusy?(busy: boolean): void                            // an Alma call is running (AC-5.2)
  setAddressNote?(note: { key: string } | null): void      // the refusal shown under the box (AC-4.2, AC-4.4, AC-4.5)
  onPanelEvent?(cb: (event: PanelEvent) => void): void
  goBack?(): void; goForward?(): void; reload?(): void; stopLoading?(): void
}
// audit: { action: 'browser.person.navigate', actor: 'user', target: host, outcome, detail: { host, outcome } }   (BR-12)

// main/browser/dock.ts
export interface DockHost {
  attach(): void; detach(): void
  setBounds(bounds: Rect | null): void                     // null hides the view
  windowFacts(): { visible: boolean; minimized: boolean; content: { width: number; height: number }; zoom: number }
  showInactive(): void
  sendState(state: BrowserBarState | null): void
  focusAddress(): void; focusChat(): void; focusPage(): void
}
export class PanelDock {
  constructor(host: DockHost)
  open(initial: BrowserBarState): void
  setState(state: BrowserBarState): void
  setSlot(raw: unknown): void                              // validates with SlotSchema, scales, clamps; invalid input changes nothing
  windowFacts(): { visible: boolean; minimized: boolean }  // pageViewShown, for Watch Mode (AC-3.4)
  close(): void
}

// main/browser/panel-ipc.ts
export interface IpcLike { on(channel: string, fn: (event: unknown, ...args: unknown[]) => void): void; handle(channel: string, fn: (event: unknown, ...args: unknown[]) => unknown): void; removeListener(channel: string, fn: unknown): void; removeHandler(channel: string): void }
export interface PanelCommands { /* one method per PanelCommandSchema member, plus state(): BrowserBarState | null */ }
export function registerPanelChannels(ipc: IpcLike, deps: { trusted(event: unknown): boolean; reject(channel: string): void; commands(): PanelCommands | undefined }): () => void   // channels `browserpanel:*`; untrusted, malformed or no-session: nothing happens
```

IPC (renderer to main, `send` unless noted): `browserpanel:cmd` (one channel, a `PanelCommandSchema` payload) and `browserpanel:state` (`invoke`). Main to renderer: `browserpanel:state` (`BrowserBarState | null`), `browserpanel:focus-address`, `browserpanel:focus-chat`.

## 4. Data and persistence
- One stored number: `browserPanel` (a fraction) inside the existing `umbra.prefs` object in the window's `localStorage`. An older object without it reads as the default. It is not settable from the chat (it is not in `prefsFromPatch` or `patchFromPrefs`) and is not part of `PublicSettings`.
- Nothing else is stored. No typed address is stored anywhere (BR-4, BR-12).
- The audit gains the action `browser.person.navigate` (host and outcome).

## 5. Dependency injection
- `PanelDock` receives a `DockHost` (the Electron shell implements it; the test fakes it and records `attach`, `setBounds`, `showInactive`). `registerPanelChannels` receives an `IpcLike`, `trusted`, `reject` and `commands`. The manager receives the same `ManagerDeps` as today and drives the new `EnginePage` methods; the fake page of `tests/support/browser-act-fake.ts` and of `tests/browser-manager.test.ts` gain them.
- The engine receives `mainWindow()` instead of `barUrl` and `barPreload`.
- The renderer gets the panel only through `window.desktop.browser.panel`.

## 6. Test strategy
Files: **D** `tests/browser-dock.test.ts` (shared, pure), **P** `tests/browser-person.test.ts` (the manager and a fake page), **H** `tests/browser-dock-main.test.ts` (`PanelDock` and `registerPanelChannels` with fakes), plus the existing `tests/browser-manager.test.ts`, `tests/browser-act-manager.test.ts`, `tests/browser-session.test.ts`, `tests/i18n.test.ts` and `tests/remote-relay-contract.test.ts`.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | [manual] W1 | both languages, both themes, 1280 and a wide window |
| AC-1.2 | P → `AC-1.2 an unattended run gets no interface` and H → `AC-1.2 an attended run attaches to the main window and creates no other` | unattended: `engine.create` told `showWindow=false`, `PanelDock` never built |
| AC-1.3 | D → `AC-1.3 showOnOpen`, H → `AC-1.3 a hidden main window is shown without focus, a minimized one is left` | hidden, minimized, visible, hidden and minimized |
| AC-1.4 | P → `AC-1.4 Close, idle and browser_close end the session` and H → `AC-1.4 close detaches the view and sends null` | Close during a hand-over; main window destroyed |
| AC-1.5 | P → `AC-1.5 browser_open after Close starts a clean browser` | other tool after Close → no-page |
| AC-1.6 | P → `AC-1.6 the answer ending does not close the panel` | idle timer still runs |
| AC-2.1 | D → `AC-2.1 panelLayout` | 45%; at 1280, 1920 and 980; floor 360; chat floor 360; absurd inputs |
| AC-2.2 | D → `AC-2.2 splitter keys and the stored fraction` | `undefined`, `NaN`, a string, negative, above range; Left widens, Right narrows, Home resets |
| AC-2.3 | D → `AC-2.3 a narrow window gives a rail, expanded a cover` | 719 and 720; expand then collapse |
| AC-2.4 | [manual] W2, plus D → `AC-2.4 the layout is recomputed on resize` | shrink below 980 while expanded |
| AC-2.5 | D → `AC-2.5 dragging hides the page view` | drag ends, view returns |
| AC-3.1 | D → `AC-3.1 the page view is shown only when all conditions hold` | each condition false in turn |
| AC-3.2 | D → `AC-3.2 placeholderFor` | waiting vs paused; none when shown |
| AC-3.3 | D → `AC-3.3 slot validation, zoom and clamp` and H → `AC-3.3 only the main window sets the slot` | negative, NaN, fractional, huge, `null`, wrong type; zoom 1.25; slot beyond the content; untrusted sender audited as rejected |
| AC-3.4 | D → `AC-3.4 pageViewShown` and H → `AC-3.4 windowFacts follow the panel` | collapsed, modal, tray, minimized, closed |
| AC-3.5 | [manual] W3 | a reminder over the panel; the secret card of 054 |
| AC-3.6 | `tests/browser-session.test.ts` → `AC-3.6 the page's preferences are unchanged` | preload, Node, sandbox, isolation, partition |
| AC-4.1 | D → `AC-4.1 the address box` | page address arrives while editing; Escape reverts and asks to focus the page; submit empties nothing |
| AC-4.2 | P → `AC-4.2 a typed private or own-listed address is refused and nothing is requested` | `192.168.1.1`, `https://localhost`, own-list host, redirect to a private host |
| AC-4.3 | D → `AC-4.3 normalizeTypedAddress adds https only to host-like text` | `example.com`, `example.com:8080/a?b#c`, `1.2.3.4`, `[::1]`, `http://x.example` kept, uppercase scheme |
| AC-4.4 | D → `AC-4.4 a bare word is not an address` and P → `AC-4.4 nothing is loaded for a bare word` | `hello`, `localhost`, `two words`, a sentence with a dot |
| AC-4.5 | D → `AC-4.5 other schemes and Windows paths are refused` | `javascript:`, `file:`, `data:`, `mailto:`, `about:blank`, `C:\x`, empty |
| AC-4.6 | P → `AC-4.6 a typed category address asks the same card` | allow, deny, Escape; own-list and private never reach the card; override audited with host and category |
| AC-4.7 | P → `AC-4.7 a typed address is invisible to the model` | next result carries no note for it; audit detail has the host and never the path or query; refs of the old outline are stale; a refused non-GET reload leaves no note |
| AC-4.8 | D → `AC-4.8 historyFlags` and P → `AC-4.8 back, forward and reload go through the page` | first page cannot go back to blank; back into a now-blocked host; reload of a POST result |
| AC-4.9 | D → `AC-4.9 navControls` and P → `AC-4.9 commands are ignored while a call runs` | hand-over enables; Stop and Take control not affected |
| AC-4.10 | D → `AC-4.10 reload becomes stop loading` and P → `AC-4.10 stopping a person's load does not stop the run` | `stopRun` not called |
| AC-4.11 | D → `AC-4.11 isInsecure` | `http:`, `https:`, garbage |
| AC-4.12 | P → `AC-4.12 any navigation restarts idle and a typed address is not a page of the limit` | 40 pages then a typed address |
| AC-5.1 | [manual] W4 | each card, Escape, Close, hand-over |
| AC-5.2 | P → `AC-5.2 busy is set for any call and cleared when it ends` | a read, a screenshot, a scroll, an aborted call |
| AC-5.3 | H → `AC-5.3 panel commands come only from the main window and are validated`, `AC-5.3 the bar view, its preload and its route are gone` | untrusted sender, the page, a malformed payload, an unknown command, no session; the files and the route string are absent |
| AC-6.1 | D → `AC-6.1 shortcutFor takes exactly four shortcuts` | `Ctrl+L`, `F6`, `Alt+Left`, `Alt+Right`; `Ctrl+Alt+L`, `Alt+Up`, `Ctrl+W`, plain `l`, key up |
| AC-6.2 | D → `AC-6.2 the splitter keys` (shared with AC-2.2) | |
| AC-6.3 | [manual] W5 | keyboard only |
| AC-7.1 to AC-7.3 | [manual] W6 | both themes, both languages, reduced motion, sounds off |

Pure logic extracted from the UI goes to `shared/browser/dock.ts` and is tested there; the renderer has no component tests.

**To verify with a real window, before the Electron shell is built (Phase 0):** V-13 a screenshot (`Page.captureScreenshot`) of a page view whose slot is `null` and of one in a minimized window (decides whether `browser_look` needs the view shown for a moment); V-14 `before-input-event` fires for the physical `Ctrl+L`, `F6`, `Alt+Left` and `Alt+Right` and can stop their delivery, and does not fire for keys injected through the debugger; V-15 a view added over the main window's DOM shows with no white flash when shown after the opening animation, and stays aligned with the slot at 125% zoom and on a high-DPI screen (the zoom factor and the scale of `setBounds`); V-16 `navigationHistory` in Electron 44 (entries, active index, `goBack`, `goForward`), the initial blank entry, a reload of a POST result, and whether a mouse drag that starts in the DOM and passes over a native view keeps its events (it decides whether AC-2.5 is needed; it stays either way).

## 7. Security and privacy impact
- No new tool and no change of any `ToolRisk`. No change of what any tool may do.
- New trusted sender for browser commands: the main window's web contents, through the existing `isTrusted` check, with Zod on every payload; the bar view's sender check goes with the bar view. The page has no preload and reaches none of it (AC-3.6).
- A typed address is a navigation by the person: same `checkUrl`, `classifySite`, request filter and entry card; never to the model, a thread, a note, a prompt or a log; audit holds host and outcome only; no search engine, so no third party sees it (BR-4, BR-12).
- A typed bank, health or mail address lets Alma read that page while it is open; the card says so, and Take control hides it (AC-4.6). Written in `RISKS.md` (R-21 extended).
- Slot messages are validated and clamped so a bad value cannot place the view anywhere but inside the window.
- Docs in the same PR as the build: `docs/security/CONTROLS.md` (row for the panel's commands and the typed address), `RISKS.md` (R-21), `PRIVACY.md` (the sites the person types go to those sites; nothing goes to the model), `docs/modules/browser.md` (where it lives, who gets it, the panel), ADR 0027 status to `accepted`.

## 8. Rollout
- No setting and no flag: the panel replaces the window the moment the build lands, for attended runs. The browser's own switch in Settings → Browser (036 AC-6.4) still turns the whole feature off.
- On first use the person sees the panel open at 45% with a short fade; the width they choose is remembered.
- Rollback: ADR 0027 and this plan keep the manager untouched, so the old window shell is one revert of `window.ts`, `engine.ts` and the preload entry.
