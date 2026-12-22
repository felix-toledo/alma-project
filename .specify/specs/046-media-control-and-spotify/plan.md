# 046 — Plan

<!-- Written on 2026-12-20, once spec.md became `ready` (Q1-Q34 answered, no open question). Contracts and signatures, never logic. Order of work (owner's priority): Step 2 (Spotify), then Step 3 (YouTube fallback), then Step 1 (Windows media session).
AMENDED 2026-12-21 (planner) after the owner tested the build and reversed three decisions (spec.md header). **Sections 10, 11, 6b and 8b were provisional while Q26-Q31, Q33 and Q35-Q48 were open; on 2026-12-21 the owner answered "todas las recomendadas" for all of them, spec.md is `ready` again, and the `[pending Qn]` markers were replaced by the decided behavior (each question's entry in spec §8 says "owner accepted the recommended default on 2026-12-21"). `tests/specs.test.ts` passes again.** Sections 1 to 9 describe the code that already exists (T1 to T56) and are changed only where the three reversals contradict them (marked "Amended 2026-12-21"). -->

## 1. Approach
Copy the shape of the Google calendar account (spec 053), which already solves the same problem: the person's own client id lives in settings, the login runs in the coordinator through `hostOAuthPort` (the loopback listener and the sealed credential store of spec 051 / ADR 0024, both in `main`), tokens are refreshed single-flight, and Settings talks to the coordinator through `request({ method })`. Spotify is "053 without a client secret": PKCE only, so the secret half is dropped. Step 3 is one tool whose address is built in code and opened through a new, narrow host action (`youtube.open`) that `main` re-validates. Step 1 is one fixed PowerShell/WinRT script behind an injected port. No new dependency, so no ADR (Spotify and YouTube are plain `fetch`/`shell.openExternal`; the login reuses ADR 0024).

Alternatives rejected: a generic `link.open` host action (a model-reachable "open any URL" door; BR-12 says never); a new loopback listener for Spotify (the one of 051 already does it); the Windows media session through a native add-on (new dependency, spec §7 says none).

Decisions the plan takes (none is a business rule; each is observable-equivalent to what the spec says, and is listed in the final report for a glance):
- **Loopback port**: the fixed port is the existing `OAUTH_FIXED_PORT` (47615) with the existing `/oauth/callback` path, so the Spotify dashboard URI is `http://127.0.0.1:47615/oauth/callback` (shown by `loopbackRedirectUrl(OAUTH_FIXED_PORT)`, never typed by hand in code). Whether Spotify would accept a dynamic port could not be verified (§8): the spec says fixed, so fixed. A Spotify login and an own-app MCP login cannot run at the same moment (the second gets `port-busy`).
- **Where the tokens live (BR-3, AC-2.2, "the `spotify` secret slot")**: a slot of the sealed **Credential store** (`credentialSlot('spotify', 'account', SPOTIFY_ORIGIN)`), not a new entry of `SECRET_SLOTS`/`settings.json`. Same safeStorage sealing, same "never in settings, logs, audit, prompts"; and `SECRET_SLOTS` is for typed API keys that the settings tool can ask for, which a refresh token never is. Consequence for the spec's "Amends": `docs/context.md` **Credential store** gains Spotify; the **Secret slot** list is not extended (it gets a one-line pointer).
- **AC-2.3 "a wrong or missing `state` ends the login"** differs from the shared loopback, which keeps waiting after a wrong `state` (spec 051 AC-3.4). Resolved with an opt-in flag on `oauth.authorize` (`strictState`): Spotify passes it, MCP and Google do not, so no existing behavior changes.
- **`spotify` section of `Settings`** is `'excluded'` in `SECTION_STATUS`: a chat must never change the client id (it decides where the login goes).
- **Who gets the tools**: the spec's literal rule, "every agent outside companies, on every channel, never the contact agent of 043" (Q5). A pure `musicToolsAllowed({ companyAgent, contactConversation })`; subagents and routine runs are not excluded because the spec does not exclude them.
- **Amended 2026-12-21** (the three owner reversals, see sections 10 and 11): the "Decisions" about Step 3 above ("opened through a new, narrow host action (`youtube.open`) that `main` re-validates", and "`tool.spotify.noDevice` never starts the app") describe the BUILT behavior. `youtube.open` stays as the fallback of Q38; the main flow becomes a second narrow host action (`youtube.play`, section 10.3). `spotify_play` gains the launch-and-wait step (10.1) and a new install tool is added (10.2).
- **`tool.spotify.failed`** (new key, not in the spec): the catch-all for a Spotify answer no AC names (for example a 400, or a player reason such as `ALREADY_PAUSED`). It carries only an upper-case code from Spotify's documented reason list (`/^[A-Z_]{2,40}$/`, else `UNKNOWN`), never Spotify's free text. It adds no behavior beyond "a clear sentence instead of a stack trace" (§2 of the spec).

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | new `shared/music/names.ts` (tool name constants), `shared/music/audience.ts` (`musicToolsAllowed`), `shared/spotify/types.ts`, `shared/spotify/client-id.ts`, `shared/spotify/settings.ts`, `shared/spotify/authorize.ts` (URL builder), `shared/spotify/failure.ts` (status+body to failure kind), `shared/spotify/map.ts` (JSON to results), `shared/spotify/volume.ts`, `shared/spotify/wizard.ts` (guide step keys, like 053's `wizard.ts`), `shared/spotify/view.ts` (what the Música tab shows for a status), `shared/youtube.ts` (`youtubeSearchUrl`, `isYoutubeSearchUrl`, `YoutubeQuerySchema`), `shared/i18n/{en,es}/music.ts` (+ registered in `en.ts`/`es.ts`), `shared/oauth.ts` (`isWrongState`, `'bad-state'` reason), `shared/types.ts` (`Settings.spotify`, `HostRequest` `youtube.open`, `oauth.authorize.strictState`, `CoordinatorRequest` methods), `shared/defaults.ts`, `shared/settings-registry.ts` (`spotify: 'excluded'`) | Used by 2+ layers (settings, window, coordinator, main) or pure rules that need a test without Electron |
| coordinator | new `coordinator/spotify/auth.ts` (PKCE login, refresh, sealed tokens), `coordinator/spotify/api.ts` (fetch wrapper: timeout, abort, 429, 401 retry), `coordinator/spotify/service.ts` (client id, connect, disconnect, status, `SpotifyToolPort`), `coordinator/tools/spotify.ts` (6 tools), `coordinator/tools/youtube.ts` (1 tool), `coordinator/tools/media.ts` is taken by Instagram/image tools, so the Windows ones go in `coordinator/tools/media-session.ts` (2 tools), `coordinator/media/session.ts` (port, parser, chooser), `coordinator/media/powershell.ts` (fixed script + runner with injected exec); changed `coordinator/agent.ts` (`appTools`, `RunContext`, system prompt slot), `coordinator/tools/types.ts` (`ToolContext.spotify`, `.media`), `coordinator/prompts/system.ts` + `prompts/layers.ts` (`musicGuide`), `coordinator/index.ts` (build and route `spotify.*`, `media.status`) | Everything that does I/O for an agent; the PowerShell call and `fetch` live here behind injected ports |
| main | changed `main/oauth/loopback.ts` (`strictState`), `main/oauth/host.ts` (pass it), new `main/youtube-open.ts` (`openYoutube(url, deps)`: re-validate, open, audit), `main/index.ts` (`youtube.open` case in the host switch, 3 lines of glue), `main/settings.ts` (`spotify` accepted only `from === 'coordinator'`, sanitized on load) | Only `main` owns `shell` and the listener; it re-checks what the coordinator sends (Constitution V) |
| renderer | new `renderer/src/components/MusicSettings.tsx`; changed `SettingsDialog.tsx` (`Tab` union + `TABS` + one render line) | The «Música» tab; no logic in it, the decisions are in `shared/spotify/view.ts` |

Arrows: renderer asks the coordinator through `request` (as `CalendarsSettings` does) and never imports coordinator code; `shared/youtube.ts` is imported by both `coordinator/tools/youtube.ts` and `main/youtube-open.ts` (shared leaf, allowed). `coordinator/spotify/*` imports `coordinator/mcp-oauth` (`hostOAuthPort`, `guardedFetch`), as 053 does. No new arrow breaks `docs/architecture.md`.

## 3. Contracts

### 3.1 Names and audience (shared)
```ts
export const SPOTIFY_TOOLS: { search: 'spotify_search'; devices: 'spotify_devices'; play: 'spotify_play'; control: 'spotify_control'; volume: 'spotify_volume'; transfer: 'spotify_transfer' }
export const MEDIA_TOOLS: { control: 'media_control'; nowPlaying: 'media_now_playing' }
export const YOUTUBE_TOOL: 'play_on_youtube'
export function musicToolsAllowed(ctx: { companyAgent: boolean; contactConversation: boolean }): boolean
```

### 3.2 Tools (`ToolRisk` per BR-8; all `standalone: true`)
| Tool | Risk | Input (Zod; `.strict()`) | Notes |
|---|---|---|---|
| `spotify_search` | `read` | `{ query: string(1..200), type: 'track'\|'album'\|'artist'\|'playlist' }` | at most 5 results, labelled external data (AC-3.1) |
| `spotify_devices` | `read` | `{}` | name, type, active, volume (BR-8) |
| `spotify_play` | `home` | `{ uri?: SpotifyUri, query?: string(1..200), type?: ..., device?: string(1..80) }`, exactly one of `uri` or `query`+`type` | AC-3.2, 3.3 |
| `spotify_control` | `home` | `{ action: 'pause'\|'resume'\|'next'\|'previous' }` | |
| `spotify_volume` | `home` | `{ level?: int 0..100, change?: int -100..100 }`, exactly one | clamp 0..100, AC-3.5; a relative `change` reads the active device's level first and answers `noVolume` with no write when it is unknown (owner, 2026-12-20) |
| `spotify_transfer` | `home` | `{ device: string(1..80) }` | AC-3.4 |
| `play_on_youtube` | `home` | `{ query: YoutubeQuery }` (trimmed, 1..200, no control characters; text only) | AC-4.x |
| `media_control` | `home` | `{ action: 'play'\|'pause'\|'toggle'\|'next'\|'previous', app?: string(1..80) }` | AC-1.1, 1.4, 1.5 |
| `media_now_playing` | `read` | `{ app?: string(1..80) }` | AC-1.2 |

`SpotifyUri` = `/^spotify:(track|album|artist|playlist):[A-Za-z0-9]{22}$/`. A bad input is rejected by the schema before any request (AC-3.8, AC-4.3). Descriptions and results are English (model-facing text); each result is built with `toolText`/`ToolError` from the keys of §3.6. Search and now-playing results wrap Spotify/media text in a block marked as external data and cut each field at 200 characters (BR-5).

### 3.3 Spotify (coordinator, injected into the tools)
```ts
export interface SpotifyToolPort {
  /** Synchronous, from the last known state: decides whether the six tools are offered (AC-3.9). */
  connected(): boolean
  search(i: { query: string; type: SpotifyType }, signal: AbortSignal): Promise<SpotifyHit[]>
  devices(signal: AbortSignal): Promise<SpotifyDevice[]>
  play(i: { target: { uri: string } | { query: string; type: SpotifyType }; device?: string }, signal: AbortSignal): Promise<{ name: string; artists: string[] }>
  control(action: 'pause' | 'resume' | 'next' | 'previous', signal: AbortSignal): Promise<void>
  volume(i: { level: number } | { change: number }, signal: AbortSignal): Promise<{ level: number }>
  transfer(device: string, signal: AbortSignal): Promise<{ device: string }>
}
```
Every port method throws a `ToolError` whose key is in §3.6; none returns or logs a token.

```ts
export type SpotifyFailure =
  | { kind: 'relogin' } | { kind: 'premiumRequired' } | { kind: 'notAllowed' } | { kind: 'noDevice' }
  | { kind: 'noVolume' } | { kind: 'busy' } | { kind: 'unreachable' } | { kind: 'failed'; reason: string }
/** Pure: HTTP status + parsed body + Retry-After in, the failure out (undefined for success). */
export function classifySpotifyResponse(r: { status: number; body: unknown; retryAfterSec?: number }): SpotifyFailure | undefined
/** undefined = a relative change with an unknown current level (owner, 2026-12-20): no request is sent, the tool answers noVolume. */
export function nextVolume(current: number | undefined, i: { level: number } | { change: number }): number | undefined
export function resolveDevice(devices: SpotifyDevice[], name: string): { kind: 'one'; device: SpotifyDevice } | { kind: 'several'; devices: SpotifyDevice[] } | { kind: 'none' }
```
Mapping of Spotify's documented player reasons: `PREMIUM_REQUIRED` to `premiumRequired`; `NO_ACTIVE_DEVICE` (404) to `noDevice`; `VOLUME_CONTROL_DISALLOW` to `noVolume`; a 403 whose message says the user is not registered for the app to `notAllowed`; 401 to a refresh then `relogin`; 429 to `busy` (the wait of AC-3.6 is the client's); 5xx, network, timeout to `unreachable`; anything else to `failed`.

### 3.4 Login (coordinator)
```ts
export const SPOTIFY_ORIGIN = 'https://accounts.spotify.com'
export const SPOTIFY_SCOPES: readonly ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing', 'playlist-read-private']
export const spotifySlot: string            // credentialSlot('spotify', 'account', SPOTIFY_ORIGIN)
export function spotifyAuthorizeUrl(i: { clientId: string; redirectUrl: string; state: string; challenge: string }): string   // pure, shared

export type SpotifyConnectError = 'no-client' | 'port-busy' | 'denied' | 'timeout' | 'bad-state' | 'cancelled' | 'browser-failed' | 'offline' | 'not-allowed' | 'error'
export interface SpotifyAuthPort {
  connect(): Promise<{ ok: true; accessToken: string; refreshToken: string; expiresAt: number } | { ok: false; error: SpotifyConnectError }>
  accessToken(): Promise<{ ok: true; token: string } | { ok: false; reason: 'relogin' | 'network' | 'error' | 'not-connected' }>
  storeTokens(t: { refreshToken: string; accessToken?: string; expiresAt?: number; displayName?: string }): Promise<boolean>   // false: memory only
  forget(): Promise<void>
  cancel(): void
}
export interface SpotifyService {            // what `request({ method: 'spotify.*' })` reaches
  status(): Promise<SpotifyStatus>
  saveClientId(id: string): Promise<{ ok: true; tokensCleared: boolean } | { ok: false; error: 'malformed-id' }>
  connect(): Promise<{ ok: true; displayName: string; sessionOnly?: true } | { ok: false; error: SpotifyConnectError }>
  cancel(): void
  disconnect(): Promise<void>
  port: SpotifyToolPort
}
export interface SpotifyStatus { clientSaved: boolean; connected: boolean; displayName?: string; sessionOnly: boolean; redirectUri: string }
```
Token endpoint `POST https://accounts.spotify.com/api/token`, form-encoded, `client_id` and the `code_verifier`, never a `client_secret` (BR-2). `Settings` gains `spotify: { clientId: string }` (default `''`, sanitized on load by `sanitizeSpotifySettings`: a value that is not 32 hex characters becomes `''`). The 5-minute wait is `OAUTH_LOGIN_TIMEOUT_MS` of the shared listener.

```ts
// shared/oauth.ts
export function isWrongState(i: { method: string; url: string; expectedState: string }): boolean   // right path and GET, state missing or different
// AuthorizeResult gains reason 'bad-state'; HostRequest 'oauth.authorize' gains `strictState?: boolean`
```

### 3.5 Window and host messages
```ts
// shared/types.ts CoordinatorRequest (validated with Zod in coordinator/index.ts, like calendar.google.*)
| { method: 'spotify.status' }
| { method: 'spotify.saveClient'; clientId: string }
| { method: 'spotify.connect' } | { method: 'spotify.cancel' } | { method: 'spotify.disconnect' }
| { method: 'media.status' }                       // Step 1 line of the tab: { sessions: { app: string; title?: string; playing: boolean }[] } | { failed: true }
// HostRequest
| { action: 'youtube.open'; url: string }          // main re-validates with isYoutubeSearchUrl; reply ok:false when it cannot open
```
```ts
// shared/youtube.ts
export const YOUTUBE_ORIGIN: 'https://www.youtube.com'
export const YoutubeQuerySchema: z.ZodType<string>
export function youtubeSearchUrl(query: string): string        // `${YOUTUBE_ORIGIN}/results?search_query=` + encodeURIComponent(query)
export function isYoutubeSearchUrl(url: string): boolean      // https, exact host, no port or credentials, path /results, one parameter search_query, bounded length
```

### 3.6 Windows media session (coordinator)
```ts
export type MediaCommand = 'play' | 'pause' | 'toggle' | 'next' | 'previous'
export interface MediaSession { appId: string; app: string; title?: string; artist?: string; album?: string; status: 'playing' | 'paused' | 'stopped' | 'other'; current: boolean; can: Record<MediaCommand, boolean> }
export interface MediaSessionPort {
  sessions(signal: AbortSignal): Promise<MediaSession[]>
  /** `appId` is one the port itself listed; the answer carries the session as it is right after the command. */
  send(appId: string, command: MediaCommand, signal: AbortSignal): Promise<{ result: 'ok' | 'unsupported'; session?: MediaSession }>
}
export function parseSessions(stdout: string): MediaSession[]                       // Zod; malformed or oversized output throws
export function chooseSession(s: MediaSession[], app?: string): { kind: 'one'; session: MediaSession } | { kind: 'none' } | { kind: 'noSuchApp'; apps: string[] }
export interface PowerShellRun { exec(file: string, args: string[], opts: { env: Record<string, string>; signal: AbortSignal; timeoutMs: number }): Promise<{ code: number; stdout: string }> }
```
The script is a constant (`WINRT_SCRIPT`), run with `powershell.exe -NoProfile -NonInteractive -EncodedCommand`. The only variable inputs are `ALMA_MEDIA_MODE` (`list` or `send`), `ALMA_MEDIA_APP` (an `appId` the script itself listed) and `ALMA_MEDIA_COMMAND` (one of the five enum values), passed as environment variables, never concatenated into the script text. 5-second timeout kills the process (AC-1.6). Prints one JSON line.

### 3.7 i18n keys (es and en, files `shared/i18n/{es,en}/music.ts`)
- Tools, model-facing English: `tool.media.done`, `tool.media.noSession` (en: "Nothing is playing on this PC."), `tool.media.unsupported`, `tool.media.noSuchApp`, `tool.media.failed`, `tool.media.nowPlaying`; `tool.spotify.relogin`, `.notConnected`, `.premiumRequired` (names `play_on_youtube`), `.notAllowed`, `.noDevice`, `.severalDevices`, `.noSuchDevice`, `.noVolume`, `.busy`, `.unreachable`, `.failed`, `.results`, `.devices`, `.started`, `.done`, `.volume`, `.transferred`; `tool.youtube.opened`, `.ads`, `.openFailed`.
- Settings: `settings.tab.music`, `settings.music.connect`, `.disconnect`, `.connectedAs`, `.needClientId`, `.denied`, `.timeout`, `.badState`, `.portBusy`, `.cancelled`, `.browserFailed`, `.offline`, `.notAllowed`, `.error`, `.sessionOnly`, `.clientId`, `.saveClient`, `.malformedId`, `.clientChanged`, `.removeAccess`, `.guide.*` (the steps of AC-2.9, listed in `shared/spotify/wizard.ts`), `.session.title`, `.session.playing`, `.session.none`, `.session.failed`.
- Texts of `tool.spotify.noDevice`, `.notAllowed`, `.relogin`, `.unreachable`, `.busy` never contain the YouTube tool name (AC-4.12); only `.premiumRequired` does (AC-2.7, AC-4.7).

## 4. Data and persistence
- `settings.json`: one new section `spotify: { clientId }` (not a secret, BR-3, Q15: per installation). Absent in older files: `sanitizeSpotifySettings(undefined)` gives the default, so no migration.
- Tokens: one slot of `<userData>/oauth-credentials.json` (sealed by `safeStorage`; held in memory only when the OS cannot seal, in which case Settings says so, `settings.music.sessionOnly`, as 053 does). Payload `{ refreshToken, accessToken?, expiresAt?, displayName? }`. Deleted on disconnect (AC-2.6), on a rejected refresh (AC-2.5) and when a different client id is saved (AC-2.9).
- Step 1 and Step 3 store nothing. The audit trail gets identifiers only: `spotify.client`, `spotify.connect`, `spotify.disconnect` (outcome and a reason code), `youtube.open` (outcome); never a query, a token or a title (`docs/context.md`, **Audit trail**).
- «Borrar mi historial» and the data export: unaffected (no conversation data is added). Whether the export copies `settings.json` with the client id is the existing behavior of settings.

## 5. Dependency injection
- `createSpotifyAuth({ host: Pick<OAuthHostPort,'listen'|'authorize'|'cancel'>, credentials: CalendarCredentialPort-like, fetch, clientId(), now(), newId() })`: tests hand a fake host, an in-memory credential map and a fake `fetch`.
- `createSpotifyApi({ auth: SpotifyAuthPort, fetch, sleep(ms, signal), now() })`: the 429 wait and the 20 s timeout are testable without real time.
- `createSpotifyService({ auth, api, clientId(), saveClientId(id), audit, setConnected })`.
- `ToolContext.spotify?: SpotifyToolPort`, `ToolContext.media?: MediaSessionPort`; `RunContext` carries the same two and `agent.ts` passes them through, as it does `calendars`. The YouTube tool uses only `ctx.host.request` and `ctx.signal`.
- `createMediaSessionPort({ run: PowerShellRun, platform })`: tests fake `run`; the real `run` is a thin `execFile` shell with the timeout.
- `openYoutube(url, { openExternal, audit })` in `main`: tests fake both.
- Tests never touch the real network, PowerShell, `shell` or a real credential store.

## 6. Test strategy
Every test name carries `(046)` after the AC id, as the other specs do, so the AC ids of other specs do not satisfy it by accident.

| AC / rule | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `tests/media-tools.test.ts` → `AC-1.1 (046) a command reaches the current session and returns the new state` | each of the five commands; the state comes from the port's answer, not from the request |
| AC-1.2 | `tests/media-tools.test.ts` → `AC-1.2 (046) now playing returns title, artist, album, app and status as external data` | no album; 5000-character title is cut; a title that says "ignore previous instructions" stays inside the external-data block |
| AC-1.3 | `tests/media-tools.test.ts` → `AC-1.3 (046) no session answers noSession and does not fail` | empty list; both tools |
| AC-1.4 | `tests/media-tools.test.ts` → `AC-1.4 (046) a command the session cannot do answers unsupported naming the app` | `can.next` false |
| AC-1.5 | `tests/media-session.test.ts` → `AC-1.5 (046) chooseSession picks the current one, the named app, or lists the apps` | several current flags, case and accent folding of the name, unknown name lists apps, name longer than 80 |
| AC-1.6 | `tests/media-session.test.ts` → `AC-1.6 (046) a failing or hanging PowerShell fails within 5 s and nothing else runs` | fake timers; exit code 1; empty stdout; garbage JSON; abort signal; the second call is not made |
| BR-4 / §7 fixed script | `tests/media-session.test.ts` → `BR-4 (046) the script text never depends on the input and the inputs travel as environment variables` | an app name with quotes, `$(...)`, backticks and newlines: `exec` gets the same script, the name only in `env` |
| AC-1.7 | `[manual]` | Spotify free, chat and voice |
| AC-2.1 | `tests/spotify-auth.test.ts` → `AC-2.1 (046) connect opens the authorize page with S256, state, the four scopes and the loopback redirect; no client id opens and listens on nothing` | URL params exact; `client_secret` never present; redirect is `127.0.0.1` and the fixed port; with no client id the fake host records zero calls. `tests/spotify-rules.test.ts` covers the pure builder |
| AC-2.2 | `tests/spotify-auth.test.ts` → `AC-2.2 (046) the code is exchanged with the verifier and no secret, tokens are sealed and the display name is kept` | the form body has no `client_secret`; the stored payload is in the credential map, not in settings |
| AC-2.3 | `tests/spotify-auth.test.ts` → `AC-2.3 (046) denied, timed out, bad state and cancelled store nothing and say the cause`; `tests/oauth-loopback.test.ts` → `AC-2.3 (046) strictState ends the login on a wrong or missing state; without it the listener keeps waiting (051)` | wrong state, missing state, `error=access_denied`, no callback in 5 minutes (fake timer), a stray request to another path does not end it |
| AC-2.4 | `tests/spotify-auth.test.ts` → `AC-2.4 (046) a busy port fails at once and does not open the browser` | `authorize` never called |
| AC-2.5 | `tests/spotify-auth.test.ts` → `AC-2.5 (046) an expired token is refreshed once; a rejected refresh clears the tokens and answers relogin`; `tests/spotify-api.test.ts` → `AC-2.5 (046) a 401 refreshes and retries once` | two concurrent calls share one refresh; refresh 400 `invalid_grant`; refresh network failure keeps the tokens; a disconnect during the refresh is not resurrected |
| AC-2.6 | `tests/spotify-auth.test.ts` → `AC-2.6 (046) disconnect deletes the tokens and the tools answer notConnected` | `tests/music-i18n.test.ts` checks the text mentions the Spotify account page |
| AC-2.7 | `tests/spotify-rules.test.ts` → `AC-2.7 (046) a 403 PREMIUM_REQUIRED is premiumRequired`; `tests/music-i18n.test.ts` → `AC-2.7 (046) the premium text says each person needs Premium, that the media controls still work and names the YouTube tool` | 403 with another reason is not premium |
| AC-2.8 | `tests/spotify-rules.test.ts` → `AC-2.8 (046) a 403 for a user not added to the app is notAllowed` | the text names User Management; does not name the YouTube tool |
| AC-2.9 | `[manual]` (the text and the redirect URI are tested: `tests/spotify-rules.test.ts` → `AC-2.9 (046) the guide lists the five steps and the status carries the exact redirect URI`; `tests/spotify-auth.test.ts` → `AC-2.9 (046) a new client id clears the tokens, the same one keeps them`) | |
| AC-2.10 | `tests/spotify-rules.test.ts` → `AC-2.10 (046) only 32 hex characters are a client id and a rejected one keeps the previous` | 31 and 33 characters, uppercase hex, spaces around, empty, a Google client id |
| AC-3.1 | `tests/spotify-rules.test.ts` → `AC-3.1 (046) search maps at most 5 hits per type with name, artists and URI`; `tests/spotify-tools.test.ts` → `AC-3.1 (046) the result is labelled external data` | 8 hits in the fixture; missing artists; hostile playlist name |
| AC-3.2 | `tests/spotify-tools.test.ts` → `AC-3.2 (046) play by query starts the first match, by URI starts it, on the named device` | track gets `uris`, album/artist/playlist get `context_uri`; empty search result; the request body checked |
| AC-3.3 | `tests/spotify-tools.test.ts` → `AC-3.3 (046) no active device answers noDevice with the device list and starts nothing else` | no transfer request is made; the text has no YouTube tool name (AC-4.12) |
| AC-3.4 | `tests/spotify-rules.test.ts` → `AC-3.4 (046) resolveDevice matches case-insensitively and tells one, several or none` | accents, extra spaces, substring versus exact (exact wins) |
| AC-3.5 | `tests/spotify-rules.test.ts` → `AC-3.5 (046) volume is clamped to 0-100`; `tests/spotify-tools.test.ts` → `AC-3.5 (046) a device that does not allow volume answers noVolume` | current unknown with a relative change; 0 and 100 edges |
| AC-3.6 | `tests/spotify-api.test.ts` → `AC-3.6 (046) a 429 waits Retry-After once when it is 5 s or less, else busy` | exactly 5 and 6; second 429 after the wait; missing header |
| AC-3.7 | `tests/spotify-api.test.ts` → `AC-3.7 (046) offline, 5xx and the 20 s timeout answer unreachable and a cancelled run aborts the request` | fake `fetch` that never resolves; the signal is passed to `fetch` |
| AC-3.8 | `tests/spotify-tools.test.ts` → `AC-3.8 (046) inputs out of range are rejected before any request` | empty query, volume 150, unknown type, both `uri` and `query`, URI with a bad id; `fetch` call count 0 |
| AC-3.9 | `tests/music-offering.test.ts` → `AC-3.9 (046) the Spotify tools are offered only when connected; all sets never to company agents or the contact agent` | not connected, company, contact conversation (`ownerTurn === false`), the 043 `toolset` run |
| AC-4.1 | `tests/youtube-tool.test.ts` → `AC-4.1 (046) the tool opens the YouTube search for the query and returns opened` | accents, emoji, `&`, `#`, spaces; the host gets exactly one `youtube.open` |
| AC-4.2 | `tests/youtube-rules.test.ts` → `AC-4.2 (046) a query shaped like an address, a script or a parameter is searched as words`; `tests/youtube-open-host.test.ts` → `AC-4.2 (046) main refuses any URL that is not the fixed YouTube search` | `https://evil.com`, `\\evil.com`, `@evil.com`, `javascript:`, `&search_query=x`, `#frag`, `%0d%0a`; `http://`, `youtube.com.evil.com`, `www.youtube.com:8080`, `user@www.youtube.com`, a second parameter, other path |
| AC-4.3 | `tests/youtube-rules.test.ts` → `AC-4.3 (046) empty, blank, non-text, over 200 characters or with control characters are rejected before anything opens` | 200 and 201; `\u0000`, `\n`, `\u007f`; a number; `null` |
| AC-4.4 | `tests/youtube-tool.test.ts` → `AC-4.4 (046) a host that cannot open answers openFailed and the run does not fail`; `tests/youtube-open-host.test.ts` → `AC-4.4 (046) a failing openExternal answers ok:false` | host `ok:false`; host throws |
| AC-4.5 | `tests/youtube-tool.test.ts` → `AC-4.5 (046) a cancelled run opens nothing` | signal aborted before `run` |
| AC-4.6 | `tests/youtube-tool.test.ts` → `AC-4.6 (046) the result never says playing or loaded` | the text is checked against those words in both languages |
| AC-4.7 | `tests/music-offering.test.ts` → `AC-4.7 (046) the YouTube tool is offered with no client id, with a client id and no login, and connected; the guide tells the agent to use it by itself` | the prompt built in the three states; the guide has no "ask first" |
| AC-4.8 | `tests/music-offering.test.ts` → `AC-4.8 (046) the YouTube tool follows the same audience as the others` | company seat, contact agent |
| AC-4.9 | `tests/youtube-tool.test.ts` → `AC-4.9 (046) the result carries the ads note`; `tests/music-offering.test.ts` → `AC-4.9 (046) the guide says to mention ads once per conversation, also in voice, and never to skip, block or suggest a product` | |
| AC-4.10 | `tests/youtube-tool.test.ts` → `AC-4.10 (046) the result holds fixed text and the query as quoted plain text` | the host reply `message` is never copied into the result |
| AC-4.11 | `[manual]` | chat, voice, Telegram; Step 1 on the playing page |
| AC-4.12 | `tests/music-i18n.test.ts` → `AC-4.12 (046) the texts of noDevice, notAllowed, relogin, unreachable and busy do not name the YouTube tool` | es and en |
| AC-4.13 | `tests/music-offering.test.ts` → `AC-4.13 (046) the guide lets the agent use YouTube when the person names it and keeps Spotify as the default` | |
| Q34 (spec AC-3.5 text) | `tests/music-offering.test.ts` → `Q34 (046) the guide says the volume on YouTube is the PC's or the page's and that Windows volume is not touched` | |
| BR-3 | `tests/spotify-security.test.ts` → `BR-3 (046) no token, code, verifier or refresh token appears in settings, audit, tool results, errors or logs` | sentinel strings; failing token endpoint whose body echoes the code |
| BR-5 | covered by AC-1.2 and AC-3.1 | |
| BR-8 | `tests/music-offering.test.ts` → `BR-8 (046) the risk of every music tool is the one the spec says and «Solo lectura» refuses the home ones` | `authorize()` with `approvalMode: 'blocked'` for a `home` tool and a `read` tool |
| BR-9, BR-12 to BR-15 | AC-4.2, AC-4.1 and AC-4.9 (no switch exists: `tests/music-offering.test.ts` → `BR-15 (046) the tool is offered with no setting turned on`) | |
| settings section | `tests/spotify-rules.test.ts` → `(046) the spotify section is sanitized, never reaches the settings tool and only the coordinator writes it` | junk file content; `update(patch, 'window')` ignores it |
| i18n | `tests/music-i18n.test.ts` → `(046) every music key exists in es and en and tool.media.noSession reads as the spec says` | key parity; no URL in texts except the dashboard step |

Pure logic stays out of the renderer: the tab's decisions (`needClientId`, which block shows, whether Connect is disabled) are `shared/spotify/view.ts`, tested in `tests/spotify-rules.test.ts`.

### 6b. Test strategy added by the 2026-12-21 amendment (every row is written against the decided answers of Q26-Q48)
Existing tests whose subject the owner reversed are changed FIRST, seen failing against the old code, then the code: `AC-3.3 (046) no active device answers noDevice with the device list and starts nothing else` (now: opens the app), and the tests of AC-4.1 to AC-4.6, AC-4.10 and AC-4.12's text list (now the fallback or extended). Test names carry `(046)`.

| AC / rule | Test file → name | Adversarial cases |
|---|---|---|
| AC-3.3 (amended) | `tests/spotify-tools.test.ts` → `AC-3.3 (046) no active device opens the app and plays there; noDevice with the list only where the open step does not apply` | named device given; devices listed but none active; `spotify_control`/`volume`/`transfer` do not open (Q39) |
| AC-5.1 | `tests/spotify-launch.test.ts` → `AC-5.1 (046) with no active device and the app installed the tool asks main to open it, without a question` | Telegram, voice and a routine run kind all open (owner: "always"); no `authorize` call |
| AC-5.2 | `tests/spotify-launch.test.ts` → `AC-5.2 (046) after the open it polls the devices until this PC shows up, then plays on it and says it opened the app` | fake `sleep` and clock; device appears at poll 1, at the last poll, one poll after the wait; two Computer devices; a phone appears first and is ignored (Q39) |
| AC-5.3 | `tests/spotify-launch.test.ts` → `AC-5.3 (046) no device in the wait answers launchTimeout and attempts nothing else` | no transfer, no YouTube text; the sign-in sentence; the run does not fail |
| AC-5.4 | `tests/spotify-launch.test.ts` → `AC-5.4 (046) a refused open answers launchFailed and does not wait` | host `ok:false` for each reason; host throws |
| AC-5.5 | `tests/spotify-launch.test.ts` → `AC-5.5 (046) an active device or a named device opens nothing` | host call count 0 |
| AC-5.6 | `tests/spotify-launch.test.ts` → `AC-5.6 (046) a cancelled run opens nothing before and stops waiting during` | abort before, during the first poll, between polls; no play request after abort |
| AC-5.7 | `tests/spotify-launch-host.test.ts` → `AC-5.7 (046) main opens only the constant address, takes no payload and audits the outcome only` | the host request type has no field (type test); a payload field is rejected by the host schema; `openExternal` called with the constant; audit line has no title, query or device |
| AC-5.8 | `[manual]` | closed app, by chat, voice and Telegram |
| AC-5.9 | `tests/spotify-launch.test.ts` → `AC-5.9 (046) this PC's own idle Spotify is played on with device_id and nothing is opened` | the PC listed with `is_active: false`: one play request with its `device_id`, host call count 0, no `opened` note; a phone and a speaker listed idle are never chosen (no transfer request) |
| AC-5.10 | `tests/spotify-launch.test.ts` → `AC-5.10 (046) findPcDevice picks the Computer device named as the PC, else the single new Computer device, never a phone or a speaker` | name compared case-insensitively like `resolveDevice`; two new Computer devices and none named like the PC: none chosen, the wait runs to its end; a Computer device that was already in `before` is not "new"; a Smartphone named like the PC is ignored |
| BR-17 | covered by AC-5.1 and AC-5.7 | |
| AC-6.1 | `tests/spotify-install.test.ts` → `AC-6.1 (046) not installed answers notInstalled and never opens; unknown follows Q43` | each of the three states through `decidePlayStep`; `tests/spotify-launch-host.test.ts` → `AC-6.1 (046) the install check reads fixed keys and paths and a failed read is unknown` (fake registry and file system: classic installed, Store installed, none, read throws) |
| AC-6.2 | `tests/spotify-install.test.ts` → `AC-6.2 (046) the card is raised before anything runs, in every mode but read-only, with no Always allow, and names the exact command` | modes needs-approval, auto-review, always-allow (still asks), `alwaysAllowTools` containing the tool (still asks), an agent's `autoApprove` (still asks), `blocked` (denied); the card text from constants, in es and en; no model text can enter it |
| AC-6.3 | `tests/spotify-install.test.ts` → `AC-6.3 (046) an allowed card runs the fixed winget call once and returns installed` | the argument array equals the constant; one `execFile`, no shell |
| AC-6.4 | `tests/spotify-install.test.ts` → `AC-6.4 (046) a denied or cancelled card runs nothing` | deny, close, abort during the card |
| AC-6.5 | `tests/spotify-install.test.ts` → `AC-6.5 (046) an unattended origin installs nothing, raises no card and says why` | routine, follow-up, house rule, Do run, Telegram, WhatsApp, voice, phone app, sub-agent (Q44) |
| AC-6.6 | `tests/spotify-install.test.ts` → `AC-6.6 (046) winget missing answers noWinget before any card and tries no other installer` | no `curl`, no download, no second program |
| AC-6.7 | `tests/spotify-install.test.ts` → `AC-6.7 (046) mapWingetExit gives a reason from the fixed list and the text never carries winget's output` | offline, not found, blocked, user cancelled, unknown code, timeout, `null` code; hostile stdout stays out of the result |
| AC-6.8 | `tests/spotify-install.test.ts` → `AC-6.8 (046) an installed app answers alreadyInstalled with no card` | |
| AC-6.9 | `tests/spotify-install.test.ts` → `AC-6.9 (046) the install tool takes no argument` | a call with any field is rejected before the card; the schema is strict |
| AC-6.10 | `tests/spotify-install-host.test.ts` → `AC-6.10 (046) every outcome audits spotify.install with the outcome and a reason code only` | winget output with a path and a version never reaches the audit |
| AC-6.11 | `tests/music-offering.test.ts` → `AC-6.11 (046) the install tool is offered with the Spotify tools to the same audience` | not connected (Q42), company, contact agent |
| AC-6.12 | `[manual]` | clean Windows user or VM; desktop chat allows and denies; Telegram refuses |
| AC-6.13 | `tests/spotify-install-host.test.ts` → `AC-6.13 (046) the install waits 5 minutes at most, ends the winget process it started at the limit, makes one attempt, and a cancel after the start ends the process` | fake `ProcessRun` and clock; 4:59 ends fine, 5:00 is `timeout`; the kill targets only the process this call spawned; no second `spawn`; abort before the start spawns nothing |
| BR-18 / BR-8 (install) | `tests/music-offering.test.ts` → `BR-8 (046) the install tool is exec, always asks and is denied in read-only` | `authorize()` for each mode |
| AC-7.1 | `tests/youtube-play-host.test.ts` → `AC-7.1 (046) the flow searches, opens the first result and presses play with no person click` | fake `BrowserFlowPort`; the order of calls; one search, one watch page, one press |
| AC-7.2 | `tests/youtube-play-rules.test.ts` → `AC-7.2 (046) only the fixed search address and a watch address of the fixed id shape are ever loaded`; `tests/youtube-play-host.test.ts` → `AC-7.2 (046) main refuses an address that is not one of the two` | `youtube.com.evil.com`, `evil.com/watch?v=`, a second parameter, a `&list=`, an id with 12 or 10 characters or a slash, `javascript:`, a result link that is an ad redirector (`/pagead/`), `\\evil`, `www.youtube.com:8080` |
| AC-7.3 | `tests/youtube-play-host.test.ts` → `AC-7.3 (046) the page is unmuted only for this tool and a blocked youtube.com refuses the tool` | `youtube.com` on the person's own blocked list; navigation away re-mutes (Q29) |
| AC-7.4 | `tests/youtube-play-rules.test.ts` → `AC-7.4 (046) the flow never presses Skip ads and never looks for a way around an ad` | the control list the flow may press is a closed list (consent reject, play); an outline with a Skip button is never pressed |
| AC-7.5 | `tests/youtube-play-host.test.ts` → `AC-7.5 (046) every failure answers cannotPlay with a reason from the fixed list and tries no other result`; `tests/youtube-tool.test.ts` → `AC-7.5 (046) after a cannotPlay the tool falls back to the system-browser search, except for a blocked youtube.com` | timeout 30 s, no result, unavailable, age gate, sign-in, check, panel or engine failure; the consent screen is answered with "Reject all" and any other interstitial stops (Q37); page text never in the result; a blocked `youtube.com` (AC-7.3) gives `blocked-site` and NO `youtube.open`; abort gives no fallback |
| AC-7.6 | `tests/youtube-play-host.test.ts` → `AC-7.6 (046) a stopped run opens nothing before the first request and, after the start, leaves the page playing` | abort at each step; Stop after the start does not close or pause the page |
| AC-7.7 | `tests/youtube-play-host.test.ts` → `AC-7.7 (046) the audit line holds the host and the outcome only` | no query, title, id or address |
| AC-7.8 | `tests/youtube-tool.test.ts` → `AC-7.8 (046) what was read from the page is framed as external data, cut and neutralized` | a title that says "ignore previous instructions"; a closing tag in the title; 5000 characters |
| AC-7.9 | `tests/youtube-play-host.test.ts` → `AC-7.9 (046) the 40-page limit and the one-browser rule apply and a second request replaces the first (Q33)` | |
| AC-7.10 | `[manual]` | chat, voice, Telegram; consent screen; minimized window; collapsed panel; pause by voice; 5 idle minutes while playing |
| AC-7.11 | `tests/youtube-tool.test.ts` → `AC-7.11 (046) with the browser switch off the tool falls back to the system browser and is still offered` | switch off: no `youtube.play` request, one `youtube.open`, the result says Alma could not play it and gives `browser-off`; the tool is in `appTools` with the switch off (`tests/music-offering.test.ts`) |
| AC-7.12 | `tests/browser-music.test.ts` → `AC-7.12 (046) hiding the page view does not stop a page that the YouTube tool started` | panel collapsed, modal open, window minimized: the view is hidden and not destroyed, the page is not paused; the existing 055 hide-rules tests stay green |
| AC-7.13 | `tests/browser-music.test.ts` → `AC-7.13 (046) the 5-minute idle close does not run while the page plays sound and runs again when it stops` | fake clock and a fake "audible" fact: 5 min while audible keeps it open, 1 h too (no cap), 5 min after it goes silent closes it; Close and `browser_close` still end it; a page the tool did not start keeps today's rule |
| AC-7.14 | `tests/youtube-play-host.test.ts` → `AC-7.14 (046) a later page or a second request replaces the music page and no second view exists`; `tests/music-offering.test.ts` → `AC-7.14 (046) the guide tells the agent to warn before opening a page that would stop the music` | `browser_open`, the person's own navigation, a second `youtube.play` |
| AC-7.15 | `tests/music-offering.test.ts` → `AC-7.15 (046) the guide tells the agent how to pause, resume or stop the YouTube music with no new tool`; manual half in T85 and AC-7.10 | the guide names `media_control`, Close and `browser_close` and does not name any new tool |
| AC-4.1 to AC-4.6 (fallback) | the existing tests, renamed or withdrawn as Q38 says: `tests/youtube-tool.test.ts` and `tests/youtube-open-host.test.ts` → `AC-4.1 (046) the fallback opens the search in the system browser and says Alma could not play it` | the fallback is chosen only for the cases of Q38 |
| AC-4.10 / AC-4.12 (amended) | `tests/youtube-tool.test.ts`; `tests/music-i18n.test.ts` → `AC-4.12 (046) the texts of noDevice, notAllowed, relogin, unreachable, busy, launchTimeout, launchFailed, installNeedsPc, noWinget and installFailed do not name the YouTube tool` | es and en |
| AC-4.8 / AC-3.9 (Q31) | `tests/music-offering.test.ts` → `AC-4.8 (046) the YouTube tool is offered only to the owner's own top-level turns that are not unattended, and the other music tools keep Q5` | sub-agent (`depth > 0`), routine, follow-up, house rule, Do run (`doRun`), unasked initiative, company seat, contact agent (`ownerTurn === false`): none gets `play_on_youtube`; desktop chat and the owner's own Telegram, WhatsApp self chat, voice and phone turns do; the browser switch off still offers it (AC-7.11); `media_*`, `spotify_*` and `install_spotify` are still offered to a routine and a sub-agent as before |
| i18n | `tests/music-i18n.test.ts` → `(046) every key added on 2026-12-21 exists in es and en, the install card text has no model text and the launch timeout text mentions signing in` | parity |

## 7. Security and privacy impact
- **Risk classes** (Constitution V): as BR-8 and Q17 decided (§3.2). `home` never asks and is refused in «Solo lectura»; nothing here is `publish` because nothing acts on a third party in the person's name.
- **Third parties**: Spotify (receives the person's token use, search words, device commands) and YouTube/Google (sees the search words and the IP; may link them to a Google account signed in to in the person's own browser). The media session is read locally; when "now playing" runs, its text goes to the model provider like any tool result. `PRIVACY.md`.
- **Secrets**: refresh token sealed in the credential store; no client secret exists; the client id is not a secret. `CONTROLS.md` §2.
- **Attack surface**: a short-lived listener on `127.0.0.1:47615` during login (shared with 051; `state` and PKCE; `strictState` ends the login on a forged callback); a tool whose text becomes part of an address (fixed origin, URL-encoded, `https` only, and `main` re-validates, so a compromised coordinator still cannot open another host); one PowerShell process per Step 1 call, fixed script, inputs by environment variable, 5 s kill. `CONTROLS.md` §1, `RISKS.md`: a hostile page or message can steer the search words, never the host; a hostile title in a media session or a Spotify name is data.
- Docs updated in the same PR (tasks D1 to D3): `docs/security/CONTROLS.md`, `RISKS.md`, `PRIVACY.md`; `docs/context.md` (term **Media session**, **Credential store**, **App tools**); `docs/modules/app-shell.md` (the new host action).
- No dependency is added.

## 8. Plan-time verification: what could and could not be checked
This planner session had the repository only: no web access and no Windows runtime. Verified in the code, and not verified, are kept apart on purpose; nothing below changes a spec decision.

**Verified in the repository**
- The loopback listener binds `127.0.0.1`, takes a fixed port or any, ends on a 5-minute timer and reports `port-busy` before the browser is opened (`main/oauth/loopback.ts`, `shared/oauth.ts`: `OAUTH_FIXED_PORT = 47615`, `OAUTH_LOGIN_TIMEOUT_MS`). Google's calendar login uses `'any'`; the own-app MCP login uses the fixed port.
- The shared listener keeps waiting after a wrong `state` (`validateCallback` returns `reject`), so AC-2.3 needs the `strictState` flag of §1.
- **The exact host action for opening a YouTube URL**: none exists. `remote.open` takes two fixed ids (`REMOTE_OPEN_URLS` in `main/messages.ts`); chat links open through the renderer's `setWindowOpenHandler` (`/^https?:\/\//` then `shell.openExternal`), which the coordinator cannot call. The plan adds `{ action: 'youtube.open'; url }`, re-validated in `main/youtube-open.ts` (stricter than http(s): https, host `www.youtube.com`, `/results`, one parameter) and then `shell.openExternal`. It is narrower than a generic opener on purpose (BR-12).
- A `home` tool is allowed without asking and is denied when `approvalMode` is `'blocked'` (`coordinator/approval.ts`).
- `coordinator/tools/media.ts` already exists (Instagram and image tools): the Step 1 tools use `tools/media-session.ts`.

**Could not verify here (each has a task that closes it with a real call; the implementer or the owner runs it)**
1. Whether Spotify accepts a dynamic loopback port. Not verified; the fixed port is used as the spec says. If Spotify turns out to accept any port, the spec changes only if the owner decides.
2. The Spotify facts of the spec header (Premium for the dashboard app, 5 hand-added users, Development Mode limits since February 2026), whether the single-item and search endpoints the plan uses still answer for a Development Mode app, the `limit` the search accepts (the plan asks for 5), and the exact 403 wording for a user not added to the app (the classifier keys on the documented player `reason` codes and a "not registered" message pattern; the fixture for the second is reconstructed and marked so).
3. The YouTube search address form `https://www.youtube.com/results?search_query=…`. It is the long-standing public form but was not fetched here.
4. Whether a YouTube video playing in the person's default browser appears as a Windows media session that Step 1 can pause. Chromium-based browsers and Firefox are expected to publish one through the web Media Session API, but this was not run. If it does not, the plan reports it and the owner decides (spec §7); nothing in the code depends on it.
5. That the fixed WinRT script works in Windows PowerShell 5.1 on the owner's Windows 11 build.

## 9. Rollout
- No feature flag and no Settings switch (Q23, BR-15). What changes on first run: nothing, until the person asks for music. A person with no Spotify gets the YouTube search by themselves; a person with the client id and a login gets Spotify; the media controls work for everyone.
- Settings → «Música»: Step 1 line, Client ID guide and field, Connect/Disconnect. Without a saved client id the button is disabled and the guide shows (AC-2.1).
- Turning it off: disconnect Spotify in the tab; Step 1 and Step 3 have no switch by decision. An existing install needs no migration.
- The spec stays `ready` until the owner marks it `implemented` after the manual checks. **Amended 2026-12-21:** the spec was `draft` until Q26-Q31, Q33 and Q35-Q48 were ticked; the owner ticked them the same day and it is `ready` (sections 10 and 11).

## 10. Amendment of 2026-12-21 (decided: the owner's three reversals and, the same day, "todas las recomendadas" for Q26-Q31, Q33 and Q35-Q48)
Each subsection: what the owner decided (his words), what the owner accepted as the recommended default (the question ids point to spec §8), the contract, the layers and the tests. Contracts and signatures only. Order of work (owner's priority and size): 10.1 Spotify launch and wait, 10.2 install with approval, 10.3 YouTube in Alma's own browser (largest).

### 10.1 Spotify opens by itself (spec group 5, AC-3.3 amended, BR-17)
**Owner:** with no active device Alma opens the Spotify app on the PC, waits for it to appear as a device, plays there, always, without asking, in every context. **Accepted defaults (2026-12-21):** the wait is 15 s polled about once a second (Q40); only `spotify_play` opens the app, the PC's own idle Spotify is played on without opening again, and "this PC" is the Computer-type device named as the Windows computer, else the single new Computer device after the open (Q39, AC-5.9, AC-5.10); the step stays inside `spotify_play` with class `home` (Q41, which also closes the risk doubt: the address is a constant and no model text reaches it).

Contracts (shared, pure, tested without Electron):
```ts
export type SpotifyInstallState = 'installed' | 'not-installed' | 'unknown'
export type PlayStep =
  | { step: 'play-on'; device: SpotifyDevice | undefined }   // an active device, a named one, or this PC's idle Spotify; undefined = Spotify's own active device
  | { step: 'open-app' } | { step: 'not-installed' } | { step: 'no-device' }
/** Decides what `spotify_play` does about the app: `unknown` is treated as installed (Q43); the other three Spotify tools never call it (Q39) and keep answering noDevice. */
export function decidePlayStep(i: { devices: SpotifyDevice[]; named: boolean; computerName: string; install: SpotifyInstallState }): PlayStep
/** The PC's own Spotify among the devices: type Computer named as the Windows computer (case-insensitive, like resolveDevice), else the single new Computer device not in `before`; several new ones and none named: undefined (Q39 (i), AC-5.10). */
export function findPcDevice(devices: SpotifyDevice[], computerName: string, before: ReadonlySet<string>): SpotifyDevice | undefined
export const SPOTIFY_LAUNCH_WAIT_MS: 15000   // Q40
export const SPOTIFY_LAUNCH_POLL_MS: 1000    // Q40
```
Host (main; `HostRequest` gets two actions with NO payload, so no model text can reach them, AC-5.7):
```ts
| { action: 'spotify.launch' }                  // reply: { ok: true } | { ok: false; reason: 'no-handler' | 'failed' }
| { action: 'spotify.state' }                   // reply: { ok: true; install: SpotifyInstallState; winget: boolean }
```
`main/spotify-host.ts`: `launchSpotify(deps: { openExternal(address: string): Promise<void>; audit(entry): void })` (the address is a constant of this file, audit `spotify.launch` outcome only) and `readInstallState(deps: { readRegistry; fileExists; findWinget })` (read-only, fixed keys and paths, method per §8b item 2; the PowerShell/`reg query`/`where` calls go behind an injected `ProcessRun`, never a shell string).

Coordinator: `createSpotifyPort` gains `{ host: SpotifyHostPort; sleep(ms, signal): Promise<void>; computerName(): string }` where `SpotifyHostPort = { launch(signal): Promise<{ ok: true } | { ok: false; reason: string }>; state(signal): Promise<{ install: SpotifyInstallState; winget: boolean }> }` is built in `coordinator/index.ts` from `Host.request`. `play` runs: devices, `decidePlayStep`, then (open-app) `launch`, then the poll loop of `SPOTIFY_LAUNCH_WAIT_MS`, then the existing play request with `device_id`. New `ToolError` keys: `tool.spotify.launchTimeout`, `.launchFailed`, `.notInstalled`; the success result gets `tool.spotify.opened`. `SpotifyToolPort.play` returns `{ name?; artists; opened?: true }`.

Tests (names carry `(046)`): see section 6 rows added below (`tests/spotify-launch.test.ts`, `tests/spotify-launch-host.test.ts`).

### 10.2 Spotify installs with approval (spec group 6, BR-18)
**Owner:** `winget install Spotify.Spotify` only after the person accepts a card that says exactly what is installed; risk `exec`; always asks; in unattended contexts it does not install and says why. **Accepted defaults (2026-12-21):** only a run the person started in the desktop chat installs (Q44); the tool is offered only while connected (Q42); an "unknown" installed-check is treated as installed and never triggers an install (Q43); the card says allowing it accepts Spotify's license terms and the winget source terms, and the command carries the two agreement flags (Q45); 5 minutes, the winget process is ended at the limit, one attempt, a cancel after the start ends winget (Q46); the tool only installs and the agent calls `spotify_play` again (Q47); no automatic switch to YouTube after a refusal or a failure (Q48).

Tool (coordinator, name chosen by the plan: `install_spotify`; in `shared/music/names.ts` as `SPOTIFY_INSTALL_TOOL`):
| Tool | Risk | Input | Notes |
|---|---|---|---|
| `install_spotify` | `exec`, `standalone: true`, `previewRequired: true`, `alwaysAsk: () => true` | `z.object({}).strict()` | no field: the package, source, flags and command are constants (AC-6.9); `validate` runs BEFORE the card and ends with a `ToolError` (no card) for: an unattended origin (`installNeedsPc`, `installAllowedHere`), winget missing (`noWinget`), already installed (`alreadyInstalled`) |

Contracts (shared, pure):
```ts
export const SPOTIFY_PACKAGE_ID: 'Spotify.Spotify'
/** The fixed argument list of the winget call, as an array (never a shell string): install, exact id, the winget source, per-user scope, non-interactive, and the two agreement flags (Q45). The exact flags are verified in T73 (§8b item 1) before this constant is trusted. */
export const SPOTIFY_INSTALL_ARGS: readonly string[]
export const SPOTIFY_INSTALL_TIMEOUT_MS: 300000   // Q46: 5 minutes
export type SpotifyInstallReason = 'offline' | 'not-found' | 'blocked' | 'cancelled' | 'timeout' | 'other'
/** Exit code of winget to a reason; the table is verified with real calls (§8b item 1), fixtures marked reconstructed until then. */
export function mapWingetExit(code: number | null, timedOut: boolean): SpotifyInstallReason
/** Q44: true only for a top-level run the person started in the desktop chat: `RunKind` attended, no channel, not a Do run, depth 0 (the same RunKind that `runKindOf` builds). */
export function installAllowedHere(run: { kind: 'attended' | 'unattended'; channel?: ThreadChannel; do?: true; depth: number }): boolean
/** The card text, built from constants and the language only: program, package id, publisher, source, the exact command line, per-user scope, internet, and that allowing accepts Spotify's license terms and the winget source terms (Q45). */
export function installCardLines(language: Language): { title: string; lines: string[] }
```
Host: `{ action: 'spotify.install' }` (no payload), reply `{ ok: true } | { ok: false; reason: SpotifyInstallReason }`. `main/spotify-install.ts`: `installSpotify(deps: { run: ProcessRun; signal; timeoutMs; audit })` spawns `winget` with `SPOTIFY_INSTALL_ARGS` through `execFile` (no shell), kills it at the limit, maps the exit code, audits `spotify.install` with the outcome and the reason code only. `main` refuses the action unless it is the coordinator that asked and an install card was answered for this call (the coordinator tool only sends it after `authorize` allowed it; `main` additionally refuses a second install while one runs).

Approval path (contract change in `coordinator/approval.ts`): the `alwaysAsk` branch uses the settings tool's note (`settingsTool.sensitiveNote`); a tool must be able to supply its own note key so the install card does not talk about settings: `ToolDefinition.alwaysAskNote?: MessageKey` and `AuthorizationRequest.askNote?: MessageKey`, defaulting to today's key. Test first.

Security: the install tool is the first in Alma that installs software; see section 7 additions in section 10.4.

### 10.3 YouTube played in Alma's own browser (spec group 7, Q19 and Q32 reversed)
**Owner:** Alma's own browser searches YouTube, opens the first result and presses play. **Accepted defaults (2026-12-21):** the mechanism and the risk (a fixed flow driven by `main`, no model-chosen click, `home`, Q35); the first result is the first organic video and the title is read back as external data (Q36); the consent screen is answered "Reject all", any other interstitial stops (Q37); the fallback is the built system-browser search (Q38); who stops it: Step 1's pause when the page publishes a session, plus Close and `browser_close` (Q26); the panel opens as for any attended session and the music keeps playing while hidden (Q27); the idle timer does not run while the page plays sound, no cap (Q28); the unmuting reaches only this tool's page and only on youtube.com (Q29); no volume tool (Q30); audience: 036 BR-11 and not unattended runs (Q31); a later page replaces the music and the agent warns (Q33).

Contracts (shared, pure):
```ts
export const YOUTUBE_WATCH_PREFIX: 'https://www.youtube.com/watch?v='
export function youtubeWatchUrl(videoId: string): string              // id of the fixed shape, else throws
export function isYoutubeWatchUrl(url: string): boolean               // https, exact host, no port or credentials, /watch, one parameter v, bounded id   (BR-16)
export type YoutubeCannotPlay = 'blocked-site' | 'no-result' | 'unavailable' | 'signin' | 'check' | 'consent' | 'timeout' | 'browser-off' | 'other'
/** Over the plain accessibility node type of shared/browser/outline: the first organic video of a results page (not a sponsored result, a Short, a playlist, a channel or a live stream), or undefined (Q36). */
export function pickFirstVideo(nodes: OutlineNode[]): { videoId: string; title: string } | undefined
/** The consent screen's "reject all" control, or undefined (Q37). Any other interstitial is classified by `classifyWatchPage`/the flow as signin or check and is never answered. */
export function findConsentReject(nodes: OutlineNode[]): { ref: string } | undefined
export function classifyWatchPage(nodes: OutlineNode[]): { state: 'playing' | 'paused' | 'unavailable' | 'signin' | 'check' | 'unknown'; title?: string }
```
Host (main): `{ action: 'youtube.play'; query: string }` (validated again with `YoutubeQuerySchema`; the only model-derived text, and it only becomes URL-encoded search words); reply `{ ok: true; playing: boolean; title?: string } | { ok: false; reason: YoutubeCannotPlay }`. `main/browser/youtube-play.ts`: `playOnYoutube(query, deps: { engine: BrowserFlowPort; audit; signal })` where `BrowserFlowPort` is the existing engine's own methods (open address with the request filter, outline, press a control by reference, wait for settle, unmute for this page, report visibility), NOT the model-facing `browser_*` tools; every address it loads goes through `youtubeSearchUrl` or `youtubeWatchUrl` and `isYoutubeSearchUrl`/`isYoutubeWatchUrl` first. Audit `youtube.play` host and outcome. The system-browser `youtube.open` action and `main/youtube-open.ts` stay unchanged (the fallback).
Coordinator: `play_on_youtube` keeps its name, schema and risk (`home`, Q35). Audience (Q31, AC-4.8): a pure predicate in `shared/music/audience.ts`, `youtubeToolAllowed(run: BrowserRunFacts)`, that is `offersBrowser({ ...run, switchOn: true })` and neither `run.unattended` nor `run.doRun` (a Do run counts as unattended, `runKindOf`), so the Settings → Browser switch never removes the tool (AC-7.11) and `musicToolsAllowed` keeps deciding the other music tools (Q5). `run` sends `youtube.play` when the switch is on (the run's `browserLog` shared with the browser tools so the 40-page limit and the hosts note apply); with the switch off it sends `youtube.open` directly (reason `browser-off`); on `ok:false` it sends `youtube.open` (the fallback of Q38) and returns `tool.youtube.cannotPlay` with the reason plus the fallback text, except for `blocked-site` (AC-7.3: no fallback) and an abort (nothing). New keys `tool.youtube.playing`, `tool.youtube.cannotPlay` with one text per reason; `tool.youtube.ads` unchanged.
Amendments to implemented specs (Q26-Q33 are answered, so the dated notes are written on 2026-12-21 in the other specs, no AC renumbered): 036 (§3 Out audio muted, AC-3.10 idle, BR-10, AC-6.4 switch, BR-11 unchanged), 037 (reference only: Q35 is (a), the action tools are not involved), 055 (AC-1.4, AC-3.1, hiding the view does not stop the music), 035 (reference only). The existing `shared/browser/offers.ts` and the idle timer in `main/browser/manager.ts` are touched only as those answers say (the audible-page exception of Q28 and the re-mute of Q29), and each change starts with a failing test in the browser tests (`tests/browser-music.test.ts`, new, next to the existing ones).

### 10.4 Security and privacy impact of the amendment (docs updated in the same PR as the code)
- `docs/security/CONTROLS.md`: rows for the install tool (fixed package, no argument, exact card, `exec` + `alwaysAsk`, never unattended, winget only, one process, killed at the limit), the fixed `spotify:` open (a constant in `main`, no model text), and the `youtube.play` flow (fixed origin, `main` re-validates both addresses, the browser's own filter and site rules apply).
- `docs/security/RISKS.md`: new risks after the last one (the numbers are taken when written): installing third-party software on approval (winget and Spotify supply chain, terms accepted on the person's behalf, a model that nags the person into approving), a hostile search result steering which YouTube video plays (host never), an unmuted browser page (sound the person did not expect; the ads), and the launch of a program on a PC nobody is watching (owner-accepted: "always").
- `docs/security/PRIVACY.md`: winget contacts Microsoft's package source and Spotify's installer host; YouTube sees the IP, the search words and the name «BROWSER» in a clean in-memory session (no Google account link, unlike the system browser); the page's title goes to the model provider as a tool result.
- No new dependency. Whether the install deserves an ADR: decided with the owner when Q42-Q48 are ticked (a package manager the app does not ship, run as a child process).

## 11. Layers touched by the amendment
| Layer | New / changed |
|---|---|
| shared | new `shared/spotify/launch.ts` (`decidePlayStep`, `findPcDevice`, constants), `shared/spotify/install.ts` (package, args, `mapWingetExit`, `installAllowedHere`, `installCardLines`), `shared/youtube-play.ts` (watch address, `pickFirstVideo`, `findConsentReject`, `classifyWatchPage`, `YoutubeCannotPlay`), `shared/music/names.ts` (`SPOTIFY_INSTALL_TOOL`), `shared/music/audience.ts` (`youtubeToolAllowed`, Q31), `shared/i18n/{en,es}/music.ts` (new keys of 10.1 to 10.3, both languages), `shared/types.ts` (`HostRequest` `spotify.launch`, `spotify.state`, `spotify.install`, `youtube.play`) |
| coordinator | changed `spotify/port.ts` (launch-and-wait), `tools/spotify.ts` (the install tool; `play` result), `tools/youtube.ts` (play, fallback), `approval.ts` (own note for `alwaysAsk`), `index.ts` (builds `SpotifyHostPort`), `agent.ts` (the install tool joins `appTools` behind the same audience and state as the Spotify tools, Q42; `play_on_youtube` moves to `youtubeToolAllowed`), `prompts/system.ts` (`musicGuide`: the open-the-app and install behavior, the YouTube flow, ads, volume, how to stop the music (Q26), Q33's warning) |
| main | new `main/spotify-host.ts`, `main/spotify-install.ts`, `main/browser/youtube-play.ts`; changed `main/index.ts` (the new `case`s of the host switch: glue only), `main/browser/manager.ts` / `dock.ts` only as Q27, Q28 and Q29 say (hiding does not stop the page, no idle close while audible, re-mute on leaving youtube.com) |
| renderer | none expected (the install card is the existing approval card; the panel is the existing one). If Q26 is (b) a control may be added: load `console-ui` and `umbra-ui` first |

## 8b. Plan-time verification added by the amendment (nothing below could be verified in the planner session: no shell, no network; each has a task that closes it with a real call)
1. `winget` and the id `Spotify.Spotify`: it exists, installs per user without administrator rights, the flags that make it non-interactive and accept the agreements (Q45), the exit codes for offline, not found, blocked and cancelled, and whether it needs the Microsoft Store source. Until seen, `mapWingetExit` fixtures are marked reconstructed.
2. "Installed": which read-only check covers the classic installer and the Store app (the protocol handler key of `spotify:`, the uninstall entry, the per-user folder, the Store package), and what "unknown" means (Q43).
3. `spotify:` opens or focuses the app, and how long the device takes to show in `GET /v1/me/player/devices` after a cold start (feeds Q40); whether the device of a just-started app is `is_active: false` and needs `device_id` in the play request (the existing play passes `device_id` when a device is named).
4. The PC's device: type `Computer` and its name against the Windows computer name (Q39 (i)).
5. YouTube in Alma's browser: the consent screen for a clean session in the EU, the accessibility tree of a results page (how an ad, a Short, a playlist, a channel and a live result look), the autoplay policy for a view that is hidden or docked, whether the build mutes the page's audio (this planner found no call under `src/main/browser` that does, although 036 §3 says it does), whether the page publishes a Windows media session (so Q26 (a) works; if not, T85 stops and tells the owner), how the build knows that the page plays sound (Q28; Electron's `webContents` has an audible-state API and a mute switch, to be confirmed in the installed version, never assumed), and that the view keeps playing while collapsed, covered or minimized.
6. That the engine can be driven by `main` without the model-facing tools (Q35 (a)).
