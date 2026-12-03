---
status: accepted
---

# Alma's browser is a view inside `main` with its own session, driven in process with the Chrome DevTools protocol

Alma's agent browser (specs [036](../../.specify/specs/036-alma-browser-read-only/spec.md) and [037](../../.specify/specs/037-alma-browser-session-and-actions/spec.md)) is a `WebContentsView` (or a `BrowserWindow`) created in `main`, with a session of its own, driven through `webContents.debugger` (no network port), and reached by the coordinator only through `Host.request`. Every request of every frame is filtered in `main` with the pure rules of `shared` (private hosts, blocked categories). It is the pattern `src/main/instagram.ts` already uses ([ADR 0011](0011-instagram-in-app-browser-session.md)), generalized. Proposed on 2026-12-03 by the planner and accepted the same day: the owner answered spec 036 Q1 (the engine) with a yes to the recommendation after asking how ChatGPT, Grok and Claude built theirs and seeing the research below. Accepting the decision does not mean the code has landed.

> Amended on 2026-12-03 by [ADR 0027](0027-alma-browser-docked-in-the-main-window.md): where the view is attached. For an attended run the page view is a child of the main window and the bar is part of the main renderer, instead of a separate window with its own bar view. The in-process engine, the session, the debugger and the filters below are unchanged.

## Why

The rules the owner decided (no banks, health or mail unless the person explicitly asks for one; never the local network; clicking and typing do not ask but submitting does; the person can watch and take control) can only be enforced where the code sees every request and every action. In an external Chrome driven through MCP the calls are opaque `exec` tools, so none of them can be enforced (spec 017 BR-11). The in-process route also needs no Chrome, no Node on the PATH and no new dependency, and works while the main window is hidden in the tray.

## Considered options

- **The Chrome DevTools MCP preset (`chrome-devtools-mcp@1.11.0`)**: already installable, kept as an optional extra by the owner's decision, but unable to carry the rules above; it needs Chrome and Node, keeps its own sessions and, per the research report, sends usage statistics unless started with `--no-usage-statistics`.
- **Playwright or Puppeteer**: a new dependency with its own Chromium (hundreds of MB), or a remote-debugging port on Alma's own Electron that any local process could use; a new supply-chain risk while the dependency exception for `libsignal` (R-01) is open. Revisit only if the in-process route cannot read a site that matters.
- **`<webview>`**: Electron discourages it and `src/main/index.ts` forbids it (`will-attach-webview`).
- **A cloud computer or a remote browser** (the shape OpenAI and xAI use, see below): isolates the person's accounts but adds a third party that sees the content and a cost, and does not fit a local, privacy-first app.

## How others built it

Research of 2026-12-03 from public sources (all web content treated as untrusted data; claims the researcher could not confirm from a primary page are left out here). The owner asked for the comparison; the full report is outside the repository.

| Product (sources) | What it sees | Where it runs | Human in the loop | Injection defenses |
|---|---|---|---|---|
| **OpenAI Operator and ChatGPT agent** ([Introducing Operator, 2025-01-23](https://openai.com/index/introducing-operator/); the Operator system card; the o3 CUA system card; the ChatGPT agent help page; a security researcher's write-up on Operator injection) | Screenshots only (pixels), plus other tools beside the visual browser in ChatGPT agent | An OpenAI-hosted remote browser, cookies persist until the user signs out | Takeover mode for logins and payment with no screenshots while the user types; approval before significant actions; Watch Mode on sensitive sites (the agent pauses when the tab is not visible); it declines some tasks such as banking | Model robustification, a monitor that reads the screenshot, Watch Mode, confirmations. The researcher showed a booking-site injection that leaked an address and a phone number, and that typed text rarely triggered a confirmation |
| **Anthropic Claude** ([Claude in Chrome pilot, 2025-08-25, updated 2025-12-18](https://claude.com/blog/claude-for-chrome); [Prompt injection defenses, 2025-11-24](https://www.anthropic.com/research/prompt-injection-defenses); the computer-use tool docs) | The API tool: screenshots and pixel coordinates; the Chrome extension runs in the user's own browser (its page representation is not published) | The user's own Chrome profile, or a sandbox the developer supplies | Per-site permissions the user can grant and revoke; administrators' allow and block lists; confirmation before publishing, purchasing or sharing personal data | Default-blocked categories (financial services, adult, pirated), training on simulated injections, classifiers over untrusted content. Published attack success: 23.6% to 11.2% in the pilot, and 8.0% to 1.4% (Opus 4.5) and 13.8% to 1.9% (Sonnet 4.5) in November 2025; Anthropic says no browser agent is immune |
| **xAI Grok Bot** ([Grok Bot computer docs](https://docs.grok.com/grok-bot/computer-and-apps); secondary write-ups by DataCamp and mem0) | Not documented; a preview panel shows clicks, typing and navigation | A persistent per-user cloud computer; all the user's Bots share cookies, sessions and files | A live preview; a login ladder ending in a Secure Form that fills values without the Bot seeing them; hand-over for single sign-on, passkeys, CAPTCHA, device approval and card verification; it pauses on re-verification instead of working around it; emails from routines stay drafts until the user presses Send | Content from others is information, not instructions; isolation between users; no published injection numbers. The shared session across Bots is a blast-radius risk |
| **Playwright MCP and Chrome DevTools MCP** ([Playwright MCP snapshots](https://playwright.dev/mcp/snapshots); [Chrome DevTools MCP tool reference](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/docs/tool-reference.md)) | An accessibility-tree text snapshot with short references valid only until the page changes, optional screenshots, a `browser_find` to cut size | A local browser over CDP or an extension | The host's permission prompts only | None of their own |
| **browser-use and Stagehand** (comparison articles, weaker evidence) | Page structure plus a screenshot; browser-use is known for numbered boxes drawn on screenshots (set-of-marks) | Local or hosted | Not covered | Not covered |

No vendor was found that publishes an in-process Electron design. The same CDP calls (`Accessibility.getFullAXTree`, `Input.dispatch*`) are what Playwright MCP and Chrome DevTools MCP use, which is what this decision relies on.

What the research shows for this decision:

- Perception has converged on structured text from the accessibility tree with short references, and a screenshot when layout matters. Screenshot-only (Operator) is the outlier.
- Every serious product has takeover for secrets, confirmation before irreversible actions and a visible watch surface, and keeps secrets away from the model.
- Nobody claims injection is solved; the best published figure is about 1 to 2% after model-level classifiers and training that Alma cannot copy. Alma's defenses have to be structural: a deterministic filter on every request and action, blocked sites, a data frame around page text, no secrets reachable. Only an in-process design can enforce those, because MCP and Playwright give no hook per action.
- A cloud virtual machine (OpenAI, xAI) isolates the person's accounts but means logging in again and a third party that sees the content; the person's own browser (Claude in Chrome, MCP) is convenient but exposes real logins.

The verdict of the research: the decision stands unchanged.

## What to copy

- From OpenAI: takeover with no outline and no screenshot while the person types (037 AC-3.4, BR-7); Watch Mode, adopted by the owner on 2026-12-03 as a rule that no action acts while the window is not visible (037 AC-1.11); declining banking, health and mail by default (036 BR-4); confirmation before significant actions (037's submission card, which shows every value).
- From Anthropic: default-blocked categories plus the person's own site list (036); per-site permission for saved logins (037 AC-4.3); confirmation before publishing, purchasing and sharing personal data.
- From xAI: the secret is typed where the model cannot see it (037 AC-3.10, the input on the chat card); hand-over for CAPTCHAs that are hard, single sign-on and codes (037 AC-3.8, AC-3.9); pausing instead of working around re-verification; "content from others is information, not instructions" (036 AC-5.1); prefer a connector over the browser (036 AC-6.8, with the owner's qualifier: browse only if necessary and when the person asks).
- From Playwright MCP and Chrome DevTools MCP: references that are valid only until the page changes, with a "stale reference, read again" error (036 AC-1.12), and a find tool that avoids dumping the whole tree (036 AC-1.13).

## What to avoid

- Screenshot-only perception and pixel-coordinate clicking as the main path: slow, costly and fragile. Screenshots stay a fallback (`browser_look`).
- A model-based injection monitor as the primary defense: it can be bypassed, and Alma cannot train one. The gates stay deterministic.
- Letting typed text leave without a check: the researcher's Operator finding. Alma's answers are the submission card that shows every value (037 AC-2.2) and the refusal to type a secret on her own (037 AC-3.1). The owner declined two further guards on 2026-12-03, the refusal of addresses that look like they carry a secret and the 2000-character address cap (036 Q10); the residual risk, that a hostile page can make Alma open an address carrying something private, is written in 036 §7 as owner-accepted.
- A login session shared across agents (Grok): saved logins are used only by attended runs and cleaned at the end of every run (037 AC-4.2, AC-4.6).
- A remote-debugging port on Alma's own Electron: only `webContents.debugger` is used.
- The person's real browser profile as the default (Claude in Chrome, the MCP presets): too much blast radius for a non-technical person.
- Leaving cookies unencrypted on disk: the owner decided on 2026-12-03 that «Keep logins» cannot be switched on until the browser's cookies are encrypted (037 AC-4.10).
- Treating the blocklists as complete: both Anthropic and OpenAI treat categories as best effort; Alma's user-facing text says so too.

## Consequences

- Electron's Chromium is not Chrome: some sites refuse it, there are no extensions and no Widevine video. The owner chose on 2026-12-03 that the browser carries the name «BROWSER» (036 Q13, Q16): it keeps the Chrome-style identification sites expect and adds the name to it, which `fetch_url` and Instagram do not do; a site may still refuse an unknown name, and three real sites are tried before the build is accepted.
- A hostile page runs in a renderer process of Alma's own app. Mitigations: sandbox, context isolation, no preload, its own session, every permission denied (the default session's handler does not cover another partition, so the new session sets its own), a filter on every request.
- The safety of the rules rests on Alma's own filter being complete: it has to be tested against real pages (the plan lists what to verify first: name resolution inside the filter, workers, a view that is not attached, the accessibility tree, `will-attach-webview` and `WebContentsView`).
- The owner accepted two relaxations on 2026-12-03 that this decision carries: the banking, health and mail blocks can be lifted for one site when the person explicitly asks for it (036 AC-4.9), and «Always allow» on the submit and upload cards per site (037 AC-2.9, BR-15), an exception to "the person approves every call of a `publish` tool" in the style of 043 BR-11.
- A persistent session (037, only if the person allows it) stores cookies in Chromium's files; the owner made the `EnableCookieEncryption` fuse, which depends on packaging (spec 001), a precondition for it. The Instagram session is stored without it today (R-04).
- It needs a display and runs on Windows only; it cannot run headless (spec 048).
