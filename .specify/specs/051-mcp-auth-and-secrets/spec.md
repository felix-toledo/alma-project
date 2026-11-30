---
status: draft
---

# 051 — MCP authentication (OAuth login) and secrets at rest

<!-- Written by `planner` on 2026-11-30 from the owner's requests (translated): (a) "If I ask Alma to connect to an MCP, I'd like it to do it by itself." (b) "MCPs like the monday board one ask for authentication — how is that handled?" He wants this handled properly.
The owner was not available for a grill-with-docs round; every undecided rule is an Open Question with a recommended default. Part (a) lives in spec 041 (Alma changes settings, slice 1 = connect an MCP server from the chat); this spec is what makes (a) work for servers that need a login, and closes a security gap found on the way (MCP header and env values are saved in plain text).
Amends 017 (MCP: OAuth was explicitly out of scope, BR-10 no reconnection, persistence line), 006 (a second kind of secret the window never receives) and 022 (audit kinds, controls). Related: 041 (the chat path that triggers the login), 050 (Google Calendar, written in parallel; may reuse the same loopback listener and credential store). -->

## 1. Summary
Remote MCP servers that need an account (monday.com, and most hosted services) can be connected the way the person expects: Alma shows the server as "needs login", the person presses "Log in", the system browser opens the service's consent page, and when they accept, the server connects. Alma keeps the login alive by itself (it refreshes the token) and says so plainly when it can no longer do that, instead of failing in silence. If the service does not let Alma register itself (monday asks the account admin to approve new connections), Alma says that in words and lets the person bring their own OAuth app. Tokens, client secrets and the values of MCP headers and environment variables are stored encrypted and are never shown back to the window, the model, the logs or the audit trail. A token the person already has (monday's personal API token) keeps working as a header, now stored encrypted.

## 2. Problem and goal
Facts (verified in code, installed packages and specs on 2026-11-30):
- `src/coordinator/mcp.ts` connects `http` servers with `StreamableHTTPClientTransport` and only static `headers` (`requestInit: { headers }`); stdio servers get `env`. 017 §3: "OAuth for remote servers, SSE fallback, MCP resources/prompts: not part of this feature"; `docs/modules/mcp.md` says OAuth is not implemented and there is no automatic reconnection (017 BR-10).
- A hosted server that wants OAuth answers 401; with no `authProvider` the transport throws `UnauthorizedError` and Alma shows the server as `error`. The person has no way forward except pasting a token by hand.
- The installed `@modelcontextprotocol/sdk` 1.32.1 already ships `OAuthClientProvider` (`client/auth.js`), and `StreamableHTTPClientTransport` accepts `authProvider`: it tries the stored token, refreshes it when expired, and throws `UnauthorizedError` when auth is required and no provider is given. It supports dynamic client registration and PKCE. What it does not do: open a browser, listen for the redirect, or store anything; those are the host's job.
- **Security gap.** MCP `headers` and `env` values are saved in plain text in `settings.json` and sent to the window with the public settings. `src/main/settings.ts` `save()` seals only `providers.*.apiKey` and `companySecrets`. 017 §7 and `docs/modules/mcp.md` (known issue 1) record it; 041 §2 notes these values "often hold tokens". This contradicts CLAUDE.md ("Secrets only encrypted (`safeStorage`)") and Constitution V.
- monday.com hosted MCP (`https://mcp.monday.com/mcp`) accepts `Authorization: Bearer <personal API token>` (works today with static headers) or OAuth 2.0 authorization code. For third-party clients, dynamic client registration needs the monday account admin to approve the new connection, or the client brings its own OAuth app (client id and secret). MCP calls count toward monday's daily API limit. Docs: https://developer.monday.com/api-reference/docs/mcp-api-token and https://developer.monday.com/api-reference/docs/mcp-dynamic-client-registration.
- The native confirmation of `src/main/guard.ts` `newCommands()` and the dialog in `updateSettings` (`src/main/index.ts`) cover only new or changed stdio commands. A remote server is never confirmed (017 BR-15).

Done means: a person can connect a login-protected remote MCP server with a browser login and no token copying; stays connected without re-login until the service revokes the access; sees "needs login" with a clear action when it does not; sees an actionable message when the service needs an admin or their own OAuth app; and no MCP credential of any kind sits in plain text on disk or reaches the window, the model or the logs.

## 3. Scope
**In:**
- Encrypting MCP `headers` and `env` values at rest, masking them toward the window and the model, migrating existing plain values, and keeping edits and the native confirmation correct when the window only holds masks.
- OAuth login for remote (`http`) MCP servers: discovery, dynamic client registration, bring-your-own client id and optional secret, authorization code with PKCE in the system browser, loopback redirect on 127.0.0.1, token exchange.
- Storing tokens and client registrations encrypted, separate from the server entry; automatic refresh; what happens when a token expires during a run or the refresh fails.
- A `needs-login` server state, its place in the MCP tab and the sidebar counter; "Log in", "Log in again", "Log out", "Cancel".
- Clear errors: login cancelled, timed out, denied, the service needs admin approval or the person's own app.
- A host request to start a login, usable from the window and from 041's connect-from-chat path.
- Automatic reconnection of dropped or failed remote servers (decision pending Q8).
- Audit entries and log rules; `docs/security/` and `docs/modules/mcp.md` updates.

**Out (and why):**
- Any agent tool that logs in, logs out or reads credentials: the person acts, the model never holds or triggers credentials (BR-3).
- The approval card and the model's "connect this server" path: `../041-alma-edits-settings/spec.md`; this spec only provides what that path calls.
- SSE fallback, MCP resources and prompts: still out (017 §3).
- Login on the phone, Telegram or the headless server: they have no local browser; see Q11.
- Per-tool OAuth scopes picker and consent customization: the service's consent page does that.
- monday-specific features (boards, rate-limit handling): a rate-limit answer reaches the model as an ordinary tool error (017 BR-13); nothing special is built.
- Secrets of providers, channels and companies: unchanged (006).
- `stdio` servers that run their own login flow in their own process: their tokens are theirs; Alma only protects the `env` it passes them.

## 4. Users and stories
- **US-1** As the person, I want the tokens I put in an MCP server's headers or environment stored encrypted and never shown back, so that a copy of `settings.json` or a screenshot of the tab does not leak my accounts.
- **US-2** As the person, I want to connect a hosted MCP server that needs an account by logging in in my browser, so that I do not have to find, copy and paste a token.
- **US-3** As the person, I want Alma to keep that login alive, and to tell me clearly when it cannot and what to press, so that an agent never fails with an unexplained error.
- **US-4** As the person, I want to log out of a server or log in again, so that I control which accounts Alma is signed into.
- **US-5** As the person, I want a clear message when the service needs its admin's approval, and a way to use my own OAuth app, so that I am not stuck on an opaque error.
- **US-6** As the person, I want to tell Alma "connect this MCP" and have it get as far as the browser login by itself, without ever asking me to paste a token into the chat.
- **US-7** As the maintainer, I want the decisions (what is an auth failure versus a network failure, what is masked, what a redirect must contain) in pure tested functions, so that the login is not a hole in the security model.
- **US-8** As the person, I want an audit trail of logins and logouts that never contains a token, so that I can see what was connected without exposing it.

## 5. Acceptance criteria
Draft criteria; those marked (pending Qn) use the recommended default. Test citations or `[gap]` tags are added at plan time. Needs an HTTP fixture server that speaks MCP and OAuth (017 §7: no test uses an http server today).

### Secrets at rest (US-1) — if a `/fix` lands first, AC-1.1 to AC-1.7 are satisfied by it and only checked here
- **AC-1.1** (US-1) Given an MCP server with header values or env values, when settings are saved, then in `settings.json` every header value and every env value is sealed with `safeStorage` (`enc:` form, as `providers.*.apiKey`); names (header names, env keys) stay readable. A test plants a known value and reads the file.
- **AC-1.2** (US-1) Given a `settings.json` written before this change with plain header and env values, when Alma starts, then the values are read, kept working, and rewritten sealed on the next save (the legacy-plaintext flag of `SettingsStore` marks it); no plain value remains on disk after that save.
- **AC-1.3** (US-1) Given any settings sent to the window (public settings, `settings:update` results, events), then every MCP header value and env value is replaced by a fixed mask; header names and env keys are kept. A test plants a known value and searches the whole payload. The window never receives the real value and there is no "reveal" (006 BR-6, Constitution V).
- **AC-1.4** (US-1) Given the person saves the server form with a masked value untouched, then the stored value is kept; given a retyped value, it replaces the stored one; given a removed line, it is deleted.
- **AC-1.5** (US-1) Given a stdio server whose only change is an `env` value (window shows masks), when the window saves, then the native confirmation is still asked, comparing the real stored values, never the masks (017 BR-15, Constitution V).
- **AC-1.6** (US-1) Given the system has no secure storage (006 behavior for keys), when MCP header or env values are saved, then they are not written to disk, they live for the session, and the person is told once, as for keys.
- **AC-1.7** (US-1) Given an `mcp.json` import (017 AC-5.x), when it carries header or env values, then they are saved sealed and the import box is cleared; and given any connection error or status text shown in the tab, then no configured header value, env value, token or client secret appears in it.
- **AC-1.8** (US-1) Given the read tool of 041, then header and env values arrive masked, using this spec's mask (041 AC-1.1, AC-1.2).

### Static headers keep working (US-2)
- **AC-2.1** (US-2) Given an `http` server whose headers include `Authorization` (for example monday's personal API token as `Bearer …`), when it connects, then no OAuth is attempted, no browser opens, and the header is sent on every request as today (017 AC-1.9).
- **AC-2.2** (US-2) Given that server answers 401, then its state is `error` with text saying the server rejected the saved credentials (not `needs-login`), and no browser opens.

### Login (US-2, US-6)
- **AC-3.1** (US-2) Given an enabled `http` server with no `Authorization` header and no stored credentials, when it answers 401 asking for OAuth, then its state is `needs-login` (pending Q1), it exposes no tools, no browser has opened, and the MCP tab and the sidebar show it as needing login.
- **AC-3.2** (US-2) Given a `needs-login` server, when the person presses "Log in", then Alma discovers the server's authorization metadata, registers itself (or uses the person's client, AC-6.1), opens the system browser at the authorization URL, and the row shows "waiting for the browser" with a "Cancel" button.
- **AC-3.3** (US-2) Given the person accepts in the browser, when the browser is redirected to the loopback address with a valid `code` and the same `state` Alma generated, then Alma exchanges the code (PKCE), stores the credentials (AC-3.9), the browser tab shows a short "you can close this tab" page, and the server connects and lists its tools.
- **AC-3.4** (US-2) Given a request to the loopback listener with a wrong or missing `state`, a different path, or a method other than GET, then it is answered with an error page, nothing is exchanged and the listener keeps waiting for the right one.
- **AC-3.5** (US-2) Given the person refuses at the service (an `error` such as `access_denied` comes back), then the server is `needs-login` with a "login cancelled" message and nothing is stored.
- **AC-3.6** (US-2) Given no redirect arrives before the limit of Q3, or the person presses "Cancel", then the listener is closed, the port is freed, and the server is `needs-login` with a "login timed out" or "cancelled" message.
- **AC-3.7** (US-2) Given the listener, then it binds only `127.0.0.1` (never `0.0.0.0`), accepts one valid callback and then closes (pending Q3 for the port).
- **AC-3.8** (US-2) Given the authorization URL, then it is opened only if it is `https` (or the same loopback host for a local test server) and passes Q6's host rule; otherwise login fails with an error and no browser opens.
- **AC-3.9** (US-1) Given a successful login, then the tokens and the client registration are stored sealed in the credential store (pending Q4), never in the server entry, never in the window, the thread, the log or the audit trail.
- **AC-3.10** (US-2) Given stored credentials, then they are bound to that server's name and URL origin; changing the URL or the name, or removing the server, deletes them, and they are never sent to another origin.
- **AC-3.11** (US-1) Given no secure storage, then a login still works for the session, tokens are not written to disk, and the person is told they will have to log in again after restarting.
- **AC-3.12** (US-6) Given a login is requested, then it starts only from the person's action (pending Q2): a click on "Log in", or the "connect this MCP" card of 041 that the person allowed. Never from a model tool call alone, never on app start, never after a failed refresh.
- **AC-3.13** (US-2) Given the login is started twice for the same server, then the first attempt is cancelled and only the new one is waiting (pending Q3).

### Refresh and expiry (US-3)
- **AC-4.1** (US-3) Given a stored access token that has expired and a valid refresh token, when the server connects or a tool is called, then the token is refreshed, the new tokens (including a rotated refresh token) are stored, the call succeeds, and nothing changes on screen.
- **AC-4.2** (US-3) Given an access token that expires while an agent run is calling that server, when the server answers 401, then the call is retried once after a refresh; if it succeeds, the run never notices.
- **AC-4.3** (US-3) Given the refresh fails because the grant is no longer valid (revoked, refresh token expired, `invalid_grant`), when that happens mid-run, then the stored tokens are dropped, the server becomes `needs-login`, its tools disappear, the tool call returns this error to the model and the run continues: `MCP server "<name>" needs the person to log in again. Ask them to open Settings > MCP connectors and press "Log in". Do not ask for a token.` No browser opens.
- **AC-4.4** (US-3) Given the refresh fails because of the network or a server error (offline, timeout, 5xx), then the server becomes `error` (not `needs-login`), the tokens are kept, and a later attempt (Q8 or "Reconectar") can succeed without a login.
- **AC-4.5** (US-3) Given several calls to the same server find the token expired at once, then exactly one refresh request is sent and all calls use its result (refresh tokens may rotate).
- **AC-4.6** (US-3) Given a server fell to `needs-login` while Alma runs unattended (a routine, an initiative), then the sidebar shows it and a one-time in-app notice appears (pending Q10); nothing is sent to Telegram or WhatsApp.

### Log out and log in again (US-4)
- **AC-5.1** (US-4) Given a connected OAuth server, when the person presses "Log out", then the tokens are deleted, the server becomes `needs-login` with no tools, and the other servers are untouched; the registration is kept or deleted and the token revoked at the service as Q5 says.
- **AC-5.2** (US-4) Given a server that was logged in before, when it is `needs-login`, then the button reads "Log in again"; when the new login succeeds, the old credentials are replaced only then, never before.
- **AC-5.3** (US-4) Given "Quitar" on a server, then its credentials (tokens, registration, client secret) are deleted with it.

### Own OAuth app and admin approval (US-5)
- **AC-6.1** (US-5) Given a server entry with a client id (and optionally a client secret), when the person logs in, then Alma uses that client and does not try dynamic registration; the secret is sealed, masked toward the window, and a saved secret is never shown again.
- **AC-6.2** (US-5) Given the service rejects dynamic registration (an HTTP error from the registration endpoint, or no registration endpoint) and no client id is set, when the person presses "Log in", then the server is `needs-login` with this message in the person's language: the service does not let Alma register itself; ask the account admin to approve the connection, or enter your own OAuth app's client id; and the client id and secret fields are shown in that row.
- **AC-6.3** (US-5) Given a client id of the person, then the row shows the redirect address Alma uses, to copy into the OAuth app's settings (pending Q3).
- **AC-6.4** (US-5) Given a dynamic registration the service accepted but whose consent page says the admin must approve it, then the person sees the service's own page in the browser; Alma has no way to know and shows "waiting" until timeout (AC-3.6).

### Reconnection (pending Q8)
- **AC-7.1** (US-3) Given an `http` server that drops or fails for a network or server reason (not `needs-login`), then Alma retries on the schedule of Q8, shows `connecting` during each attempt and stops after the last one with `error`; a stdio server is never retried automatically; a `needs-login` server is never retried (nothing would change).
- **AC-7.2** (US-3) Given a server being retried, when the person presses "Reconectar", edits or removes it, then the pending retries are cancelled and no stale attempt is shown (017 AC-3.6).

### Audit and logs (US-8)
- **AC-8.1** (US-8) Given a login that started, succeeded, failed, was cancelled or timed out, a logout, and a refresh failure that sent a server to `needs-login`, then each writes an audit entry (kinds pending Q7) with the server name as target and the outcome; never a URL with a query, a code, a `state`, a token, a client secret or a header value.
- **AC-8.2** (US-8) Given a known token, a known code and a known client secret planted in a test, when a full login, refresh and logout run, then none of them appears in the audit trail, the log output, any error text or status, any message to the window, or any thread file.

### UI and policy (US-5, US-7)
- **AC-9.1** [manual] (US-2) The MCP tab shows a `needs login` badge with a "Log in" (or "Log in again") button, a "waiting for the browser" row with "Cancel", a "Log out" button on a logged-in OAuth server, and the optional client id and secret fields in an "advanced" fold of the remote form. Checked by connecting a real OAuth server, logging in, logging out, and reading the rows in both languages.
- **AC-9.2** [manual] (US-2) The sidebar says "MCP: N conectado(s)", then " · N con error", then " · N necesitan iniciar sesión" for the states that apply (017 AC-4.6 extended).
- **AC-9.3** (US-7) Given a failure while connecting, then a pure exported function classifies it as one of: needs-login (401 with OAuth, or refresh grant invalid), rejected-credentials (401 with a static `Authorization`), registration-rejected, network-or-server (retryable), or other; it is tested for each, including a 401 inside a refresh and a transport that wraps errors.
- **AC-9.4** (US-7) Given a callback URL, a masked-values merge and the state of a header map, then the loopback validation (`state`, path, method), the merge of a masked save (AC-1.4) and the mask itself are pure exported functions tested without the SDK.
- **AC-9.5** [manual] (US-2) Against monday.com: (1) a personal API token in an `Authorization` header connects and lists tools; (2) the OAuth login either completes or, if the account admin has not approved the connection, shows AC-6.2's message; (3) with an own OAuth app (client id and secret) the login completes.

### Documentation (US-8)
- **AC-10.1** [manual] The same PR updates `docs/security/RISKS.md` (R-12 and a new row for MCP credentials in plain text, now mitigated, and for a hostile server that tries to phish through the consent page or point discovery at private hosts), `docs/security/CONTROLS.md` (sealed header/env values, loopback-only listener, no secret to window/model/log/audit), `docs/security/PRIVACY.md` (the system browser is sent to the service's consent page; tokens stored encrypted; what the service sees), `docs/modules/mcp.md` and `docs/references/settings.md` / `data.md` (no longer "plain text"; OAuth now implemented; reconnection per Q8). Checked by reading them against the code.

## 6. Business rules
- **BR-1** (Constitution V; 006 BR-6) No MCP credential (header value, env value, access or refresh token, authorization code, client secret) is returned to the window, shown in any text, sent to a model, logged, audited or put in a thread. Header names and env keys are not secret.
- **BR-2** (Constitution V; CLAUDE.md) Every MCP header value, env value, token and client secret is stored only sealed with `safeStorage`; with no secure storage it lives only in the session (006 behavior for keys). All header and env values are sealed, not only ones that look like secrets, because a name cannot tell whether a value is a token.
- **BR-3** (Constitution V) Logging in or out is something the person does. No agent tool logs in, logs out, reads, creates or edits OAuth credentials; the model never sees a token. A login started from 041's chat path counts as the person's action only through the approval card they allowed (Q2).
- **BR-4** (OAuth 2.1 and the MCP authorization spec, external standards) The login is authorization code with PKCE; the callback is accepted only with the `state` Alma generated; the redirect is loopback only (`127.0.0.1`), never a custom scheme or a remote address; the authorization and token endpoints are `https`.
- **BR-5** (017 BR-9) Credentials are never part of the server entry that `sync` compares, so a token refresh never closes and reconnects the server and never triggers the native confirmation.
- **BR-6** Credentials are bound to the server's name and the origin of its URL; a token is only ever sent to the origin that issued it. Removing a server or changing either deletes them.
- **BR-7** An `http` server with an `Authorization` header configured is a static-token server: Alma never starts OAuth for it (a 401 is a rejected credential). A server without one may become `needs-login`.
- **BR-8** (017 BR-8 extended) Only `connected` servers contribute tools; `needs-login` contributes none, like `error`.
- **BR-9** A refresh failure is told apart: a grant no longer valid is `needs-login` and drops the tokens; a network or server failure is `error` and keeps them.
- **BR-10** (017 BR-15, unchanged) The native confirmation still covers stdio commands only; this spec adds no confirmation (adding a remote server is 041 Q5's decision).
- **BR-11** (Constitution I) Every other rule is an Open Question below.

Proposed dictionary keys (es / en), for the plan: `mcp.state.needsLogin` Necesita iniciar sesión / Needs login; `mcp.login` Iniciar sesión / Log in; `mcp.loginAgain` Iniciar sesión de nuevo / Log in again; `mcp.logout` Cerrar sesión / Log out; `mcp.loginWaiting` Esperando al navegador… / Waiting for the browser…; `mcp.loginCancel` Cancelar / Cancel; `mcp.loginDone` Listo, ya podés cerrar esta pestaña. / Done, you can close this tab; `mcp.loginDenied`, `mcp.loginTimedOut`, `mcp.loginCancelled`, `mcp.credentialsRejected`; `mcp.registrationRejected` (the AC-6.2 message); `mcp.clientId`, `mcp.clientSecret`, `mcp.redirectUri`, `mcp.advanced`; `mcp.sidebar.needsLogin` N necesitan iniciar sesión / N need login; `mcp.noSecureStorage`. The model-facing error of AC-4.3 is English only (BR-7 of 041).

## 7. Constraints and risks
- **Layers touched:** `shared` (the new `needs-login` state in `McpServerStatus`, optional client id and secret in the http server entry, the failure classifier, mask and masked-merge functions, the callback validator, dictionary keys); `coordinator` (`mcp.ts`: an `OAuthClientProvider` per server, status mapping, refresh coalescing, retry schedule per Q8); `main` (sealing and unsealing header/env values in `settings.ts`, the credential store, the loopback listener and opening the browser, because `electron`/`safeStorage` and `shell` live there; new host requests `mcp.login`, `mcp.logout`, `mcp.cancelLogin`; masked public settings); `renderer` (McpTab, Sidebar, an in-app notice). The coordinator never imports `electron`; it asks main to open the browser, listen, and read and write sealed credentials.
- **Security / privacy:** no new agent tool, so no new `ToolRisk`; MCP tools stay `exec` (017 BR-11). New attack surface: a local listener (loopback only, one callback, short life), a browser opened at a URL that comes from a server's metadata (Q6 and AC-3.8), and a credential store. A hostile server can send the person to a convincing consent page and can advertise private-network endpoints in its metadata (Q6). The consent page is the service's, not Alma's; the person sees the service's domain in the browser. Closes the plain-text token gap (R-12 text, `docs/modules/mcp.md` known issue 1). New third-party flow: the browser and the person's account at the service; `docs/security/PRIVACY.md` updated in the same PR (AC-10.1).
- **Performance / platform:** Windows firewall prompt: a listener on `127.0.0.1` normally does not trigger it; if it does in testing, the plan says so. A fixed port (Q3) can be busy; the plan decides the failure message. `shell.openExternal` runs in main only. Header and env sealing makes `settings.json` rewrite on every save as for keys; `safeStorage` is unavailable on some systems (AC-1.6, AC-3.11).
- **Related:** 041 (the model path: `connect_mcp` or the generic change tool triggers the login by asking main, and its read tool uses this mask); 050 (Google Calendar, parallel): the loopback listener and the sealed credential store are generic OAuth plumbing and may be shared; this spec decides nothing for 050 and the store's name and key shape are left to the plan so 050 can reuse them; 048 headless (Q11).
- **Proposed delivery order** (each a slice that can ship alone): (1) AC-1.x, secrets at rest, possibly as a `/fix` first; (2) needs-login, login, refresh and log out (AC-2.x to AC-5.x, AC-8.x, AC-9.x) with dynamic registration; (3) own OAuth app and the admin-approval message (AC-6.x); (4) reconnection (AC-7.x, after Q8). monday's personal token works the moment slice 1 lands.

### 7.1 Specs to amend (later, in the implementation PR)
| Spec | Under this spec |
|---|---|
| 017 MCP §3 | Remove "OAuth for remote servers" from Out; keep SSE fallback, resources, prompts out |
| 017 BR-8, AC-4.1, AC-4.6, `McpServerStatus` | New state `needs-login`; badges and sidebar text |
| 017 BR-10, AC-3.2 | Automatic reconnection per Q8 (replaces "not reconnected automatically") |
| 017 §7 Persistence, BR-1 | Header and env values are sealed; the http entry gains optional client id and secret |
| 006 BR-6, AC-2.x | A second family of secrets the window never receives (MCP values and credentials) |
| 022 audit and controls | New audit kinds (Q7); MCP credentials covered by the secrets control |
| 041 AC-1.1, §7 | Same mask; the login triggered from the chat path (its slice 1) |

## 8. Open Questions
- [ ] Q1 How a server becomes OAuth. Recommended: automatic: an `http` server with no `Authorization` header that answers 401 asking for OAuth becomes `needs-login`; no switch on the form. Options: an explicit "Authentication: none / token header / log in" selector on the form (clearer, one more control; and 041's card must ask for it).
- [ ] Q2 Who may start a login. Recommended: only the person's click on "Log in" / "Log in again", or immediately after the person allowed a 041 "connect this MCP" card for that server (the card is their consent); never from a model tool alone, never at app start, never after a failed refresh (those only show `needs-login`). Options: always require the click, even after the card; allow the first login at app start for servers already configured.
- [ ] Q3 Loopback redirect: port, time limit, concurrency. Recommended: a random free port on `127.0.0.1` for dynamic registration; for a person's own OAuth app a single fixed port, chosen at plan time and shown in the row to copy, because providers (monday among them) register one exact redirect address; the login waits at most 5 minutes; a second "Log in" for the same server cancels the first. Options: always fixed; time limit 2 or 10 minutes; refuse a second attempt while one waits.
- [ ] Q4 Where credentials live. Recommended: a separate sealed credential store in the user data folder (not `settings.json`), keyed by server name and URL origin, generic enough for 050 to reuse; it must stay out of the server entry so a refresh does not reconnect the server (BR-5). Options: sealed fields inside `settings.json` (simpler, but every refresh rewrites settings and pushes them to the coordinator); the Windows Credential Manager (a new dependency: would need an ADR).
- [ ] Q5 What "Log out" removes. Recommended: delete the tokens, and ask the service to revoke them on a best-effort basis when it publishes a revocation endpoint (a failure does not block the logout); keep the client registration so a later login does not ask an account admin to approve again; "Quitar" deletes everything. Options: delete everything including the registration on every logout; local delete only, never call the service.
- [ ] Q6 URLs that come from the server's metadata (discovery, registration, authorization, token, revocation). Recommended: they must be `https` and not a private, loopback or link-local host, reusing the host check of the web tools (`isPrivateHost`), unless the MCP server's own URL is itself on a private or loopback host (a self-hosted server), in which case only that same host is allowed. Options: no restriction beyond `https`; also an allowlist of known providers.
- [ ] Q7 Audit granularity. Recommended: audit login started, succeeded, failed or cancelled, logout, and a refresh failure that sends a server to `needs-login`; do not audit each successful refresh (noise); kinds `mcp.login`, `mcp.logout` with outcome, target the server name. Options: also each refresh; only logins and logouts.
- [ ] Q8 Automatic reconnection (017 BR-10 says none). Recommended: for `http` servers in `error` for a network or server reason, or that dropped, retry with backoff 5 s, 30 s, 2 min, 10 min, then stop at `error` (the person can press "Reconectar"); never for stdio servers (a crashing local program in a loop) and never for `needs-login`. Options: no automatic reconnection at all (keep BR-10; the owner's request does not ask for it); also retry when an agent calls a server that is down; retry forever every 10 minutes.
- [ ] Q9 Scopes requested at login. Recommended: whatever the server advertises in its challenge or metadata, no more, and no scope picker in Alma. Options: let the person narrow the scopes in the advanced fold.
- [ ] Q10 Telling the person a server needs login while Alma runs unattended. Recommended: the sidebar state plus a one-time in-app notice when the window is open; nothing outside the app. Options: also a Telegram message to the paired owner (it would say a server is down, no secret); no notice beyond the sidebar.
- [ ] Q11 Where a login may run. Recommended: only in the desktop window; from the phone (026/027), Telegram, WhatsApp and the headless server (048) a `needs-login` server only reports that the person has to log in on the desktop. Options: from the phone with the approve scope (the browser would open on the PC while the person is away); in headless, a device-code style login (not every service supports it).
