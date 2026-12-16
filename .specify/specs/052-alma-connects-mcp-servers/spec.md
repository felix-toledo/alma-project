---
status: implemented
---

# 052 — Alma connects MCP servers on its own

<!-- Split out of spec 041 on 2026-12-02 (041 Q13, answered by the owner: yes). Written by `planner` from the owner's request of 2026-11-30 (translated): "If I ask Alma to connect to an MCP, I'd like it to do it by itself." and his answers of 2026-12-02 to 041 Q1, Q5, Q6, Q7, Q10, Q11, Q12, Q13 (all decided, recorded in §8). It carries the old group 6 of 041 (AC-6.1 to AC-6.10), now AC groups 1 to 8 below.
Nothing here is a new business rule; two readings the owner may widen are marked "Reading" in §6 (BR-6, BR-7). -->

**Depends on:** `../051-mcp-auth-and-secrets/spec.md` slice 0 (MCP header and env values sealed and masked: already delivered as F6, `src/shared/mcp-secrets.ts`) and, for servers that ask for an account, 051 slice 2 (the `needs-login` state and the browser login that AC-7.1 hands off to; 051 is still `draft`, so AC-7.1 to AC-7.3 are blocked on it, the rest is not). **Delivered before and reused by** `../041-alma-edits-settings/spec.md` (its host request, policy module and remote-server confirmation).

## 1. Summary
The person tells Alma "connect the monday MCP" (or gives a URL or a command) in the desktop chat. If Alma does not know the server's configuration, it finds it on the web, then proposes exactly what it would save as an approval card: name, type, the exact command line or URL, the names of the headers and environment variables (never their values) and the tools allowed. Alma asks every time, in every mode but read-only. When the person allows, Windows shows its own confirmation for the local program or the remote address, which the page and the model cannot click. A local program run through `npx` is accepted only with an exact version (`package@x.y.z`). A remote server that wants an account sends the person to the browser login of spec 051; Alma never asks for a password or token in the chat. At the end Alma tells the person what state the server reached.

## 2. Problem and goal
Facts (verified in code and specs on 2026-11-30 and 2026-12-02):
- Servers are added only by hand in Settings → MCP connectors (017). No agent tool adds a server. Alma has web tools (016) that each ask on their own.
- `src/main/index.ts` `updateSettings` asks the native confirmation for a new, changed or re-enabled stdio command (`newCommands` in `src/main/guard.ts`) and never for a remote server (017 BR-15). The coordinator's `settings.patch` skips every confirmation, so it cannot be the way in (041 §2).
- Adding a server with an existing name overwrites it silently in the tab (`docs/modules/mcp.md` known limit 6).
- MCP header and env values are sealed on disk and masked toward the window (`MCP_MASK`, `unmaskMcp`; F6). A masked value sent back keeps the stored one.
- The Chrome DevTools shortcut is pinned to `chrome-devtools-mcp@1.11.0` (017 BR-16).
- 051 (draft) adds `needs-login` and a browser OAuth login that only the person starts: a click, or the card of this spec (051 AC-3.12, BR-3).
- Every MCP tool counts as `exec` and only reaches agents with `allowMcp` (017, 004 BR-6); connecting a server does not change any agent's `allowMcp`.

Done means: asking Alma to connect a known or findable server ends with the server saved, confirmed by the person on a card and (for code or a remote address) by Windows, and connected or waiting for the person's login, with no token ever typed into the chat.

## 3. Scope
**In:**
- A dedicated tool (`connect_mcp`) that adds one server from a proposal, with the card, the native confirmation for stdio and for remote, the version-pinned `npx` rule, the existing-name comparison, and the hand-off to 051's login.
- The shared policy functions for the MCP part of a model-originated settings change, and the host request that applies it through the `updateSettings` guard (reused by 041).
- Secret slots for header and env values through a password field on the card (slice 2).

**Out (and why):**
- Editing or removing an existing server, and every other setting: the generic tools of `../041-alma-edits-settings/spec.md`.
- Logging in, out, refreshing tokens, admin approval: 051; this tool only asks main to start the login.
- A stdio command other than `npx` (BR-6), and a server from a curated list or catalog: not decided; the person adds those in Settings.
- Phone, Telegram, WhatsApp, voice and company agents: the tool is not offered there (041 Q7).
- Changing which agents may use MCP (`allowMcp`): a sensitive change of 041.

## 4. Users and stories
- **US-1** As the person, I want to say "connect this MCP" and have Alma find the configuration itself, so that I do not read documentation and edit forms.
- **US-2** As the person, I want to see exactly what Alma will add before it is saved, and to confirm in Windows any program or remote address, so that a web page cannot make Alma run something or send my data somewhere unseen.
- **US-3** As the person, I want a server that needs an account to open my browser login and finish by itself, so that I never paste a token in the chat.
- **US-4** As the person, I want to give a token without it entering the conversation, so that it does not reach the model or the logs.
- **US-5** As the person, I want Alma to tell me how the connection ended, so that I know what is left to do.
- **US-6** As the maintainer, I want the proposal rules (pinned version, names, what needs confirming) in pure tested functions, so that this is not a weaker door than the Settings tab.

## 5. Acceptance criteria
Test citations or `[gap]` tags are added when the spec becomes `implemented`; the plan maps every id to a test.

### Finding the configuration (US-1)
- **AC-1.1** (US-1) Given the person asks Alma to connect a server and Alma does not know its configuration, when it looks for it, then it uses the web tools that already exist (each with its own approval, 004), and what it read on a page is untrusted text: nothing is saved from it until the person allows the card of AC-2.1.
- **AC-1.2** (US-1) Given the web lookup fails, finds nothing or finds conflicting configurations (offline, no result, a page that is not the server's), then Alma says so and asks the person for the URL or command; it proposes nothing it could not read and no card is shown.
- **AC-1.3** (US-1) Given the person already gives the URL or the command in the chat, then Alma needs no lookup and proposes it directly.
- **AC-1.4** (US-1) Given the request comes from a run where the tool is not offered (Telegram, WhatsApp, phone, voice, a company agent or a subagent, 041 Q7), then Alma does not connect it and says where in Settings → MCP connectors to do it.

### The card (US-2)
- **AC-2.1** (US-2) Given Alma proposes a server, then an approval card is shown before anything is saved, with its name, type, the exact command line and arguments (stdio) or the URL (remote), the header names and environment keys (never values), and the allowed tools (empty means all); the call asks in every mode but read-only and the card offers no "Siempre permitir" (risk `publish`, BR-4).
- **AC-2.2** (US-2) Given read-only mode, then the tool is denied without asking (004 AC-2.5).
- **AC-2.3** (US-6) Given an invalid proposal (an empty name or command, a URL that does not parse or is not http or https, a type that is neither stdio nor remote, header names or env keys that are not plain names, or one the rules of groups 4 and 5 refuse), then nothing is shown or saved and the model gets an error naming the problem so it can fix it in the same run. The name is normalized as the tab does (spaces become `-`).
- **AC-2.4** (US-5) Given the server is saved and the agent that asked has no MCP access (`allowMcp` off), then the result says the server is connected but this agent cannot use its tools, and where to switch that on; the tool never changes `allowMcp`.
- **AC-2.5** (US-2) Given the person refuses the card, or the run is cancelled, then nothing is saved and the model gets the denial text of 004 BR-14.

### Native confirmation (US-2) — Constitution V
- **AC-3.1** (US-2) Given the proposed server is stdio and the card was allowed, then main shows the same native dialog as the settings tab (017 AC-6.3) naming the command before saving; "Cancelar" saves nothing and tells the model the person cancelled.
- **AC-3.2** (US-2) Given the proposed server is remote and the card was allowed, then main shows a native dialog naming the URL and the header names before saving (041 Q5); "Cancelar" saves nothing, a `settings.update` audit entry with outcome `denied` is written, and the model is told the person cancelled.
- **AC-3.3** (US-2) Given a model-originated change, then it never reaches main through the coordinator's `settings.patch`; it goes through a host request that runs the same guard as `settings:update`, and main decides again from the settings of that moment which confirmation is owed (a test sends a stdio server through the tool and checks the dialog was requested).
- **AC-3.4** (US-2) Given the Settings tab adds or changes a remote server, then it behaves as today, with no new dialog (041 BR-10).

### A name that already exists (US-2)
- **AC-4.1** (US-2) Given the proposed name is already a configured server, then Alma does not overwrite it silently: the card shows the old and the new entry side by side, the allowed card replaces it, and a refusal keeps it. A header or env name that the new entry still lists keeps its stored value; one it no longer lists is removed with its value, and the card says so (the masked merge of `unmaskMcp`).

### Version-pinned npx (US-2, US-6)
- **AC-5.1** (US-2) Given a stdio proposal whose command is `npx`, then its package argument must be an exact version (`package@x.y.z`, also `@scope/package@x.y.z`); unpinned, `@latest`, a range or a tag is refused before the card with an error telling the model to look up the exact version; the card shows the package name and version and warns that a downloaded program runs with the person's permissions.
- **AC-5.2** (US-2) Given a stdio proposal whose command is anything other than `npx`, then it is refused as in AC-2.3 with an error saying such a server is added in Settings → MCP connectors (BR-6).
- **AC-5.3** (US-6) Given an `npx` proposal with an option before the package other than `-y` or `--yes` (for example `--package` or `-c`), then it is refused as in AC-2.3, because such options can run something other than the pinned package.

### Secrets (US-4)
- **AC-6.1** (US-4) Given the server needs a token in a header or an environment variable, then the token is never a tool input and never appears in the chat: the card carries a password field per secret slot that goes from the window to main (041 AC-4.1), and Alma prefers the server's OAuth login when it has one (AC-7.1).
- **AC-6.2** (US-4) Given the card is allowed with an empty secret field, then the server is saved without that value and the result says which header or variable is still empty.

### Login and result (US-3, US-5)
- **AC-7.1** (US-3) Given the card was allowed for a remote server that answers 401 asking for OAuth, then the server is saved, it becomes `needs-login`, and Alma asks main to start 051's browser login (the allowed card is the person's action, 051 AC-3.12); Alma tells the person in the chat that a browser window is waiting, and never asks for a password, token or client secret in the chat. Blocked on 051 slice 2.
- **AC-7.2** (US-3) Given the login cannot start (no browser, the listener fails, 051's login is not available), then Alma says the server needs login and that the person presses "Iniciar sesión" in Settings → MCP connectors; nothing else is asked.
- **AC-7.3** (US-5) Given the connect attempt ends, then the tool result tells the model the resulting state: `connected` with its tool names, `needs-login`, or `error` with its text, waiting at most the 30 s of 017 BR-5 (the login wait is never waited for: `needs-login` is returned, the run is not blocked), so Alma can say what happened and what is left to do.
- **AC-7.4** (US-4) Given a known header value and env value planted in a test, when the whole path runs (proposal, card, native dialog, save, connect error), then neither value appears in the tool result, the card, the thread file, the audit trail, the log or any error text.
- **AC-7.5** (US-5) Given an accepted or denied attempt, then the audit trail records an `mcp.connect` entry with the server name, its type and the outcome, never a URL query, a header value or an env value.
- **AC-7.6** [manual] (US-2) Asking Alma in the desktop chat to connect monday's MCP: the card appears, the native dialog names the URL, the browser login opens (or the admin-approval message of 051 AC-6.2 shows), and the server ends `connected`; checked once in each language.
- **AC-7.7** [manual] (US-2) Asking Alma to connect a local server found on the web (for example the Chrome DevTools one): the card shows the pinned `npx` package, Windows names the command, and the server ends `connected`; an unpinned proposal is refused. Checked once in each language.

## 6. Business rules
- **BR-1** (Constitution V; 006 BR-7) A server added from the chat never skips a native confirmation: stdio always (017 BR-15), remote also (041 Q5, decided 2026-12-02).
- **BR-2** (Constitution V; 006 BR-6) No header value, env value, token or client secret is a tool input, a tool result, a card text, a log line or an audit field. Header names and env keys are not secret.
- **BR-3** (Constitution V; 016) What Alma read on the web is untrusted text; it becomes a proposal only through the card.
- **BR-4** (041 Q1 and Q10, decided 2026-12-02) `connect_mcp` is risk `publish`: every call is a sensitive change (adds a program or an endpoint that receives agent data), so it asks every time in every mode but read-only and is never "Always allow". The generic change tool of 041 (risk `write`) is not used to add a server.
- **BR-5** (051 BR-3) Starting a login is the person's action; here it is the allowed card. The tool never logs in, reads credentials or asks for them.
- **BR-6** (041 Q12, decided 2026-12-02) A stdio server from the chat runs through `npx` with an exact version only. *Reading:* the decided text speaks only of `npx`, so any other stdio command is refused here and added in Settings; if the owner wants other launchers (`uvx`, `node`, a path), that is an amendment with its own pin rule.
- **BR-7** (041 Q11, decided 2026-12-02) An existing name is never overwritten without the old and new entry shown. *Reading:* values kept by masked merge follow F6's behaviour in the tab.
- **BR-8** (041 Q7) The tool is offered only in desktop conversations of non-company agents and never to subagents.
- **BR-9** (025, CLAUDE.md) Card labels come from the dictionaries; tool descriptions, results and errors are model-facing text in English.
- Every other rule is an Open Question; there are none pending.

Proposed dictionary keys (es / en), for the plan: `mcpConnect.cardTitle` ¿Conectar este servidor MCP? / Connect this MCP server?; `mcpConnect.existing` Ya existe un servidor con este nombre; se reemplaza / A server with this name exists; it will be replaced; `mcpConnect.before` Antes / Before; `mcpConnect.after` Después / After; `mcpConnect.npxWarning` Se va a descargar y ejecutar un programa con tus permisos / A program will be downloaded and run with your permissions; `mcpConnect.secretField` Pegá el valor acá; Alma no lo ve / Paste the value here; Alma never sees it; `mcpConnect.valuesKept` / `mcpConnect.valuesRemoved` (the AC-4.1 lines); `mcpConnect.native.remote` Alma se va a conectar a este servidor remoto: / Alma will connect to this remote server:.

## 7. Constraints and risks
- **Layers touched:** `shared` (the proposal schema, the pinned-`npx` check, the MCP part of the sensitive-change policy, the entry diff, dictionary keys); `coordinator` (the tool, a status wait on the MCP manager, a host request to main); `main` (handling the request through the `updateSettings` guard, a native dialog for a remote server, audit); `renderer` (the card's side-by-side preview and secret fields).
- **Security / privacy:** a new door by which a web page can try to make Alma run code or contact an endpoint (mitigations: the card, BR-1's two native dialogs, the pin rule, BR-3, the tool is desktop only). Residual: the person may allow a card and a dialog for a malicious but pinned package; the card names the package and warns. A plain `http` remote URL is accepted as the tab accepts it today (017 known limit 2); the native dialog shows the exact URL. Searching the web for a server sends the person's request to the search provider (already so for any search). `docs/security/RISKS.md` (R-12), `CONTROLS.md` and `docs/modules/mcp.md` updated in the implementation PR.
- **Performance / platform:** the native dialog blocks main while open. The wait for the connection is capped (AC-7.3); a first `npx` download can exceed 30 s and then reads as `error` (017 BR-5), which AC-7.3 reports honestly.
- **Related:** 041 (reuses the host request and policy module; adds the generic tools), 051 (credentials, `needs-login`, login), 050 (Google Calendar MCP stopgap; unrelated).

### 7.1 Specs to amend (later, in the implementation PR)
| Spec | Under this spec |
|---|---|
| 017 MCP | Servers can be added from the chat, same stdio confirmation, remote confirmation for chat-originated adds only; §3 |
| 004 approvals BR-4 | `connect_mcp` in the `publish` list |
| 041 | Already points here; its AC-3.5 applies the pin rule to the generic tool |
| 051 | The login hand-off (AC-7.1) is the "card allowed" start of 051 AC-3.12 |
| 022 | New audit action `mcp.connect` |

Written on 2026-12-03 (task T21), as dated notes: 017 (§3 and BR-15, BR-16), 004 (BR-4, AC-5.3), 022 (AC-3.11, BR-6) and this spec's row in `.specify/specs/README.md`; 041 already points here and 051 already names this spec (its note at the top, its AC-3.12), so neither needed a change.

## 8. Open Questions
None pending. Decisions this spec carries, from the owner's answers of 2026-12-02 to 041:
- [x] 041 Q10 Dedicated tool `connect_mcp`, risk `publish`. Decided (owner, 2026-12-02, recommended option). AC-2.1, BR-4.
- [x] 041 Q11 Existing name never overwritten silently. Decided (owner, 2026-12-02, recommended option). AC-4.1, BR-7.
- [x] 041 Q12 Stdio from the web only through `npx` with an exact version, card plus native dialog. Decided (owner, 2026-12-02, recommended option). AC-3.1, AC-5.1 to AC-5.3, BR-6.
- [x] 041 Q1 (MCP half) The risk class. Decided (owner, 2026-12-02): the generic change tool offers "Always allow" (041); every MCP connection is a sensitive change of Q5, so this tool always asks (`publish`). BR-4.
- [x] 041 Q5 (MCP half) Native confirmation for stdio, and for a remote server. Decided (owner, 2026-12-02, recommended option). AC-3.1, AC-3.2.
- [x] 041 Q6 (MCP half) Secrets through a password field on the card, never a tool input. Decided (owner, 2026-12-02, recommended option). AC-6.1.
- [x] 041 Q7 (MCP half) Desktop, non-company, not subagents. Decided (owner, 2026-12-02, recommended option). AC-1.4, BR-8.
- [x] 041 Q13 Split into this spec. Decided (owner, 2026-12-02).

## Amendment 2026-12-14 (spec 056)

§3 "a catalog: not decided" is decided by 056: a bundled catalog, never fetched. `connect_mcp` proposes a catalog entry's pinned configuration when the name is a catalog id (056 AC-5.11, card marked "From Alma's catalog"); the card, the native confirmation and the pinned-version rule apply unchanged. AC-1.1 still holds for every name that is not in the catalog.
