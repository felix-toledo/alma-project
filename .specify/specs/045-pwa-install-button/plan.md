# 045 — Plan

<!-- Spec 045 is `ready` (every question decided by the owner on 2026-11-28, recommended options). Contracts and signatures only; no logic. AC-x.y, BR-n and Qn are the spec's. -->

## 1. Approach
Everything lives in `src/remote-client`. The decisions are two pure functions in a new `lib/install.ts`, next to `lib/pairing.ts`: a reducer over a tiny install state (what each browser event or button tap leads to) and a view function (`button | busy | done | none`) that `Pair.tsx` renders on its not-installed branch. The impure part is a small capture object in the same file, created before React mounts: it listens on `window` for `beforeinstallprompt` and `appinstalled`, keeps the event in memory (BR-4), and exposes `subscribe` / `getState` / `prompt()` so `Pair.tsx` reads it with `useSyncExternalStore`. The manifest gains the 192 and 512 PNG icons and a maskable 512 PNG; the service worker's `SHELL` name is bumped.

Rejected: (a) putting the listener inside `Pair.tsx`: the event can fire before React mounts and would be lost (AC-1.1); (b) a React context or a new hook file: one module with a `useSyncExternalStore` read is enough and the PWA has no provider today; (c) a manifest `id` or `start_url`: `start_url` is forbidden (BR-3, 026 OQ-29) and `id` is added only if the check in T7 says Chrome requires it for the prompt; (d) generating the icons at build time with a new image dependency: a new dependency is an ADR-worthy decision and Q3 chose committed PNGs generated once. No ADR: nothing hard to reverse (a file and a few lines in the phone app).

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| remote-client | NEW `src/remote-client/lib/install.ts` (reducer, view, capture); `src/remote-client/main.tsx` (starts the capture before `createRoot`); `src/remote-client/screens/Pair.tsx` (not-installed branch); `src/remote-client/i18n/{es,en}.ts` (two keys); `src/remote-client/public/manifest.webmanifest` (icons); NEW `src/remote-client/public/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`; `src/remote-client/public/sw.js` (`SHELL` bump) | the phone app only (spec §7) |
| tests | NEW `tests/remote-client-install.test.ts`; `tests/remote-client-build.test.ts` (manifest and built icons); `tests/remote-client.test.ts` (pin of the shell name); `tests/remote-client-cache-lock.test.ts` (lock name and hash) | the contract of the shell pin |
| shared, main, coordinator, renderer, relay code | none | spec §7: `src/relay` code does not change, only its deployed static files do |

No new import arrow: `lib/install.ts` imports nothing (no `node:*`, no `electron`, no host, no `fetch`); `Pair.tsx` imports it like it imports `lib/pairing`. `tests/architecture.test.ts` and the build test (no hard-coded host, AC-3.8) keep guarding the zone.

## 3. Contracts
Signatures only.

```ts
// src/remote-client/lib/install.ts
export type InstallPhase = 'idle' | 'prompting' | 'done'
export interface InstallState { phase: InstallPhase; hasEvent: boolean }     // initial { phase: 'idle', hasEvent: false }
export type InstallAction =
  | { type: 'event' }                                  // beforeinstallprompt arrived (first or later)
  | { type: 'prompt' }                                 // the person tapped the button
  | { type: 'outcome'; outcome: 'accepted' | 'dismissed' }
  | { type: 'threw' }                                  // prompt() rejected or the event was unusable
  | { type: 'installed' }                              // appinstalled
export function installReducer(state: InstallState, action: InstallAction): InstallState
export type InstallView = 'button' | 'busy' | 'done' | 'none'
export function installView(state: InstallState, installed: boolean): InstallView   // installed = isInstalledApp(...) (026 AC-4.16)

// The browser's event, typed locally (it is not in lib.dom)
export interface InstallPromptEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
export interface InstallCapture {
  start(target: Pick<EventTarget, 'addEventListener'>): void     // idempotent; main.tsx calls it before createRoot
  subscribe(listener: () => void): () => void
  getState(): InstallState                                       // stable reference between changes (useSyncExternalStore)
  prompt(): Promise<void>                                        // no-op unless the state allows a prompt; calls the kept event's prompt() once
}
export function createInstallCapture(): InstallCapture
export const installCapture: InstallCapture                     // the page's one instance
```

**Transition table** for `installReducer` (each row is a test case):

| from (`phase`, `hasEvent`) | action | to |
|---|---|---|
| idle, false | `event` | idle, true |
| idle, true | `event` | idle, true (a later event replaces the kept one, AC-1.7) |
| idle, true | `prompt` | prompting, true |
| idle, false | `prompt` | unchanged (nothing to prompt: no button was shown) |
| prompting | `prompt` | unchanged (once only, AC-1.4) |
| prompting | `outcome: accepted` | done, false (AC-1.5) |
| prompting | `outcome: dismissed` | idle, false (Q2: the button hides until a new event, AC-1.6) |
| prompting or idle | `threw` | idle, false (AC-1.9) |
| any | `installed` | done, false (AC-1.5) |
| prompting | `event` | prompting, true (the event is kept; the dialog is open) |
| done | `event` | done, false (already installed: no button comes back) |

`installView`: `installed` true -> `none` (AC-1.8, whatever the state); `done` -> `done`; `prompting` -> `busy`; `hasEvent` -> `button`; otherwise `none` (AC-1.3).

**What `Pair.tsx` draws on its not-installed branch** (nothing else on the page changes; the installed branch is untouched):

| view | draws |
|---|---|
| `button` | a `button.primary` with `remote.pwa.install` above the `remote.pwa.pairing.installFirst` paragraph (AC-1.2) |
| `busy` | the same button, `disabled` and `aria-busy="true"`, with the existing `pwa-spinner`; the paragraph stays (AC-1.4) |
| `done` | the `remote.pwa.install.done` paragraph in place of the `installFirst` one (AC-1.5, Q1; see open item 1) |
| `none` | only the `installFirst` paragraph, as today (AC-1.3, AC-1.9) |

**Manifest** (`public/manifest.webmanifest`): `icons` keeps `logo.svg` (`sizes: any`, `image/svg+xml`, `purpose: any`) and adds `icon-192.png` (`192x192`, `image/png`, `purpose: any`), `icon-512.png` (`512x512`, `image/png`, `purpose: any`) and `icon-maskable-512.png` (`512x512`, `image/png`, `purpose: maskable`). No `start_url`, `display: standalone` unchanged, no `id` (BR-3). The service worker's `CORE` list is not extended: icons are fetched by the browser and cached by the existing cache-first handler on first use, so the precache (and the install step of the worker) does not grow.

**Dictionary keys** (PWA dictionaries `src/remote-client/i18n/{es,en}.ts`, same keys in both; Spanish rioplatense; the spec's §6.1 copy):

| Key | es | en |
|---|---|---|
| `remote.pwa.install` | Instalar app | Install app |
| `remote.pwa.install.done` | Listo. Abrí Alma desde la pantalla de inicio para seguir con el emparejamiento. | Done. Open Alma from your home screen to continue pairing. |

`remote.pwa.pairing.installFirst` is unchanged.

**UI components named (BR-5).** `console-ui` and `umbra-ui` are loaded for the UI task. The PWA has its own stylesheet (`pwa.css`) and re-uses its existing classes: `button.primary` (the same style `Approvals.tsx` uses; already 44 px high in `pwa.css`, with hover, focus-visible, active and disabled states), `pwa-spinner` for the loading state (with `aria-busy`), `pwa-note` for the paragraph. No new color, spacing or component, no sound hook (the PWA has none today).

## 4. Data and persistence
Nothing is stored (BR-4): the captured event lives in the page's memory only; no IndexedDB, no `localStorage`, no cookie, no settings. No migration. The installed phones keep working: the new `SHELL` name makes the service worker retire the old cache at its next activation (AC-2.3).

Files that change the shell hash: every file under `src/remote-client`, `src/shared/attach` and `src/shared/remote` (`tests/remote-client-cache-lock.test.ts` hashes all of them) and the three new PNGs.

## 5. Dependency injection
- `installReducer` and `installView` take everything as arguments (no `window`, no clock).
- `createInstallCapture()` creates its own state and listeners; `start(target)` receives the event target, so the test hands it a plain `EventTarget` and dispatches fake events carrying `preventDefault`, `prompt` and `userChoice` as spies. `main.tsx` passes `window`. The singleton `installCapture` is the only global, like `idbStorage()`; tests use `createInstallCapture()` and never the singleton.
- `Pair.tsx` reads `isInstalledApp` as it does today (the injected `matchMedia` values stay where they are).

## 6. Test strategy
Test titles start with the AC id and `(045)`, e.g. `AC-1.4 (045) …`. New file `tests/remote-client-install.test.ts` (pure reducer, view and capture); the manifest tests join `tests/remote-client-build.test.ts`, which already builds the PWA once and lists the emitted files. The PWA has no component-test harness, so the DOM wiring is `[manual]` (spec §5).

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `remote-client-install` → `AC-1.1 (045) the event is captured, its default prevented, and one that fired before anyone subscribed is kept`; `AC-1.1 (045) main.tsx starts the capture before it renders` (source order check) | event before `subscribe`; two events (the later replaces the first); `preventDefault` called exactly once per event |
| AC-1.2 | `remote-client-install` → `AC-1.2 (045) a kept event on the not-installed screen is the button view`; the render above the text is [manual] | — |
| AC-1.3 | `remote-client-install` → `AC-1.3 (045) no kept event is the none view`; iOS and Firefox are [manual] | fresh state; after a dismissal; an `event` that never came |
| AC-1.4 | `remote-client-install` → `AC-1.4 (045) a tap calls prompt() once and a second tap while the dialog is open does nothing` | double tap; `prompt` with no event; the view while prompting is `busy` |
| AC-1.5 | `remote-client-install` → `AC-1.5 (045) accepted and appinstalled both end in the done view, and the capture never touches the URL` (source check: no `location`, `history`, `hash` in `lib/install.ts`) | `appinstalled` with no prior prompt; `appinstalled` while prompting; `event` after done |
| AC-1.6 | `remote-client-install` → `AC-1.6 (045) dismissed hides the button and keeps the instructions` | dismissed then view is `none` |
| AC-1.7 | `remote-client-install` → `AC-1.7 (045) a later event after a dismissal shows the button again` | dismissed, event, tap, accepted |
| AC-1.8 | `remote-client-install` → `AC-1.8 (045) installed hides everything whatever the state` (table over every state) | every `phase` x `hasEvent` with `installed` true |
| AC-1.9 | `remote-client-install` → `AC-1.9 (045) a prompt() that throws removes the button and shows nothing new` | `prompt` rejecting; `userChoice` rejecting; a synchronous throw |
| AC-2.1 | `remote-client-build` → `AC-2.1 (045) the manifest lists 192, 512 and maskable 512 PNG icons plus the SVG, each file built with those real pixel sizes` (reads the PNG IHDR of each emitted file) | a missing file; a 512 file that is really 256; wrong `purpose` |
| AC-2.2 | existing `remote-client-build` › `T51 the manifest carries no start_url …` (cited, unchanged); extended with `AC-2.2 (045) no id either` only if T7 decides one is needed | — |
| AC-2.3 | `remote-client` → `AC-2.3 (045) the shell cache name is not the one before this spec`; the pin `AC-4.1 (028)` moves to the new name; `remote-client-cache-lock` holds the new lock | name equal to `alma-shell-v13` fails |
| AC-2.4 | existing `remote-client-build` › `AC-3.8 the built PWA has no hard-coded host` (cited, unchanged); `AC-2.4 (045) lib/install.ts makes no network request` (source check: no `fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`) | — |
| AC-3.1 | [manual] real Android phone with Chrome, over Tailscale and over the relay (T10) | within the 3 minutes |
| AC-3.2 | [manual] real iPhone with Safari (T10) | — |
| AC-3.3 | [manual] launcher mask on the real phone (T10) | — |
| AC-3.4 | [manual] after the PC release and the relay redeploy (T13) | — |

BR-1 is AC-1.3 plus AC-1.9; BR-2 is AC-1.5 (the URL check) and the unchanged installed branch; BR-3 is AC-2.2; BR-4 is the capture test that no storage API is called (`localStorage`, `indexedDB`, `document.cookie` absent from `lib/install.ts`, source check inside the AC-1.5 test); BR-5 is the manual UI check; BR-6 is T13.

Pure logic extracted from UI: the whole decision is `installReducer` and `installView`.

## 7. Security and privacy impact
- No new tool, `ToolRisk`, secret, third party, stored data or network request (spec §7); `docs/security/` needs no change.
- The install prompt is the browser's own dialog. The button starts nothing else: it does not read or change the URL or its fragment (BR-2), so the pairing secret stays where 026 put it.
- The shell hash changes with every edit to the phone app, so the shell pin (027 BR-26) behaves as designed: a relay-paired phone refuses a shell the PC did not announce. See §8 for the deploy order.

## 8. Rollout
- No flag. The button appears by itself where the browser offers the install prompt; elsewhere nothing changes.
- **Deploy order (Q4 (a), BR-6):** ship the PC release first, then the owner redeploys the relay's static shell (`out/remote` from `pnpm run build:remote` of the same commit) right after. In the short window between the two, a phone paired over the relay sees a refused shell (027 AC-3.12); the owner's own phones are the only relay users today. **The relay redeploy is done by the owner, not by an agent or a task of this plan** (`docs/modules/remote-access.md`, «Deploying»). The release notes say so.
- Turning it off: nothing to turn off; a phone that gets no event shows the old text.
- Restart: the service worker retires the old cache the next time an installed phone updates; a phone that already has the app keeps the old shell until then (cache-first), which is why the name changes.

## 9. Open items for the owner
None blocks a task; each has a default the owner may overturn.
1. **After a successful install the instructions paragraph is replaced** by the "Done. Open Alma from your home screen…" line (the instruction to install no longer applies). The spec says the button is removed and the screen shows `remote.pwa.install.done` and leaves the `installFirst` paragraph unspecified in that state. Default: replace it.
2. **A later event after `prompt()` threw** shows the button again, like a later event after a dismissal (AC-1.7). The spec is silent on AC-1.9 followed by a new event. Default: same as AC-1.7.
3. **Icon artwork and tooling.** The repo has no image rasteriser and adding one is a dependency decision (ADR). Default (Q3): render `resources/logo.svg` once with a tool already on the owner's machine (for example headless Chrome or Edge, or the Electron app already in the repo) and commit the three PNGs; the maskable one has the logo inside the inner 80% on `#05070d`. If the implementer cannot render them, they stop and ask the owner for the files.
4. **Chrome installability facts could not be checked from the planning session** (no web access): whether Chrome fires `beforeinstallprompt` for a manifest with no `start_url` and no `id` (the menu install works today, which suggests yes), and whether the PNG sizes are required next to the SVG. Task T7 confirms both from Chrome's documentation before the icons and the manifest are written; if Chrome needs an `id`, adding one is a decision for the owner (it must not change the launch URL), not for the implementer.
5. **Shell name.** The spec's AC-2.3 compares with `alma-shell-v11`; the file is at `alma-shell-v13` now, so the plan bumps to `alma-shell-v14`. If another session bumps it first, take the next free number; the rule is "differs from the name before this change".
6. **Precache.** The three PNGs are not added to `CORE` in `sw.js` (see §3). Default: leave `CORE` alone.

## 10. Chrome installability facts (T7, 2026-11-28)
Source: web.dev "What does it take to be installable?" and "Maskable icons". The criteria list `short_name` or `name`, `icons` with a 192px and a 512px icon, `start_url`, a `display` of fullscreen, standalone, minimal-ui or window-controls-overlay, and no `prefer_related_applications`. `id` is not listed. Maskable icons: keep the logo inside a circle centred on the icon with a radius of 40% of its width. Consequences: the 192 and 512 PNGs are needed (as planned); the page names `start_url` as required, which contradicts BR-3 and is escalated to the owner (open item 4); the maskable artwork must fit the circle, not just the inner 80% square.
