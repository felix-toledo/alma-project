---
status: implemented
---

# 045 — "Install app" button on the phone's install screen

<!-- Written by `planner` on 2026-11-28 from the owner's request (translated from Spanish): "On the PWA main page I want an 'Install app' button instead of searching the 3-dot menu → install. I know iPhone can't, but at least Android."
The owner was not available: no grill-with-docs round was run. Undecided rules are unchecked Open Questions in §8 with the planner's recommended default. No plan.md or tasks.md until the owner answers them and sets `ready`.
Depends on 026 (`implemented`) and 027 (relay deployed, serves the same PWA). Amends them explicitly in §7.1; it edits neither. -->

## 1. Summary
When the phone opens the pairing QR link in the browser, the PWA shows only an instruction to install the app first (`remote.pwa.pairing.installFirst`: on iPhone Share → Add to Home Screen, on Android the menu → Install app). With this spec, on browsers that offer the install prompt to the page (Chrome and other Chromium browsers on Android), the same screen shows a primary «Instalar app» button that opens the browser's own install dialog in one tap. On iPhone and on browsers that offer no such prompt, nothing changes: the written hint stays. The PWA also gains the icon sizes Android expects for a proper home-screen icon. Pairing still runs only inside the installed app (026 BR-21), and the manifest still has no `start_url` (026 AC-4.17).

## 2. Problem and goal
What hurts today: installing the app is the first step of pairing, and on Android it means finding "Install app" inside the browser's three-dot menu while the 3-minute QR clock runs (026 BR-21). The page never captures the browser's `beforeinstallprompt` event, so it cannot offer a button; the manifest has only `logo.svg` (`sizes: any`), no 192 or 512 PNG and no maskable icon, so Chrome's install quality and the home-screen icon depend on the SVG.

Done means: on Android Chrome the install screen offers one obvious button that installs the app; after installing, the person knows to open the app from the home screen; where the browser cannot do it, the person sees the existing instructions and no dead button; the home-screen icon is a proper Android icon; and nothing about pairing, the fragment or the shell pin changes.

## 3. Scope
**In:**
- Capturing `beforeinstallprompt` as early as the page loads (it can fire before React mounts), suppressing the browser's own mini-infobar, and keeping the event.
- On the not-installed screen of `src/remote-client/screens/Pair.tsx` (the `installFirst` branch): a primary «Instalar app» button shown only while a captured event is available; a tap calls its `prompt()`.
- Hiding the button on `appinstalled`, after the prompt was used (Q2), and whenever the app runs installed.
- iPhone and browsers without the event: no button; the existing hint stays.
- Manifest icons: 192×192 and 512×512 PNG (`purpose: any`) and a 512×512 maskable PNG, next to the existing `logo.svg`; no `start_url` (kept absent on purpose), `display: standalone` kept.
- Bumping the service worker's shell cache name so installed phones pick up the new shell.
- Redeploying the relay, which serves `out/remote` (027 BR-26), together with the matching PC release.

**Out (and why):**
- An install button on iPhone: iOS Safari offers no install prompt to pages; only the manual Share → Add to Home Screen exists.
- An install button anywhere else (the installed app's Settings, the desktop app): the installed app has nothing to install; the desktop is not a PWA.
- Adding a manifest `id`, `start_url`, screenshots or a richer install UI: `start_url` would break the pairing fragment (026 AC-4.17, OQ-29); the rest was not requested. Whether to add `id` is a plan check only if Chrome requires it for the prompt (§7).
- Changing pairing, the fragment handling or the "always works" fix of spec 039 §3 (a separate `/fix`).
- A desktop-browser install flow (Chrome on Windows also fires the event, but the QR link is meant for a phone; the button would simply appear there too and do the same thing, which is harmless).

## 4. Users and stories
- **US-1** As the owner on an Android phone, I want an «Instalar app» button on the screen the QR opens, so that I install Alma in one tap instead of searching the browser's menu.
- **US-2** As the owner on an iPhone, I want the clear manual instructions I have today, so that I am not shown a button that does nothing.
- **US-3** As the owner, I want to know what to do right after installing, so that I open the installed app and the pairing continues.
- **US-4** As the owner, I want Alma's icon on my Android home screen to look like a proper app icon.
- **US-5** As the maintainer, I want the change to keep the no-`start_url` rule and the shell pin intact, so that pairing and the relay keep working.

## 5. Acceptance criteria
Tests name the id: `it('AC-1.1 …')`. The deciding logic (whether to show the button, what a prompt outcome leads to) is a pure function next to `lib/pairing.ts` with its own test; the DOM wiring is checked by hand (`[manual]`), as the PWA has no component-test harness. Phone text by key (§6.1).

### The button (US-1, US-2, US-3)
- **AC-1.1** (US-1) Given the page loads in a browser that fires `beforeinstallprompt`, when the event fires before or after React mounts, then it is captured, its default is prevented (no browser mini-infobar) and it is kept for the button; an event that fired before the screen rendered is not lost. Test: tests/remote-client-install.test.ts › "AC-1.1 (045) the event is captured, its default prevented, and one that fired before anyone subscribed is kept" Test: tests/remote-client-install.test.ts › "AC-1.1 (045) start is idempotent and the state keeps its reference between changes" Test: tests/remote-client-install.test.ts › "AC-1.1 (045) subscribers hear every change and can unsubscribe" Test: tests/remote-client-install.test.ts › "AC-1.1 (045) main.tsx starts the capture before it renders"
- **AC-1.2** (US-1) Given the not-installed screen and a kept event, when it renders, then it shows a primary button `remote.pwa.install` above the `remote.pwa.pairing.installFirst` text; the text stays as the fallback. Test: tests/remote-client-install.test.ts › "AC-1.2 (045) a kept event on the not-installed screen is the button view" Test: tests/remote-client-install.test.ts › "AC-1.2 (045) the install keys exist in es and en"
- **AC-1.3** (US-2) Given the not-installed screen and no kept event (iOS Safari, Firefox for Android, a browser that already considers the app installed, or an event not fired yet), when it renders, then no install button is shown and the `installFirst` text is shown as today. Test: tests/remote-client-install.test.ts › "AC-1.3 (045) no kept event is the none view"
- **AC-1.4** (US-1) Given the button is shown, when the person taps it, then the kept event's `prompt()` is called once and the button is disabled while the browser dialog is open. Test: tests/remote-client-install.test.ts › "AC-1.4 (045) a second tap while the dialog is open does nothing, and the view is busy" Test: tests/remote-client-install.test.ts › "AC-1.4 (045) a tap calls prompt() once and a second tap while the dialog is open does nothing" Test: tests/remote-client-install.test.ts › "AC-1.4 (045) prompt with no event is a no-op"
- **AC-1.5** (US-3) Given the person accepts the browser dialog or the page receives `appinstalled`, when it happens, then the button is removed and the screen shows `remote.pwa.install.done` (Q1); the URL, including the pairing fragment, is left untouched (026 AC-4.14). Test: tests/remote-client-install.test.ts › "AC-1.5 (045) accepted and appinstalled end in the done view" Test: tests/remote-client-install.test.ts › "AC-1.5 (045) accepted and appinstalled both end in the done view" Test: tests/remote-client-install.test.ts › "AC-1.5 (045) the capture never touches the URL, and nothing is stored or sent (BR-2, BR-4, AC-2.4)"
- **AC-1.6** (US-1) Given the person dismisses the browser dialog, when the prompt resolves as dismissed, then the button follows Q2 and the `installFirst` text stays visible. Test: tests/remote-client-install.test.ts › "AC-1.6 (045) dismissed hides the button and keeps the instructions"
- **AC-1.7** (US-1) Given a later `beforeinstallprompt` arrives on the same page after a dismissal, when it fires, then it is captured and the button follows Q2. Test: tests/remote-client-install.test.ts › "AC-1.7 (045) a later event after a dismissal shows the button again" Test: tests/remote-client-install.test.ts › "AC-1.7 (045) a dismissal hides the button and a later event brings it back"
- **AC-1.8** (US-5) Given the app runs installed (standalone display mode or iOS standalone, 026 AC-4.16), when any screen renders, then no install button is shown, whatever events fired. Test: tests/remote-client-install.test.ts › "AC-1.8 (045) installed hides everything whatever the state"
- **AC-1.9** (US-5) Given a `prompt()` call that throws (event already used, browser refusal), when it happens, then the button is removed, the `installFirst` text stays, and nothing else on the page changes; no error reaches the person beyond the existing text. Test: tests/remote-client-install.test.ts › "AC-1.9 (045) a prompt() that throws removes the button and shows nothing new"

### Manifest, icons and shell (US-4, US-5)
- **AC-2.1** (US-4) Given the shipped manifest, when inspected, then its icons include a 192×192 PNG and a 512×512 PNG with `purpose` `any` and a 512×512 PNG with `purpose` `maskable`, each file present in the built `out/remote` with those real pixel sizes, plus the existing `logo.svg`. Test: tests/remote-client-build.test.ts › "AC-2.1 (045) the manifest lists 192, 512 and maskable 512 PNG icons plus the SVG, each built with its real pixel size"
- **AC-2.2** (US-5) Given the shipped manifest after this change, when inspected, then it still carries no `start_url` and `display` is still `standalone` (026 AC-4.17 still passes unchanged). Test: tests/remote-client-install.test.ts › "AC-2.2 (045) the shipped manifest still has no start_url and display standalone"
- **AC-2.3** (US-5) Given the service worker, when the new shell ships, then its shell cache name differs from `alma-shell-v11`, so an installed phone retires the old cached shell at its next update. Test: tests/remote-client.test.ts › "AC-2.3 (045) the shell cache name is not the one before this spec"
- **AC-2.4** (US-5) Given the built PWA, when scanned, then it still has no hard-coded host (026 AC-3.8) and no new network request is made to install. Test: tests/remote-client-install.test.ts › "AC-2.4 (045) lib/install.ts makes no network request"

### Real phones and release (US-1 to US-5)
- **AC-3.1** (US-1, US-3) [manual] On a real Android phone with Chrome: scan a fresh QR, see the button, tap it, install, open Alma from the home screen within the 3 minutes, and see pairing proceed with the code (026 AC-4.8). Repeated over Tailscale and over the relay.
- **AC-3.2** (US-2) [manual] On a real iPhone with Safari: scan a fresh QR and see no button and the existing instructions.
- **AC-3.3** (US-4) [manual] The Android home-screen icon shows the Alma logo inside the launcher's mask with nothing cut off.
- **AC-3.4** (US-5) [manual] After the PC release and the relay redeploy, a phone paired over the relay still opens (the shell hash the PC announces matches the shell the relay serves, 027 AC-3.12), and the new release's shell hash is published as 027 BR-26 requires.

## 6. Business rules
- **BR-1** (owner's request) The install button exists only where the browser hands the page an install prompt; Alma never draws an install button that cannot install.
- **BR-2** (026 BR-21, AC-4.14) The install screen still never starts pairing, touches no key and does not alter the URL or its fragment; installing is the only thing the button does.
- **BR-3** (026 BR-18, AC-4.17, OQ-29) The manifest carries no `start_url`.
- **BR-4** (026 BR-32) The captured prompt event lives in the page's memory only; nothing is stored about installing.
- **BR-5** (026 BR-17, BR-20) The button reuses the PWA's existing `primary` button style (`pwa.css`, as in `Approvals.tsx`); the plan loads `console-ui` and `umbra-ui` and names it; no new color, spacing or component. Text by key in the PWA dictionaries (§6.1).
- **BR-6** (027 BR-26) The same bundle is served over Tailscale and by the relay; a release that changes the shell is deployed to the relay as part of that release.

### 6.1 UI text keys (PWA dictionaries)

| Key | es (rioplatense) | en (US) |
|---|---|---|
| `remote.pwa.install` | Instalar app | Install app |
| `remote.pwa.install.done` | Listo. Abrí Alma desde la pantalla de inicio para seguir con el emparejamiento. (Q1) | Done. Open Alma from your home screen to continue pairing. (Q1) |
| `remote.pwa.pairing.installFirst` | (existing, unchanged) | (existing, unchanged) |

## 7. Constraints and risks
- **Layers touched:** `remote-client` only (`main.tsx` for the early capture, `screens/Pair.tsx`, a pure decision in `lib/`, `public/manifest.webmanifest`, `public/sw.js`, new PNG files in `public/`, the PWA dictionaries); `tests/remote-client-build.test.ts` and a `tests/remote-client*.test.ts` for the pure decision. No `shared`, `main`, `coordinator` or `renderer`. `src/relay` code does not change; only its deployed static files do.
- **Security / privacy:** no new tool, secret, third party or stored data; `docs/security/` needs no change. The install prompt is the browser's own dialog.
- **Facts the plan must verify:**
  - Chrome's current installability criteria (whether a 192 and a 512 PNG are needed in addition to the SVG, and whether a manifest without `start_url` or `id` still gets `beforeinstallprompt`; today the menu install works, so the criteria are met for the menu).
  - That an app installed via `prompt()` from a tab whose URL carries the pairing fragment launches with that fragment, as the menu install does (026 OQ-29 evidence). If it does not, this spec would break pairing on Android and must stop.
  - The 3-minute QR window (026 BR-21) now has to cover install plus first launch; the button shortens that, it does not change the window.
- **Shell pin and deploy order (027 BR-26, AC-3.12):** the phone refuses a shell whose hash the PC did not announce. The new icons, manifest and `sw.js` change the shell hash, so between the relay redeploy and the PC update a relay-paired phone sees a refused shell. Q4.
- **Icon artwork:** the maskable icon needs the logo inside the safe zone (the inner 80%) on a solid background; the source is `resources/logo.svg`, the source of every Alma icon. Q3.
- **Platform:** Android Chrome and Chromium browsers fire the event; iOS Safari and Firefox for Android do not; Samsung Internet behaviour is to be checked by hand, and AC-1.3 covers it either way.

### 7.1 Existing rules this spec amends (made when the plan lands)

| Spec | Rule | What changes |
|---|---|---|
| 026 | AC-4.14 | "shows only the install instructions" becomes "shows the install instructions and, where the browser offers it, an install button"; "never starts pairing, touches no key, wipes nothing from the URL" is unchanged |
| 026 | AC-4.17, BR-18 | confirmed unchanged: no `start_url` |
| 026 | AC-3.8 | confirmed unchanged: no hard-coded host |
| 027 | BR-26 | confirmed; this release publishes a new shell hash and redeploys the relay's static shell |

## 8. Open Questions
Unchecked items block `ready`. Each carries the planner's recommendation.

- [x] Q1 **What the tab shows after a successful install.** Chrome keeps the tab open and does not open the app by itself. (a) Replace the button with `remote.pwa.install.done` ("Done. Open Alma from your home screen to continue pairing."); (b) keep the plain `installFirst` text only; (c) nothing changes. **Recommended: (a)**, the person must open the installed app within the QR window. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q2 **After the person dismisses the browser dialog.** An event can be prompted only once. (a) Hide the button until the browser fires a new event (it may never fire again on that page), leaving the manual text; (b) keep a visible button that, with no event, scrolls to or highlights the manual instructions. **Recommended: (a)**, no button that cannot install (BR-1). **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q3 **Maskable icon design.** (a) The current logo from `resources/logo.svg`, centred in the safe zone, on the manifest's background colour `#05070d`, generated at build or committed as PNGs; (b) a designed variant the owner provides. **Recommended: (a)**, committed PNGs generated once from the source logo. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q4 **Deploy order with the shell pin.** Any mismatch between the shell the relay serves and the hash the PC announces makes relay-paired phones refuse the shell until both match. (a) Accept a short window: install the PC release first, redeploy the relay right after; (b) hold the relay redeploy until the owner's PC is updated, and say so in the release notes; (c) teach the shell gate to accept the previous release's hash too (a 027 change, out of this spec). **Recommended: (a)**; the only relay users today are the owner's own phones. **Decided (owner, 2026-11-28): the recommended option.**
