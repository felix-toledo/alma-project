# 051 — Plan

<!-- Spec 051 is `ready` (Q1 to Q11 decided by the owner on 2026-12-02, all recommended, plus the non-technical-user context). Contracts and signatures only; no logic. AC-x.y, BR-n and Qn are the spec's. Written by `planner` on 2026-12-02 without web access: SDK facts below come from the installed `@modelcontextprotocol/sdk` 1.32.1 type declarations and are confirmed by the spike T0 before anything depends on them. -->

## 1. Approach
Split by what each layer may touch (ADR 0024). **`main`** owns the loopback listener, the call to the system browser and a new sealed **credential store**; the **coordinator** owns the protocol: one SDK `OAuthClientProvider` per remote server, in two modes. A **passive** provider (used at start-up, on sync and on every refresh) can read stored credentials and refresh them but can never register or open a browser; it only turns a 401 into `needs-login`. An **interactive** provider exists only for the lifetime of a login the person started (`McpManager.login`). Every decision is a pure function in `shared` (callback validation, URL guard, failure classifier, retry schedule, slot key, notice rule). Refresh coalescing and the metadata URL guard are one `fetch` wrapper handed to the transport, so the SDK needs no patching. The generic pieces (listener, credential store, URL guard, callback validator, slot key) take no MCP types, which is what lets 052 reuse them (AC-9.6).

Rejected: (a) credentials as sealed fields in `settings.json` (every refresh would rewrite settings and reconnect the server, BR-5); (b) Windows Credential Manager (a native dependency, no gain over DPAPI; ADR 0024); (c) a `login` agent tool for 041's chat path (BR-3: the model must not be able to start a login; 041 calls the coordinator's own `McpManager.login` after its card is allowed); (d) one `auth()` call at connect time with the SDK's default behavior (it would open the browser or register a client at app start, breaking AC-3.1 and AC-3.12); (e) a copy-the-link fallback (out of scope, spec §3).

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | NEW `src/shared/oauth.ts` (constants, `loopbackRedirectUrl`, `validateCallback`, `isAllowedOAuthUrl`, `credentialSlot`, `classifyMcpFailure`, retry schedule, `loginNotices`, `mcpSidebarSummary`); NEW `src/shared/private-host.ts` (`isPrivateHost` moved from `coordinator/tools/web.ts`); `src/shared/types.ts` (`McpServerStatus`, `McpLoginView`, http `clientId`/`clientSecret`, requests `mcp.login` / `mcp.logout` / `mcp.cancelLogin`, host requests); `src/shared/mcp-secrets.ts` (also masks and unmasks `clientSecret`); `src/shared/i18n/{es,en}/{channels,coordinator,tools,shell}.ts` (keys of §3.7) | pure rules used by `main`, the coordinator and the window |
| coordinator | NEW `src/coordinator/mcp-oauth.ts` (provider factory, `guardedFetch`, revocation); `src/coordinator/mcp.ts` (modes, `login`/`logout`/`cancelLogin`, status mapping, retry, credential cleanup on sync, 401 mapping in `call`); `src/coordinator/index.ts` (the three requests, audit entries, host port); `src/coordinator/agent.ts` (`ctx.mcp` narrowed to `McpToolPort`); `src/coordinator/tools/web.ts` (re-exports `isPrivateHost`) | the SDK client and the agent loop are here |
| main | NEW `src/main/oauth/credentials.ts`, NEW `src/main/oauth/loopback.ts`; `src/main/index.ts` (host request handlers `oauth.*` and `credential.*`; no other change); `src/main/secrets.ts` only if the seal/open helpers of `settings.ts` are private and must be shared (T15 decides, no behavior change) | `electron` (`safeStorage`, `shell`) and a listening socket live here |
| renderer | `src/renderer/src/components/SettingsDialog.tsx` (McpTab: badge, buttons, advanced fold, help), `Sidebar.tsx` (third count), `src/renderer/src/lib/state.ts` (status already flows; adds the notice set), `App.tsx` (toast on `loginNotices`) | UI only; the decisions are `shared` functions |
| tests | NEW `tests/fixtures/oauth-mcp-server.ts` (HTTP fixture that speaks MCP over streamable HTTP and a small OAuth server) and the files of §6 | no test uses an HTTP MCP server today (017 §7) |

No new arrow breaks `docs/architecture.md`: `shared/oauth.ts` and `shared/private-host.ts` import nothing; the coordinator never imports `electron` (it asks `main` through host requests); `main` never imports the coordinator; `src/main/oauth/*` and `src/shared/oauth.ts` import no MCP type (AC-9.6, checked by a source test). `tests/architecture.test.ts` gets a rule with a negative fixture for that last point (T38).

## 3. Contracts
Signatures only.

### 3.1 Types (`src/shared/types.ts`)
```ts
export type McpLoginReason =
  | 'cancelled' | 'denied' | 'timed-out' | 'expired'
  | 'registration-rejected' | 'browser-failed' | 'port-busy'

export interface McpLoginView {
  waiting: boolean            // a login is waiting for the browser (AC-3.2)
  reason?: McpLoginReason     // why the last attempt ended; drives the plain message
  hadLogin: boolean           // "Log in again" instead of "Log in" (AC-5.2)
  loggedIn: boolean           // credentials are stored: shows "Log out" (AC-9.1)
  needsOwnApp: boolean        // registration was rejected: opens the advanced fold (AC-6.2)
  redirectUrl?: string        // the fixed own-app address, set when a client id exists or needsOwnApp (AC-6.3)
}

export interface McpServerStatus {
  name: string
  state: 'disabled' | 'connecting' | 'connected' | 'error' | 'needs-login'   // + needs-login
  error?: string
  tools: { name: string; description?: string }[]
  login?: McpLoginView        // present only for http servers
}

// McpServerConfig, http variant, gains (both optional):
//   clientId?: string
//   clientSecret?: string     // sealed on disk and masked toward the window like a header value (AC-6.1)

// RequestEnvelope methods (renderer -> main -> coordinator, same path as 'mcp.reconnect'):
//   { method: 'mcp.login'; name: string } | { method: 'mcp.logout'; name: string } | { method: 'mcp.cancelLogin'; name: string }
```

### 3.2 Host requests (coordinator -> main; replies follow the existing `host.reply` convention)
```ts
// HostRequest additions
| { action: 'oauth.listen'; loginId: string; port: 'any' | number }
    // reply: { ok: true; redirectUrl: string } | { ok: false; reason: 'port-busy' }
| { action: 'oauth.authorize'; loginId: string; url: string; state: string; serverUrl: string }
    // main re-checks `isAllowedOAuthUrl(url, serverUrl)`, opens the browser, waits for ONE valid callback or the 5-minute limit
    // reply: { ok: true; code: string } | { ok: false; reason: 'denied' | 'timed-out' | 'cancelled' | 'browser-failed' | 'bad-url' }
| { action: 'oauth.cancel'; loginId: string }
| { action: 'credential.get'; slot: string }              // reply: { value: string | null }  (JSON text, already opened)
| { action: 'credential.set'; slot: string; value: string }
| { action: 'credential.delete'; slot: string }
| { action: 'credential.deleteWhere'; prefix: string }     // slots starting with the prefix, e.g. 'mcp:monday@'
```
`oauth.listen` binds first so the redirect address exists before the provider builds the authorization URL; `oauth.authorize` then opens the browser. One listener per `loginId`; `oauth.cancel` and a second `oauth.listen` for the same server close the previous one (AC-3.13).

### 3.3 Pure functions (`src/shared/oauth.ts`; exported, tested without the SDK)
```ts
export const OAUTH_CALLBACK_PATH = '/oauth/callback'
export const OAUTH_LOGIN_TIMEOUT_MS = 300_000                 // Q3
export const OAUTH_FIXED_PORT: number                          // §9 item 1; shown to the person, registered once in their own app
export function loopbackRedirectUrl(port: number): string      // always `http://127.0.0.1:<port>/oauth/callback` (AC-3.15, BR-4)

export type CallbackVerdict =
  | { kind: 'code'; code: string }
  | { kind: 'denied'; error: string }                          // `error=` from the service (AC-3.5)
  | { kind: 'reject'; status: 400 | 404 | 405 }                // wrong/missing state, other path, not GET (AC-3.4): keep waiting
export function validateCallback(input: { method: string; url: string; expectedState: string }): CallbackVerdict

export function isAllowedOAuthUrl(candidate: string, serverUrl: string): boolean   // BR-13 (uses isPrivateHost)
export function credentialSlot(kind: string, name: string, serverUrl: string): string  // e.g. 'mcp:monday@https://mcp.monday.com' (BR-6)
export function slotOrigin(slot: string): string

export type McpFailureKind = 'needs-login' | 'rejected-credentials' | 'registration-rejected' | 'network-or-server' | 'other'
export function classifyMcpFailure(
  error: unknown,
  ctx: { phase: 'connect' | 'refresh' | 'login' | 'call'; hasAuthHeader: boolean; hadTokens: boolean }
): McpFailureKind   // duck-typed on name/code/status/cause chain (the SDK is not imported into shared); AC-9.3
export const MCP_RETRY_DELAYS_MS: readonly [5_000, 30_000, 120_000, 600_000]   // Q8
export function nextRetryDelay(attempt: number): number | undefined            // undefined after the last
export function shouldAutoRetry(config: McpServerConfig, kind: McpFailureKind): boolean  // http + network-or-server only (AC-7.1)

export function loginNotices(
  prev: McpServerStatus[], next: McpServerStatus[], noticed: ReadonlySet<string>
): { names: string[]; noticed: Set<string> }                    // one notice per server per session; cleared when it logs in (AC-4.6, Q10)
export function mcpSidebarSummary(servers: McpServerStatus[]): { connected: number; failing: number; needsLogin: number }  // AC-9.2
export function redactSecrets(text: string, secrets: readonly string[]): string   // strips known values from error text before it becomes a status (AC-1.7, AC-8.2)
```
`classifyMcpFailure` rules (each is a test case): `UnauthorizedError` or 401 with `hasAuthHeader` -> `rejected-credentials`; with no auth header -> `needs-login`; OAuth error code `invalid_grant`, `invalid_client` or `unauthorized_client` during `refresh` or `call` -> `needs-login`; HTTP error from the registration endpoint or "does not support dynamic client registration" during `login` -> `registration-rejected`; `ECONNREFUSED`, `ENOTFOUND`, `ETIMEDOUT`, fetch failure, abort by timeout, any 5xx, 408 and 429 -> `network-or-server`; a wrapped error is judged by its `cause` chain, innermost match wins; anything else -> `other`.

`isAllowedOAuthUrl`: `https` and a public host; if `serverUrl` itself is a private or loopback host, only that exact host (and `http` is accepted for it, so the fixture and self-hosted servers work); no credentials in the URL (`user:pass@`).

`mcp-secrets.ts` keeps its shape: `mapMcpSecrets`, `maskMcp`, `unmaskMcp` also cover `clientSecret` of http entries.

### 3.4 `main` (`src/main/oauth/`)
```ts
// credentials.ts
export interface CredentialStore {
  get(slot: string): string | undefined
  set(slot: string, value: string): void          // throws nothing; with no secure storage keeps it in memory only
  delete(slot: string): void
  deleteWhere(prefix: string): void
  readonly persistent: boolean                    // false when safeStorage is unavailable (AC-3.11)
}
export function createCredentialStore(deps: {
  file: string
  seal(text: string): string | undefined          // undefined when encryption is unavailable
  open(cipher: string): string | undefined
}): CredentialStore

// loopback.ts
export type AuthorizeResult =
  | { ok: true; code: string }
  | { ok: false; reason: 'denied' | 'timed-out' | 'cancelled' | 'browser-failed' | 'bad-url' }
export interface Loopback {
  listen(loginId: string, port: 'any' | number): Promise<{ ok: true; redirectUrl: string } | { ok: false; reason: 'port-busy' }>
  authorize(input: { loginId: string; url: string; state: string; serverUrl: string }): Promise<AuthorizeResult>
  cancel(loginId: string): void
}
export function createLoopback(deps: {
  openExternal(url: string): Promise<void>
  timeoutMs: number
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
}): Loopback
```
The listener is an `http` server bound to `127.0.0.1` only; it answers each request with `validateCallback`'s verdict (an error page for `reject`, the short «you can close this tab» page for the accepted one) and closes after one accepted callback, a timeout, a cancel or a `bad-url`.

### 3.5 Coordinator (`src/coordinator/mcp-oauth.ts`, `mcp.ts`)
```ts
export interface OAuthHostPort {                   // implemented over `host.request`; faked in tests
  listen(loginId: string, port: 'any' | number): Promise<{ ok: true; redirectUrl: string } | { ok: false; reason: 'port-busy' }>
  authorize(input: { loginId: string; url: string; state: string; serverUrl: string }): Promise<AuthorizeResult>
  cancel(loginId: string): void
  credentials: { get(slot: string): Promise<string | null>; set(slot: string, value: string): Promise<void>; delete(slot: string): Promise<void>; deleteWhere(prefix: string): Promise<void> }
}

export function createMcpAuthProvider(opts: {
  mode: 'passive' | 'interactive'                  // passive: no saveClientInformation, no redirectToAuthorization (they throw a LoginRequired sentinel)
  name: string; serverUrl: string
  client?: { clientId: string; clientSecret?: string }   // the person's own app (AC-6.1); absent = dynamic registration
  redirectUrl: string | undefined                  // passive: undefined; interactive: from oauth.listen
  host: OAuthHostPort
  loginId: string
  now(): number
}): OAuthClientProvider                            // from the SDK; tokens() carries `expires_at` kept by this provider

export function guardedFetch(serverUrl: string, base: typeof fetch): typeof fetch
// every URL through isAllowedOAuthUrl (BR-13); redirects followed manually, at most 3 hops, each re-checked;
// concurrent POSTs to a token endpoint with the same refresh_token share one request and each gets response.clone() (AC-4.5)

export function revokeBestEffort(opts: { revocationEndpoint?: string; token: string; clientId?: string; fetch: typeof fetch }): Promise<void>  // never throws (Q5)

export type McpToolPort = Pick<McpManager, 'toolSpecs' | 'has' | 'call'>   // what agents get as ctx.mcp (BR-3)

// McpManager additions (constructor gains an optional `deps`: host port, fetch, scheduler, now, audit, clientVersion)
login(name: string): Promise<void>        // the only way a browser opens; callers: the `mcp.login` request and 041's allowed card
logout(name: string): Promise<void>
cancelLogin(name: string): void
```
Status mapping (all through `classifyMcpFailure`): connect failure -> `needs-login` (no auth header, no tokens or an unrefreshable grant) / `error` (everything else, with the plain text from the dictionary, never the raw SDK message when it could contain a secret: the raw text is passed through `redactSecrets`, §7); `login.reason` is set from the reason of the last ended login attempt and cleared on success.

### 3.6 Fixture (`tests/fixtures/oauth-mcp-server.ts`)
`startOAuthMcpServer(options)` returns `{ url, stats, stop() }`. Options: `auth: 'none' | 'static-bearer' | 'oauth'`, `dynamicRegistration: boolean | 'rejects'`, `tokenTtlMs`, `refresh: 'ok' | 'invalid_grant' | 'server-error' | 'slow'`, `revocation: 'ok' | 'fails' | 'absent'`, `consent: 'accept' | 'deny'`. `stats` counts every endpoint hit (`registrations`, `refreshes`, `revocations`, `mcpRequests`, `discovery`) so tests assert "exactly one refresh" and "zero registrations". The MCP side uses the SDK's server classes (`McpServer`, `StreamableHTTPServerTransport`) with one tool `ping`. It binds `127.0.0.1` (BR-13 allows that for a self-hosted server). A helper `fakeBrowser(fixture)` stands in for the system browser: it follows the authorization URL and then calls the loopback redirect with the `code` and `state`.

### 3.7 Dictionary keys (`src/shared/i18n/{es,en}`)
| Key | es | en |
|---|---|---|
| `mcp.state.needsLogin` | Necesita iniciar sesión | Needs login |
| `mcp.login` / `mcp.loginAgain` / `mcp.logout` | Iniciar sesión / Iniciar sesión de nuevo / Cerrar sesión | Log in / Log in again / Log out |
| `mcp.loginWaiting` / `mcp.loginCancel` | Esperando al navegador… / Cancelar | Waiting for the browser… / Cancel |
| `mcp.loginDone` | Listo, ya podés cerrar esta pestaña. | Done, you can close this tab. |
| `mcp.login.reason.denied` | Cancelaste el inicio de sesión en el navegador. | You cancelled the login in the browser. |
| `mcp.login.reason.cancelled` | Cancelaste el inicio de sesión. | You cancelled the login. |
| `mcp.login.reason.timedOut` | Se acabó el tiempo: no terminaste el inicio de sesión en 5 minutos. Probá de nuevo. | Time ran out: the login was not finished within 5 minutes. Try again. |
| `mcp.login.reason.expired` | Tu sesión en este servicio ya no sirve (la cerraste o venció). Iniciá sesión de nuevo. | Your login to this service no longer works (it was ended or expired). Log in again. |
| `mcp.login.reason.registrationRejected` | Este servicio no deja que Alma inicie sesión por sí sola. Pedile a quien administra tu cuenta que apruebe la conexión, o usá tu propia aplicación (las instrucciones están abajo). | This service does not let Alma log in on its own. Ask whoever manages your account to approve the connection, or use your own app (the instructions are below). |
| `mcp.login.reason.browserFailed` | Alma no pudo abrir tu navegador. Probá de nuevo. | Alma could not open your browser. Try again. |
| `mcp.login.reason.portBusy` | Otro programa de tu computadora está usando el lugar que Alma necesita para recibir tu respuesta del navegador. Cerralo y probá de nuevo. | Another program on your computer is using the spot Alma needs to receive your answer from the browser. Close it and try again. |
| `mcp.credentialsRejected` | El servicio rechazó la clave guardada. Revisá que sea la correcta. | The service rejected the saved key. Check that it is the right one. |
| `mcp.advanced` / `mcp.clientId` / `mcp.clientSecret` / `mcp.redirectUri` / `mcp.copy` | Avanzado / Identificador de la aplicación (client id) / Secreto de la aplicación (opcional) / Dirección de redirección (queda en tu computadora) / Copiar | Advanced / Application id (client id) / Application secret (optional) / Redirect address (stays on your computer) / Copy |
| `mcp.help.title` | ¿Cómo consigo estos datos? | How do I get these? |
| `mcp.help.step1` | Algunos servicios piden que crees una aplicación propia para dejar entrar a Alma. Se hace una sola vez y lleva unos minutos. | Some services ask you to create your own app to let Alma in. You do it once and it takes a few minutes. |
| `mcp.help.step2` | Abrí la página de desarrolladores o de aplicaciones del servicio (su ayuda te dice dónde está) y creá una aplicación nueva. | Open the service's developers or apps page (its help tells you where) and create a new app. |
| `mcp.help.step3` | Cuando te pida una dirección de «redirección» o «callback», apretá Copiar acá arriba y pegala. Esa dirección queda en tu computadora. | When it asks for a "redirect" or "callback" address, press Copy above and paste it. That address stays on your computer. |
| `mcp.help.step4` | Copiá el identificador de la aplicación (y el secreto, si te muestra uno) en los dos campos. | Copy the application id (and the secret, if it shows one) into the two fields. |
| `mcp.help.step5` | Apretá Iniciar sesión. Alma guarda el secreto cifrado y no lo vuelve a mostrar. | Press Log in. Alma keeps the secret encrypted and never shows it again. |
| `mcp.sidebar.needsLogin` | {count} necesitan iniciar sesión | {count} need login |
| `mcp.noSecureStorage` | Este equipo no tiene almacenamiento seguro: la sesión dura hasta que cierres Alma. | This computer has no secure storage: the login lasts until you close Alma. |
| `notice.mcp.needsLogin` | «{name}» necesita que inicies sesión de nuevo. | "{name}" needs you to log in again. |
| `tool.mcp.needsLogin` (model-facing, English in both dictionaries) | MCP server "{name}" needs the person to log in again. Ask them to open Settings > MCP connectors and press "Log in". Do not ask for a token. | same |

The Spanish uses «Iniciar sesión» and plain voseo like the neighbouring keys; AC-9.7's banned words (OAuth, token, PKCE, URI, client) appear only in `mcp.clientId` (explained), `mcp.help.*` is free of them, and `tool.mcp.needsLogin` is exempt (model-facing).

### 3.8 UI components named (BR-12, umbra-ui and console-ui)
The McpTab is built from what `SettingsDialog.tsx` already uses on top of Umbra's `plain-app.css`: `.card`, `.mcp-row`, `.row` / `.row.space`, `button.ghost.small`, `button.danger.small`, `button.primary`, `label.field` with `input` / `textarea`, `.badge` (`ok`, `danger`; the `needs-login` badge uses the existing neutral `.badge` plus the `--warning` token), `.muted.small`, `.text-danger`, `.mono.ellipsis`, `Icon` (Lucide, md 24 / sm 20, stroke 1.75) with `LogIn`, `LogOut`, `Copy` and `Loader` (spinner with `aria-busy` for «waiting for the browser»). The advanced fold is a native `<details>` styled with the existing glass `.card` surface (closed by default, opened by `needsOwnApp`); the help is an `<ol>` with `.muted.small`. The notice is the Umbra `ToastProvider` / `useToast` pattern already used by the reminder toast, with the `notification` sound event. Colors and spacing: token variables only (`--warning`, `--text-secondary`, `--border-glass`, 4/8 spacing); touch targets stay at 44 px; hover equals focus. No new color, class or component; if a state is missing the task stops and extends the system explicitly.

## 4. Data and persistence
- **New file** `<userData>/oauth-credentials.json`: `{ "version": 1, "slots": { "<slot>": "enc:<ciphertext>" } }`, written atomically (temp file and rename), file mode as `settings.json`. One slot per `mcp:<name>@<origin>`; the sealed payload is JSON `StoredLogin`: `{ tokens?: { access_token, refresh_token?, token_type, expires_at?, scope? }, client?: { client_id, client_secret?, issuer?, source: 'dynamic' } }`. The person's own client id and secret live in the server entry (`clientSecret` sealed like a header value), never in the store. The PKCE verifier and `state` are memory-only per login.
- **No secure storage:** the store keeps slots in memory only, `persistent` is false, the tab shows `mcp.noSecureStorage` once, nothing is written (AC-3.11).
- **Migration:** none. Existing servers keep working; static-header servers are untouched (AC-2.1). A saved entry that has no `clientId` or `clientSecret` is valid. `settings.json` gains nothing but those two optional fields. A server that today shows `error` because it answers 401 with no `Authorization` header will show `needs-login` after the update (§9 item 4).
- **Cleanup:** removing a server, renaming it or changing its URL origin deletes its slot(s) in `McpManager.sync` (AC-3.10, AC-5.3).
- Docs `docs/references/data.md` and `settings.md` list the file and the two fields (T52).

## 5. Dependency injection
- `McpManager` receives `OAuthHostPort`, `fetch`, a scheduler (`setTimeout`/`clearTimeout`), `now()`, `audit(entry)` and `language()`; tests pass fakes and the real fixture URL. Production wiring is in `coordinator/index.ts`.
- `createLoopback` receives `openExternal`, `timeoutMs`, timers; tests use real `http` against `127.0.0.1` and a fake `openExternal` that performs the browser's GET.
- `createCredentialStore` receives `seal`/`open` and a file path (a temp folder per test); the sealing fake in `tests/mcp-secrets-store.test.ts` is reused.
- Agents receive `McpToolPort` only: `login`, `logout`, `cancelLogin` are not reachable from a tool (BR-3); a type test (`expectTypeOf`, checked by `pnpm run typecheck`) and a registry test enforce it.
- The renderer reads statuses from the existing `mcp.status` stream; `loginNotices` and `mcpSidebarSummary` are pure and imported from `shared`.

## 6. Test strategy
Titles start with the AC id and `(051)`, e.g. `AC-3.3 (051) …`. Files: `tests/oauth-rules.test.ts` (shared pure), `tests/oauth-credentials.test.ts`, `tests/oauth-loopback.test.ts`, `tests/mcp-oauth.test.ts` (coordinator + fixture + fake host), `tests/mcp-oauth-e2e.test.ts` (real loopback + fixture + fake browser), `tests/mcp-oauth-security.test.ts` (sweeps and source checks), `tests/mcp-login-i18n.test.ts`, and the existing `tests/mcp-secrets-store.test.ts` (titles gain the AC ids). The fixture is built early (T10). The renderer has no component harness; its logic is in `shared` and its wiring is `[manual]`.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `mcp-secrets-store` → `AC-1.1 (051)` (existing F6 case, renamed) | known value planted, file read |
| AC-1.2 | `mcp-secrets-store` → `AC-1.2 (051)` (existing) | plain file from an older save |
| AC-1.3 | `mcp-secrets-store` → `AC-1.3 (051)` (existing, also covers 041 AC-1.1's mask) | whole payload searched |
| AC-1.4 | `mcp-secrets-store` → `AC-1.4 (051)` (existing) | untouched mask, retyped, removed line, orphan mask rejected |
| AC-1.5 | `mcp-secrets-store` → `AC-1.5 (051) a retyped env value still triggers the native confirmation and an untouched mask does not` (composes `unmaskMcp` and `newCommands` exactly as `main/index.ts` does; plus a source check that `main/index.ts` unmasks before `newCommands`) | env-only change; mask sent back; value equal to the mask text |
| AC-1.6 | `mcp-secrets-store` → `AC-1.6 (051) with no secure storage MCP values are not written and live for the session` | `sealed=false` |
| AC-1.7 | `mcp-secrets-store` → `AC-1.7 (051) an imported mcp.json with header and env values is saved sealed`; the box clearing is [manual] (AC-9.1 walk); error-text part lives in AC-8.2 | import with env and headers |
| AC-1.8 | covered by `AC-1.3 (051)`; the 041 read tool cites it from 041's own tests | — |
| AC-2.1 | `mcp-oauth` → `AC-2.1 (051) a server with an Authorization header never starts OAuth` | fixture `static-bearer`: zero discovery and registration hits, `openExternal` never called |
| AC-2.2 | `mcp-oauth` → `AC-2.2 (051) a rejected static credential is error, not needs-login` | fixture rejects the bearer |
| AC-3.1 | `mcp-oauth` → `AC-3.1 (051) a 401 with no header is needs-login with no browser and no registration` | `stats.registrations === 0`, no tools, on sync and on first start |
| AC-3.2 | `mcp-oauth` → `AC-3.2 (051) login discovers, registers, opens the browser and shows waiting` | status `login.waiting` true while pending |
| AC-3.3 | `mcp-oauth-e2e` → `AC-3.3 (051) accepting in the browser stores the credentials and the server lists its tools` | real loopback; page says close the tab |
| AC-3.4 | `oauth-rules` → `AC-3.4 (051) validateCallback rejects wrong state, missing state, other path, other method`; `oauth-loopback` → `AC-3.4 (051) the listener keeps waiting after a bad request` | `POST`, `/x`, repeated `state`, an `error` plus a right state, a huge query |
| AC-3.5 | `mcp-oauth` → `AC-3.5 (051) a denied consent is needs-login with reason denied and nothing stored` | fixture `consent: 'deny'` |
| AC-3.6 | `oauth-loopback` → `AC-3.6 (051) the limit frees the port` (fake timers, 300 000 ms) and `… cancel frees the port`; `mcp-oauth` maps both reasons | port can be bound again right after |
| AC-3.7 | `oauth-loopback` → `AC-3.7 (051) binds 127.0.0.1 only and closes after one callback`; `AC-3.7 (051) dynamic registration uses a random port, an own client the fixed one` | `address()` is `127.0.0.1`; second callback refused |
| AC-3.8 | `oauth-rules` → `AC-3.8 (051) isAllowedOAuthUrl` (table); `oauth-loopback` → `… main refuses a bad url and never opens the browser` | `http:`, `file:`, `javascript:`, private IPs, `user:pass@`, self-hosted exception |
| AC-3.9 | `oauth-credentials` → `AC-3.9 (051) tokens are sealed in the credential store and never in settings`; `mcp-oauth-e2e` reads both files | sentinel token not in `settings.json` nor in the store file in clear |
| AC-3.10 | `oauth-rules` → `AC-3.10 (051) credentialSlot binds name and origin`; `mcp-oauth` → `… changing the URL, renaming or removing deletes the slot and a token is never sent to another origin` | same name, other origin |
| AC-3.11 | `oauth-credentials` → `AC-3.11 (051) with no secure storage nothing is written and the login works for the session` | `seal` returns undefined |
| AC-3.12 | `mcp-oauth` → `AC-3.12 (051) no browser opens on start, on sync, on a failed refresh or from a tool`; `mcp-oauth-security` → `… McpToolPort has no login` (type and runtime) | `openExternal` spy count 0 in each |
| AC-3.13 | `mcp-oauth` → `AC-3.13 (051) a second login cancels the first` | first returns `cancelled`, only one listener alive |
| AC-3.14 | `mcp-oauth-e2e` → `AC-3.14 (051) a dynamic-registration server logs in with no client id and no field filled`; the real-service check is [manual] with AC-9.5 | entry has only name and url |
| AC-3.15 | `oauth-rules` → `AC-3.15 (051) every redirect is http://127.0.0.1:<port>/…` (property over ports); the interface text is [manual] (AC-9.1) | no `localhost`, no remote host, no custom scheme |
| AC-3.16 | `mcp-oauth` → `AC-3.16 (051) a failing openExternal ends the login with browser-failed, closes the listener, stores nothing` | listener port can be rebound |
| AC-3.17 | `mcp-oauth-security` → `AC-3.17 (051) nothing outside the desktop request path can start a login` (source scan of `coordinator/channels/**`, `remote-client/**`, the tool registry: no `login(`; the tool error is the AC-4.3 text) | phone, Telegram, WhatsApp code paths |
| AC-4.1 | `mcp-oauth` → `AC-4.1 (051) an expired token is refreshed and a rotated refresh token is stored` | `tokenTtlMs` short; status unchanged |
| AC-4.2 | `mcp-oauth` → `AC-4.2 (051) a 401 mid-run is retried once after a refresh` | second 401 is not retried a third time |
| AC-4.3 | `mcp-oauth` → `AC-4.3 (051) invalid_grant drops the tokens, goes needs-login and returns the model-facing text` | exact text; no browser; run continues |
| AC-4.4 | `mcp-oauth` → `AC-4.4 (051) a refresh that fails on network or 5xx is error and keeps the tokens`; a later sync succeeds with no login | offline, 500, timeout |
| AC-4.5 | `mcp-oauth` → `AC-4.5 (051) concurrent calls with an expired token send exactly one refresh` | 10 parallel calls, `stats.refreshes === 1`; rotated token used by all |
| AC-4.6 | `oauth-rules` → `AC-4.6 (051) loginNotices notices a server once per session`; the toast is [manual] | already noticed; recovered then fell again; first load already `needs-login`; nothing sent to Telegram (source scan) |
| AC-5.1 | `mcp-oauth` → `AC-5.1 (051) logout deletes tokens, revokes best effort, keeps the registration and leaves other servers alone` | revocation `fails` and `absent` do not block |
| AC-5.2 | `mcp-oauth` → `AC-5.2 (051) log in again replaces credentials only after a successful login` | a denied second login leaves the old ones |
| AC-5.3 | `mcp-oauth` → `AC-5.3 (051) removing a server deletes its tokens, registration and client secret` | |
| AC-6.1 | `mcp-oauth` → `AC-6.1 (051) a configured client id skips dynamic registration`; `mcp-secrets-store` → `AC-6.1 (051) clientSecret is sealed, masked and kept when the mask comes back` | `stats.registrations === 0`; secret not in the window payload |
| AC-6.2 | `mcp-oauth` → `AC-6.2 (051) a rejected registration is needs-login with needsOwnApp and the plain reason` | fixture `rejects`; no registration endpoint at all |
| AC-6.3 | `mcp-oauth` → `AC-6.3 (051) a client id exposes the fixed redirect address in the status`; Copy button and wording [manual] | |
| AC-6.4 | cited from `AC-3.6 (051)` (waiting until the limit) | |
| AC-6.5 | `mcp-login-i18n` → `AC-6.5 (051) the help has five numbered steps in both languages and none of the banned words`; the layout is [manual] | |
| AC-6.6 | [manual] a non-technical person follows the help against a real service; notes in §8 | |
| AC-6.7 | `oauth-loopback` → `AC-6.7 (051) a busy fixed port answers port-busy`; `mcp-oauth` maps it to the plain reason and opens no browser | a real socket holds the port |
| AC-7.1 | `mcp-oauth` → `AC-7.1 (051) an http server in error is retried at 5 s, 30 s, 2 min, 10 min and then stops`; `oauth-rules` → `nextRetryDelay` and `shouldAutoRetry` | stdio never; needs-login never; fake timers |
| AC-7.2 | `mcp-oauth` → `AC-7.2 (051) Reconnect, edit or remove cancels pending retries` | no stale `connecting` after removal |
| AC-7.3 | `mcp-oauth` → `AC-7.3 (051) a call to a down server fails as today and starts no retry` | |
| AC-8.1 | `mcp-oauth` → `AC-8.1 (051) logins, logouts and a refresh failure write mcp.login and mcp.logout entries with the server name; a good refresh writes none` | the entry has no query, code, state, token |
| AC-8.2 | `mcp-oauth-security` → `AC-8.2 (051) sentinel token, code and client secret appear in no audit line, log, status, error text, window message or thread file` | full login, refresh, logout; also a header value planted in the config (covers AC-1.7's error-text half) |
| AC-9.1 | [manual] rows in both languages with a real OAuth server | |
| AC-9.2 | `oauth-rules` → `AC-9.2 (051) mcpSidebarSummary counts connected, failing and needs-login`; wording [manual] | |
| AC-9.3 | `oauth-rules` → `AC-9.3 (051) classifyMcpFailure` (one case per rule of §3.3) | 401 inside a refresh; wrapped `cause`; unknown shape; `null` |
| AC-9.4 | `oauth-rules` → `AC-9.4 (051)` for `validateCallback`, `maskMcp` and `unmaskMcp` | |
| AC-9.5 | [manual] monday: personal token, OAuth or the admin message, own app | |
| AC-9.6 | `mcp-oauth-security` → `AC-9.6 (051) the loopback, validator, URL guard and store work with a non-MCP slot and import nothing MCP-specific` (source scan of `src/main/oauth/*` and `src/shared/oauth.ts`; a Google-shaped slot and URL) | |
| AC-9.7 | `mcp-login-i18n` → `AC-9.7 (051) the feature's texts contain no banned words outside the advanced keys, in es and en` | |
| AC-10.1 | [manual] read the security docs against the code | |

BR-1 is AC-8.2 plus AC-1.3; BR-2 is AC-3.9 and AC-3.11; BR-3 is AC-3.12; BR-4 is AC-3.7 and AC-3.15; BR-5 is a test in `mcp-oauth`: `BR-5 (051) a refresh does not change the entry sync compares and never reconnects the server`; BR-6 is AC-3.10; BR-7 is AC-2.1; BR-8 is a case in AC-3.1; BR-9 is AC-4.3 and AC-4.4; BR-10 is AC-1.5; BR-12 and BR-16 are AC-9.7 and AC-3.14; BR-13 is AC-3.8; BR-14 is `mcp-oauth` → `BR-14 (051) the scopes sent are the ones the server advertised`; BR-15 is AC-3.17.

## 7. Security and privacy impact
- **No new agent tool, no new `ToolRisk`.** MCP tools stay `exec`. A login can only start from the window or from 041's allowed card (AC-3.12, BR-3); `McpToolPort` keeps `login` out of the agents' reach.
- **New attack surface:** a loopback listener (127.0.0.1 only, one valid callback, a 5-minute life, `state` checked); a browser opened at a URL from server metadata (BR-13 checked in the coordinator and again in `main`); a credential store. A hostile server can phish through its consent page (the person sees the service's domain) or advertise private endpoints (blocked).
- **Secrets:** tokens, registrations and client secrets sealed with `safeStorage`; a `redactSecrets(text, secrets[])` helper (in `shared/oauth.ts`, pure, tested) strips known values from any error text before it becomes a status; no secret in logs, audit, status, thread, prompt.
- **Third party:** the service's authorization server and consent page, reached through the person's own browser. `docs/security/PRIVACY.md` adds what the service sees (the account, the scopes, Alma's client name `alma`).
- **Docs in the same PR (T52):** `RISKS.md` (R-12, MCP credentials in plain text now mitigated, hostile consent page and private discovery), `CONTROLS.md` (sealed header/env values, loopback-only listener, credential store, no secret to window/model/log/audit), `PRIVACY.md`, `docs/modules/mcp.md` (OAuth implemented, reconnection, the new state and buttons), `docs/references/settings.md` and `data.md`, ADR 0024 to `accepted`, the amendments of spec §7.1, `docs/references/ipc-messages.md` (the three requests and the host requests).

## 8. Rollout
- No flag. Static-header servers behave as before. A remote server that answers 401 with no `Authorization` header changes from `error` to `needs-login` with a button.
- Order of slices (each ships alone, green `pnpm run check`): **S0** spike, pure core and fixture (T0 to T10: no behavior change); **S1** secrets at rest verified (T11 to T14); **S2** needs-login, login, refresh and logout with dynamic registration, the default path, plus audit, notice and the window (T15 to T42); **S3** own app, the admin message and the help (T43 to T48); **S4** reconnection (T49 to T51); **S5** docs, amendments and closure (T52 to T54).
- First-run text for the person: none; the badge and the button explain themselves.
- Windows firewall: the listener is on `127.0.0.1` and normally raises no prompt; T42 (manual) confirms on a clean Windows account. If a prompt appears, the finding goes to the owner before release, because it would frighten a non-technical person.
- Non-technical walk (AC-6.6, owner's context): after S3, one person who is not technical follows the help against a real service; their stuck points are written here under «Walk notes» and fix the help text before release.
- 041's connect-from-chat path calls `McpManager.login` after its card is allowed; that wiring is 041's task and cites AC-3.12.

### Walk notes
(empty until the walk)

## 9. Open items for the owner
None blocks a task; each has a default the owner may overturn.
1. **The fixed port number** (Q3 left it to the plan). Default: `47615`, chosen to be above the registered range and absent from `docs/references/limits.md`; T0 checks it against the ports the repo already uses (Tailscale serving, the remote channel, Home Assistant) and picks another if one collides. A person registers this address once in their own app, so changing the number later breaks those apps; it is therefore a constant in one place and shown in the row.
2. **Redirects during discovery** are followed at most 3 hops, each re-checked against BR-13 (a plain `redirect: 'error'` would fail services that redirect their well-known documents, stranding a non-technical person). The spec says only "never to a private host".
3. **SDK behavior the plan assumes** (T0 verifies each, with a failing test per assumption; a wrong one changes §3.5, not the spec): the transport accepts a `fetch` and passes it to `auth()`; a provider with no `saveClientInformation` makes the SDK stop before any registration request; `invalidateCredentials('tokens')` is called on `invalid_grant`; a 401 is retried once after `auth()`.
4. **A server that answered `error` for a 401 now shows `needs-login`** (spec AC-3.1 asks for it; it changes what existing users see).
5. **"One-time notice"** is read as once per server per app session, kept in the window's memory (`loginNotices`), cleared when the server connects. Nothing is stored.
6. **Revocation** is a plain POST with `token` and `token_type_hint` to the published `revocation_endpoint`, through `guardedFetch`; the SDK has no helper for it (checked in the declarations).
7. **The help text is generic** (spec AC-6.6). If real services need different steps, the owner can ask for per-service guides in a later spec.

### 9.1 T0 spike findings (2026-12-02, SDK 1.32.1, scratch script plus reading `client/auth.js` and `client/streamableHttp.js`)
All four assumptions of item 3 hold; one detail of §3.5 changes.
- (a) Holds. The transport takes `fetch`; discovery, registration, token and refresh calls of `auth()` go through it (`fetchWithInit`), and the transport's own MCP requests go through it too (`fetchWithinOrigin`). `guardedFetch` therefore also sees the MCP URL: it must allow the server's own URL.
- (b) Holds. With no `saveClientInformation` and no stored client, `auth()` does discovery (GETs only) and then throws a plain `Error('OAuth client information must be saveable for dynamic registration')` before any registration request (scratch run: zero `/register` hits). The manager must map that error (passive mode, no header) to `needs-login`; it is not a `UnauthorizedError`.
- (c) Holds. `InvalidGrantError` from a refresh makes `auth()` call `invalidateCredentials('tokens')` and run once more (`InvalidClientError` and `UnauthorizedClientError` call it with `'all'`). The provider's `invalidateCredentials` must delete the stored tokens, otherwise the second pass fails again.
- (d) Holds, with a caveat. A 401 on a POST runs `auth()` and resends once; a second 401 right after is `StreamableHTTPError(401)`. The circuit breaker `_hasCompletedAuthFlow` is one flag per transport, reset only when a resend succeeds, so several concurrent calls that all get a 401 can make a later one fail with that error. T28 therefore refreshes proactively before a call when `expires_at` has passed (one shared promise per server), and the 401 retry stays as the second line.
- **Change to §3.5 (passive provider):** `redirectUrl` must NOT be `undefined`. The SDK treats a provider with no `redirectUrl` as a non-interactive (client credentials) flow and skips the refresh entirely. The passive provider returns `loopbackRedirectUrl(OAUTH_FIXED_PORT)` as a placeholder; it is never sent anywhere, because `redirectToAuthorization` throws the login-required sentinel. `opts.redirectUrl` of the factory is therefore `string` in both modes.
- The SDK logs a `console.warn` when stored tokens carry no `issuer`: the provider stores exactly what `saveTokens` and `saveClientInformation` hand it (including `issuer`), so this does not fire.
- **Fixed port:** `47615` is not used by any `listen(` in `src`, by `docs/references/limits.md` (home uses 8123 and 18123; the remote channel binds a configured port; Tailscale uses an ephemeral one) nor by any other file. Final number: `47615`.
