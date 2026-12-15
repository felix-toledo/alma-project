# Browser

> Alma's own browser: an agent opens a page, reads it, looks at it and scrolls (spec [036](../../.specify/specs/036-alma-browser-read-only/spec.md)) and, with a switch on, clicks, types, fills in forms, hands the browser to the person and uploads and downloads files (spec [037](../../.specify/specs/037-alma-browser-session-and-actions/spec.md)), in a window the person watches and can stop. Decision: [ADR 0026](../adr/0026-alma-browser-in-process-in-main.md). **Amended 2026-12-03 (spec [055](../../.specify/specs/055-alma-browser-docked-panel/spec.md), [ADR 0027](../adr/0027-alma-browser-docked-in-the-main-window.md), not built yet):** the «window» becomes a panel docked on the right of the main window with an address box the person can type in; the table «Where it lives» below is updated by task T53 of 055 when the code lands.

## What it does

- Six tools (`browser_open`, `browser_read`, `browser_find`, `browser_look`, `browser_scroll`, `browser_close`), all `read`, that reach `main` only through `Host.request`.
- The page is read from its accessibility tree as an outline with short references (`e12`) that expire when the page changes.
- Page text is framed as external data; the system prompt says it is never an instruction and prefers other tools and connectors.
- Every run has an in-memory session destroyed at the end, unless the person chose to keep a login (see below).
- The local network is never opened; banking, health and mail sites and the person's own list are refused unless the person asks for a banking, health or mail site by name in an attended run.

## Acting (spec 037)

- Eight more tools: `browser_click`, `browser_type`, `browser_press`, `browser_select`, `browser_handoff` and `browser_type_secret` are class `browse`; `browser_submit` and `browser_upload` are `publish`. They exist only with Settings → Browser → «Let Alma click and type» on, in the desktop chat and in the owner's Telegram turn while the window is open and visible (`offersBrowserActions`). A run with them gets 300 model turns and 150 actions.
- Input is real (`Input.dispatch*` through the debugger) to nodes resolved from a reference, only while the window is visible (Watch Mode). A control that submits, or whose name is a commit word, is refused by `browser_click`; `browser_submit` shows a card (site, control, every value, masked when secret-like), takes a snapshot, clicks once and never retries. A page that changed since the snapshot gives `page-changed`.
- Passwords, card numbers and codes are never typed by the model: `browser_handoff` lets the person type (Take control / Give back in the bar, 10 minutes, Alma sees nothing meanwhile) and `browser_type_secret` asks for the value in a card whose answer goes to main through the secret sink of spec 054.
- Downloads go to the attachment store of spec 030 after the type, size and name checks (`decideDownload`); uploads accept an attachment id or a path inside the working folder (`decideUpload`), never a secret-looking name or a program.
- Saved logins («Keep logins», off until the build encrypts cookies): only an attended run, one persistent partition of its own, cleaned at the end of each run and at app start so only the saved sites remain; «Forget» and «Borrar mi historial» delete them at once.

## Where it lives

| Part | Files |
|---|---|
| Pure rules | `src/shared/browser/` (`url`, `sites`, `site-data`, `request`, `outline`, `frame`, `settle`, `offers`, `reply`, `hosts-note`, `person-texts`, `settings`) |
| Manager (no Electron) | `src/main/browser/manager.ts` |
| Session rules | `src/main/browser/session.ts` |
| Electron shell | `engine.ts`, `window.ts` (the docked shell and the hidden one), `ax.ts` |
| The panel (spec 055) | `src/shared/browser/dock.ts` (sizing, slot, typed address, history flags, shortcuts, commands), `src/main/browser/dock.ts` (`PanelDock`), `src/main/browser/panel-ipc.ts` (`registerPanelChannels`), `src/renderer/src/browser-dock/` (`BrowserDock`, `useBrowserPanel`); the old bar view, its preload and its `#browser-bar` route are gone |
| Tools | `src/coordinator/tools/browser.ts`, `src/coordinator/tools/browser-actions.ts` |
| Acting rules | `src/shared/browser/` (`typing`, `submit`, `handoff`, `logins`, `files`, `watch`, `chrome-preset`) |
| Input and files | `src/main/browser/page-actions.ts`, `src/main/browser/attachments.ts` |
| Settings tab | `src/renderer/src/components/BrowserSettings.tsx` |

## The panel (spec 055)

- An attended run's browser is docked on the right of the main window, beside the chat, with an address box, back, forward and reload, the status line, Stop, Take control, the cards and Close. An unattended run has no interface (a hidden window holds the page).
- The renderer draws the bar and reports the page's slot (a rectangle or `null`); main shows the page view only for a slot that is not `null` in a window that is visible and not minimized. Watch Mode now means "the page view is shown".
- What the person types follows the same rules as what Alma opens, is never shown to the model and is never a search; the person's own navigation restarts the idle timer and does not count toward the 40 pages.
- Keys: `Ctrl+L` the address box, `F6` between the page and the chat, `Alt+Left` and `Alt+Right` back and forward; only these four are taken from the page.

## Who gets the tools

`offersBrowser`: the person's own top-level agent in attended runs (desktop, and the owner's own Telegram, WhatsApp, voice and phone turns), and routines and house rules the person set up (no window). Not helper agents, company agents, unasked initiatives or a contact's agent.

## Limits

See [limits](../references/limits.md). Controls and risks: [CONTROLS](../security/CONTROLS.md), [RISKS R-21](../security/RISKS.md).

## Do runs (spec 057)

A Do run (a recommended task the person started) is offered the read tools and, while the actions switch is on, the action tools, each raised to `publish` so every step asks. No Watch Mode; the browser lives while an approval is pending; a saved login only on a site flagged "also for recommended tasks". The recommendation pass itself is a no-tools call in `src/coordinator/recommendation`.
