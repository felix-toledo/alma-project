---
status: proposed
---

# Alma's browser is a view inside `main` with its own session, driven in process with the Chrome DevTools protocol

Alma's agent browser (specs [036](../../.specify/specs/036-alma-browser-read-only/spec.md) and [037](../../.specify/specs/037-alma-browser-session-and-actions/spec.md)) is a `WebContentsView` (or a `BrowserWindow`) created in `main`, with a session of its own, driven through `webContents.debugger` (no network port), and reached by the coordinator only through `Host.request`. Every request of every frame is filtered in `main` with the pure rules of `shared` (private hosts, blocked categories). It is the pattern `src/main/instagram.ts` already uses ([ADR 0011](0011-instagram-in-app-browser-session.md)), generalized. Proposed on 2026-12-03 by the planner; it becomes `accepted` when the owner answers 036 Q1 and the code lands.

## Why

The rules the owner decided (no banks, health or mail; never the local network; clicking and typing do not ask but submitting always does; the person can watch and take control) can only be enforced where the code sees every request and every action. In an external Chrome driven through MCP the calls are opaque `exec` tools, so none of them can be enforced (spec 017 BR-11). The in-process route also needs no Chrome, no Node on the PATH and no new dependency, and works while the main window is hidden in the tray.

## Considered options

- **The Chrome DevTools MCP preset (`chrome-devtools-mcp@1.11.0`)**: already installable, kept as an optional extra by the owner's decision, but unable to carry the rules above; it needs Chrome and Node, keeps its own sessions and, per the research report, sends usage statistics unless started with `--no-usage-statistics`.
- **Playwright or Puppeteer**: a new dependency with its own Chromium (hundreds of MB), or a remote-debugging port on Alma's own Electron that any local process could use; a new supply-chain risk while the dependency exception for `libsignal` (R-01) is open. Revisit only if the in-process route cannot read a site that matters.
- **`<webview>`**: Electron discourages it and `src/main/index.ts` forbids it (`will-attach-webview`).

## Consequences

- Electron's Chromium is not Chrome: some sites refuse it, there are no extensions and no Widevine video. The browser presents itself as plain Chrome, as `fetch_url` and Instagram do.
- A hostile page runs in a renderer process of Alma's own app. Mitigations: sandbox, context isolation, no preload, its own session, every permission denied (the default session's handler does not cover another partition, so the new session sets its own), a filter on every request.
- The safety of the rules rests on Alma's own filter being complete: it has to be tested against real pages (the plan lists what to verify first: name resolution inside the filter, workers, a view that is not attached, the accessibility tree, `will-attach-webview` and `WebContentsView`).
- A persistent session (037, only if the person allows it) stores cookies in Chromium's files; on Windows they are unencrypted unless the `EnableCookieEncryption` fuse is on, which depends on packaging (spec 001). The Instagram session has the same property today (R-04).
- It needs a display and runs on Windows only; it cannot run headless (spec 048).
