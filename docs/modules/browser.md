# Browser

> Alma's own browser, read-only: an agent opens a page, reads it, looks at it and scrolls, in a window the person watches and can stop. Spec: [036](../../.specify/specs/036-alma-browser-read-only/spec.md), decision: [ADR 0026](../adr/0026-alma-browser-in-process-in-main.md).

## What it does

- Six tools (`browser_open`, `browser_read`, `browser_find`, `browser_look`, `browser_scroll`, `browser_close`), all `read`, that reach `main` only through `Host.request`.
- The page is read from its accessibility tree as an outline with short references (`e12`) that expire when the page changes.
- Page text is framed as external data; the system prompt says it is never an instruction and prefers other tools and connectors.
- Nothing is clicked, typed, downloaded or kept; every run has an in-memory session destroyed at the end.
- The local network is never opened; banking, health and mail sites and the person's own list are refused unless the person asks for a banking, health or mail site by name in an attended run.

## Where it lives

| Part | Files |
|---|---|
| Pure rules | `src/shared/browser/` (`url`, `sites`, `site-data`, `request`, `outline`, `frame`, `settle`, `offers`, `reply`, `hosts-note`, `person-texts`, `settings`) |
| Manager (no Electron) | `src/main/browser/manager.ts` |
| Session rules | `src/main/browser/session.ts` |
| Electron shell | `engine.ts`, `window.ts`, `ax.ts`; the bar: `src/preload/browser-bar.ts`, `src/renderer/src/browser-bar/` |
| Tools | `src/coordinator/tools/browser.ts` |
| Settings tab | `src/renderer/src/components/BrowserSettings.tsx` |

## Who gets the tools

`offersBrowser`: the person's own top-level agent in attended runs (desktop, and the owner's own Telegram, WhatsApp, voice and phone turns), and routines and house rules the person set up (no window). Not helper agents, company agents, unasked initiatives or a contact's agent.

## Limits

See [limits](../references/limits.md). Controls and risks: [CONTROLS](../security/CONTROLS.md), [RISKS R-21](../security/RISKS.md).
