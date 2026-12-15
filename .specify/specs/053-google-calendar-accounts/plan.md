# 053 — Plan

<!-- Spec 053 is `ready` (Q19, Q20, Q21 decided by the owner on 2026-12-14: "go ahead with the recommended options"). Contracts and signatures only. Written by `planner` on 2026-12-14. Google facts below were read from Google's pages on 2026-12-14 (§9); the ones not confirmed there are marked. -->

## 1. Approach
Google is a second calendar kind (`google`) in 050's registry, next to `ical`. An account (one Google sign-in) owns several calendar entries; its tokens live sealed in 051's credential store, the person's own OAuth client id and secret live sealed in settings (like an MCP `clientSecret`, 051 AC-6.1). Every decision is a pure function in `shared/calendar/google/*` (scopes, who may write where, status transitions, the idempotency key, the event body and the card rows, the wizard's steps as data). The coordinator holds a thin shell: a Google auth adapter (PKCE, authorization URL, code exchange, refresh, revoke over `fetch`), a Calendar API client behind an injected port, a `GoogleSource` implementing 050's `CalendarSource`, and the three write tools.

Rejected: (a) the MCP SDK's `OAuthClientProvider` path for Google (built around MCP discovery and dynamic registration; Google has fixed endpoints and a person-supplied client, so a small adapter over 051's loopback, validator, URL guard and store is clearer); (b) the `googleapis` package (large; the Calendar REST API is six calls through the same guarded `fetch`); (c) an Alma-owned client (Q19: not now); (d) requesting write power at sign-in for everyone (Q21).

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | NEW `src/shared/calendar/google/{scopes,policy,event,card,wizard,status}.ts`; `src/shared/calendar/types.ts` (`CalendarKind` gains `'google'`, `CalendarStatus` gains `'needs-reconnect'`, `CalendarEntry.account?`, `remoteId?`); `src/shared/types.ts` (`Settings.calendars.google`, the `calendar.google.*` requests, a calendar card in `PendingApproval['preview']`); `src/shared/i18n/{es,en}/calendar-google.ts` | pure rules used by the coordinator, the window and the export |
| coordinator | NEW `src/coordinator/calendar/google/{auth,api,source,accounts-service}.ts`; NEW `src/coordinator/tools/calendar-write.ts`; `src/coordinator/calendar/service.ts` (register the `google` source); `tools/index.ts` and `agent.ts` (offer the write tools per audience); `src/coordinator/index.ts` (the `calendar.google.*` requests) | network, tokens and tools |
| main | `src/main/settings.ts` (persist `calendars.google`, client secret sealed and masked toward the window, export without secrets) | persistence and sealing |
| renderer | the calendars section from 050 (account rows) + NEW `GoogleSetupWizard.tsx`, `CalendarWriteCard.tsx` wired in `ToolCard.tsx` | UI only; UI tasks load `console-ui` and `umbra-ui` |
| tests | NEW `tests/calendar-google-*.test.ts` (§6), a fixture server `tests/support/google-fake.ts` (like 051's `oauth-host.ts`) | |

No new arrow breaks `docs/architecture.md`: `shared/calendar/google` imports `shared/oauth` (051), `shared/calendar` (050) and Zod; `electron` is not touched (the browser opens through 051's `oauth.authorize` host request).

## 3. Contracts
### 3.1 Types (`shared/calendar/google/*`, `shared/types.ts`)
```ts
export type GoogleAccess = 'read' | 'edit'                         // Q21; 'read' is the default
export const GOOGLE_SCOPES: Record<GoogleAccess, readonly string[]>
//   read -> ['https://www.googleapis.com/auth/calendar.readonly']   (reads events and the calendar list)
//   edit -> ['https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/calendar.events']
export interface GoogleAccount { id: string; address: string; access: GoogleAccess }      // address = the account's email, shown to tell accounts apart; no token
// Settings.calendars.google: { clientId: string; clientSecret?: string /* sealed on disk, masked to the window */; accounts: GoogleAccount[] }
// CalendarEntry (050) gains: account?: string (GoogleAccount.id), remoteId?: string (Google's calendar id); readOnly = the account is 'read' OR Google's accessRole is not owner/writer
// credential slot (051): credentialSlot('google', account.address, 'https://accounts.google.com'), payload { refreshToken, accessToken?, expiresAt? }

// Requests (window -> main -> coordinator):
//   { method: 'calendar.google.saveClient'; clientId: string; clientSecret: string }   -> { ok: true } | { ok: false; error: 'malformed-id' | 'empty-secret' | 'no-secure-storage' }
//   { method: 'calendar.google.connect'; access: GoogleAccess }                        -> { ok: true; account: GoogleAccount; calendars: GoogleCalendarChoice[] } | { ok: false; error: ConnectError }
//   { method: 'calendar.google.choose'; account: string; picks: { remoteId: string; label?: string }[] }
//   { method: 'calendar.google.refreshList'; account: string }
//   { method: 'calendar.google.disconnect'; account: string }
//   { method: 'calendar.google.reconnect'; account: string; access?: GoogleAccess }    // «Reconnect», «Reconnect with editing» (AC-2.7)
export type ConnectError = 'denied' | 'timed-out' | 'cancelled' | 'port-busy' | 'invalid-client' | 'duplicate' | 'ceiling' | 'offline' | 'no-secure-storage' | 'no-client'
```
### 3.2 Pure functions (`shared/calendar/google/*`; tested without network)
```ts
// scopes.ts
export function scopesFor(access: GoogleAccess): string[]
export function authorizationUrl(i: { clientId: string; redirectUrl: string; state: string; challenge: string; access: GoogleAccess; loginHint?: string }): string
//   https://accounts.google.com/o/oauth2/v2/auth: response_type=code, code_challenge_method=S256, access_type=offline, prompt=consent (a refresh token is always returned, also on a reconnect)
// policy.ts
export function writeTarget(entry: CalendarEntry | undefined, accounts: GoogleAccount[]): { ok: true } | { ok: false; reason: 'not-named' | 'disabled' | 'read-only-calendar' | 'read-only-account' | 'not-google' }   // AC-5.3 says which
export function googleToolsAllowed(ctx: { companyAgent: boolean; subagent: boolean; contact: boolean; channel: ThreadChannel | undefined; unattended: boolean }): boolean   // AC-5.9: desktop, attended, owner's own agent only
export function canAddAccount(accounts: GoogleAccount[], address: string, enabledCalendars: number, picks: number): 'ok' | 'duplicate' | 'ceiling'   // AC-2.3, 050's 50 ceiling
// status.ts
export function nextAccountStatus(prev: CalendarStatus, outcome: { ok: true } | { ok: false; reason: 'invalid_grant' | 'network' | 'forbidden' | 'error' }): CalendarStatus   // AC-3.2, AC-3.4
export function shouldNotifyReconnect(noticed: ReadonlySet<string>, account: string): boolean   // once per account until reconnect or removal
// event.ts
export function idempotencyKey(i: { callId: string; calendar: string; title: string; start: string }): string   // AC-5.6: a stable id valid for Google (5-1024 chars of base32hex); a retry hits 409 and returns the existing event
export function fromGoogleEvent(raw: GoogleEventRaw, label: string, zone: string): RawEvent | null             // 050's RawEvent: cancelled -> null; private/confidential -> private: true; all-day as dates
export function toGoogleBody(input: EventInput): GoogleEventBody       // no attendees field exists (Q7)
export const EventInputSchema, EventPatchSchema                        // strict Zod (AC-5.5): title, start, end (after start, real dates), location?, calendar, scope 'occurrence' | 'series' for update/delete
// card.ts
export function cardOfCreate(input: EventInput, label: string, zone: string): CalendarCardView
export function cardOfUpdate(before: ModelEvent, patch: EventPatch, label: string, zone: string): CalendarCardView   // each changed field old -> new; recurring: scope line (AC-5.4)
export function cardOfDelete(before: ModelEvent, label: string, scope: 'occurrence' | 'series'): CalendarCardView
// wizard.ts
export const GOOGLE_GUIDE: { intro: MessageKey; simplerWay: MessageKey; steps: { title: MessageKey; do: MessageKey; next: MessageKey }[] }   // keys only; AC-1.1 to 1.3, 1.8
export function isClientId(text: string): boolean                      // ends in .apps.googleusercontent.com, no spaces (AC-1.4)
```
### 3.3 Coordinator ports
```ts
export interface GoogleAuthPort {                                      // coordinator/calendar/google/auth.ts, over OAuthHostPort (051) and the guarded fetch
  connect(i: { access: GoogleAccess; loginHint?: string }, signal: AbortSignal): Promise<{ ok: true; address: string; refreshToken: string } | { ok: false; error: ConnectError }>
  accessToken(account: GoogleAccount): Promise<{ ok: true; token: string } | { ok: false; reason: 'invalid_grant' | 'network' | 'error' }>   // refresh coalesced per account (AC-3.5)
  revoke(account: GoogleAccount): Promise<'revoked' | 'local-only'>    // POST https://oauth2.googleapis.com/revoke, best effort (AC-3.1)
}
export interface GoogleCalendarApi {                                   // coordinator/calendar/google/api.ts; https only, through the guarded fetch
  listCalendars(token: string): Promise<GoogleCalendarChoice[]>        // calendarList.list
  listEvents(token: string, calendarId: string, range: { from: Date; to: Date }): Promise<GoogleEventRaw[]>   // singleEvents=true, orderBy=startTime, paged, capped
  getEvent(token: string, calendarId: string, eventId: string): Promise<GoogleEventRaw>
  insertEvent(token: string, calendarId: string, body: GoogleEventBody & { id: string }): Promise<GoogleEventRaw>   // 409 on a repeated id -> get the existing one
  patchEvent(token: string, calendarId: string, eventId: string, body: Partial<GoogleEventBody>): Promise<GoogleEventRaw>
  deleteEvent(token: string, calendarId: string, eventId: string): Promise<void>
}
```
### 3.4 Tools (`coordinator/tools/calendar-write.ts`): all `publish`, `standalone`, `previewRequired`; `auditAction` `calendar.create | calendar.update | calendar.delete` with `{ calendarId, eventId?, outcome }` only
```ts
// calendar_create_event  { calendar: string; title: string; start: string; end: string; allDay?: boolean; location?: string }
// calendar_update_event  { calendar: string; eventId: string; title?; start?; end?; location?; scope?: 'occurrence' | 'series' }   // default 'occurrence'
// calendar_delete_event  { calendar: string; eventId: string; scope?: 'occurrence' | 'series' }
// validate: Zod, then writeTarget(); for update and delete getEvent() so the card shows the event "as it is now" (a failed read is an error, no card). Strict objects: no attendees, reminders, conference data or attachments (Q7).
// run: revalidate with fresh settings and a fresh token, call the port, return id and calendar label in English (toolText). A denial returns 004 BR-14's text.
```
Offered only when `googleToolsAllowed(...)` (AC-5.9). `ToolContext.calendarsWrite` is a narrowed port (create, update, delete, get, label lookup); the read tool's `ctx.calendars` is unchanged.
### 3.5 Dictionary keys (`src/shared/i18n/{es,en}/calendar-google.ts`)
`calendar.google.*`: the intro, the simpler-way line and button, one `title/do/next` triple per step, field labels and errors, `connect.readOnly` / `connect.readEdit` with a one-line explanation each, the plain-word text per `ConnectError`, `account.*` (row, refresh, disconnect, reconnect, reconnectEdit, offline-revoke note, needs-reconnect notice), `card.*`, and the English model-read `tool.calendar.*` (refusal per `writeTarget` reason, created / updated / deleted results). Plain language (BR-6); a banned-technical-word check like `tests/mcp-login-i18n.test.ts`.
### 3.6 The guide's steps (data; words fixed by T1)
Create a Google Cloud project; enable the Google Calendar API; set up the consent screen as «External» with the person's own address; publish the app to «In production» (Q20); create an OAuth client of type «Desktop app»; copy the client id and secret into Alma. Each step names Google's screen words in the guide's language and ends with the next action. Those words were not captured here: T1 is a manual task with web access and its result is written into the dictionary before T21.

## 4. Data and persistence
- `settings.calendars.google`: `{ clientId, clientSecret (sealed by `SettingsStore.save` like MCP `clientSecret`; masked in the public view), accounts: [{ id, address, access }] }`. Default `{ clientId: '', accounts: [] }`; older settings load the default.
- Tokens: credential store slot per account (051), JSON `{ refreshToken, accessToken, expiresAt }`; with no secure storage they stay in memory for the session and the person is told (AC-6.1). Disconnect deletes the slot and asks Google to revoke; the client id and secret stay.
- Calendar entries of a Google account live in 050's `settings.calendars.list` with `kind: 'google'`, `account`, `remoteId`; labels, colors and switches survive a reconnect because entries are keyed by `(account, remoteId)` (AC-3.3).
- Events are not stored (050 BR-15: in-memory cache, 5 min); a write drops that calendar's cache so the next list shows it (AC-5.2).
- Export includes accounts (address, access) and never tokens or the secret.

## 5. Dependency injection
`GoogleAuthPort` receives `OAuthHostPort` (051), a guarded `fetch`, a clock and `crypto` for PKCE and state; `GoogleCalendarApi` receives a `fetch` and a token supplier; `GoogleSource` receives both; the tools receive `ctx.calendarsWrite`. Tests fake all of it with `tests/support/google-fake.ts` (token, revoke, calendarList and events endpoints, with modes for `invalid_grant`, 5xx, 409, 403, `invalid_client`) and 051's test host.

## 6. Test strategy
Titles start with the AC id and `(053)`. Files: `tests/calendar-google-rules.test.ts` (shared pure), `-auth`, `-api`, `-source`, `-tools`, `-security`, `-i18n`.
| AC | Test | Adversarial cases |
|---|---|---|
| AC-1.1 to 1.3, 1.8 | `-i18n` → keys of every step in es and en, no command line, no technical word, the simpler-way line comes first; [manual] the words against Google's screens (T1) | |
| AC-1.4 | `-rules` `isClientId`; `-auth` → the pair is sealed, the secret never returns to the window | empty, spaces, a pasted JSON file |
| AC-1.5 | `-auth` → the guide is skipped with a saved client; replacing keeps the old secret until the new pair is saved | |
| AC-1.6 | `-auth` → `invalid_client` shows the plain error and stores nothing | |
| AC-2.1, 2.4 | `-auth`, `-rules` → scopes per access, primary pre-selected, only the ticked ones enabled, address shown | no Gmail scope, no full `calendar` scope |
| AC-2.2 | `-auth` → denied, closed, 5-minute timeout, port busy: nothing saved, previous account unchanged | |
| AC-2.3 | `-rules` → duplicate account, the 50-enabled ceiling counts both kinds | |
| AC-2.5 | `-security` → the view has no token or secret (planted sentinel) | |
| AC-2.6, 2.7 | `-auth` → refresh keeps choices; «Reconnect with editing» is a click-started sign-in with the write scope, abandoned leaves it read-only | |
| AC-3.1 | `-auth` → disconnect deletes locally, revoke best effort, offline still deletes and says so, client kept | |
| AC-3.2 to 3.4 | `-rules` `nextAccountStatus`, `shouldNotifyReconnect`; `-source` → `invalid_grant` is `needs-reconnect` once, others keep working, reconnect restores labels; 5xx or offline is `offline` with tokens kept | |
| AC-3.5 | `-auth` → ten concurrent calls with an expired token send one refresh | |
| AC-4.1 to 4.3 | `-source` → merge with `ical`, recurring expanded by `singleEvents`, cancelled left out, all-day as dates, private as "Private event", partial failure by label | confidential visibility, an event with no title |
| AC-4.4, 6.2 | `-security` → sentinel tokens and secret appear in no result, error, log, audit, thread, prompt or window payload | |
| AC-5.1, 5.4 | `-tools` → the card before anything is created; update shows old to new; recurring says occurrence or series, default occurrence | |
| AC-5.2, 5.6 | `-tools` → allow creates, denial creates nothing; a retry after a lost reply returns the same event (409 path) | |
| AC-5.3 | `-rules` `writeTarget` one case per reason; the tool refuses before any card | |
| AC-5.5 | `-tools` → no title, end before start, `2026-02-30`, any `attendees` key, unknown id: error, no card | |
| AC-5.7, 5.9 | `-tools` → read-only mode denies without asking; not offered to Telegram, phone, voice, company agents, subagents | |
| AC-5.8 | `-tools` → audit lines `calendar.*` with ids and outcome, never title or location | |
| AC-6.1 | `-auth` → sealed; no plain copy on disk; no secure storage = session only | |
| AC-6.3 | `-rules` → a table per policy function | |
| AC-1.7, 6.4, 7.1, 8.1 | [manual] the non-technical walk, a real-account walk in both languages, the diff against §7 | |

## 7. Security and privacy impact
- Three `publish` tools: always ask, no "Always allow", denied in read-only mode, desktop only, never to company agents, subagents or unattended runs. Event text is untrusted data in every model call (BR-3); an invitation whose title is an instruction cannot trigger a write because every write asks.
- Secrets: refresh and access tokens (credential store), client secret (sealed settings slot). Never in a tool result, window payload, log, audit, thread, error or prompt; `redactSecrets` (051) wraps every Google error text, and token-endpoint errors are mapped to codes, never passed through.
- Network: only `accounts.google.com`, `oauth2.googleapis.com` and `www.googleapis.com` over https through the guarded fetch; the sign-in opens only on the person's click (BR-5); the loopback is 051's (`127.0.0.1`, `state` checked, 5 minutes).
- New third party: Google (sign-in, Calendar API) with the person's own account and client; event titles, times and locations reach the model provider of whichever agent read them (as in 050).
- Changing the Google client in settings gives no power by itself (the sign-in is still a click), so no native dialog is added; if the T22 review disagrees, `confirmationsOwed` gets a case.
- Docs in the same PR (T22): `PRIVACY.md` (Google as processor), `RISKS.md` (tokens at rest, writes steered by hostile invitation text, the 7-day expiry), `CONTROLS.md`.

## 8. Rollout
Nothing changes until the person opens the calendars section and chooses «Connect a Google account». Read only is the default; the write tools do anything only for accounts connected «Read and edit». Turning off: disconnect the account (tokens deleted, access revoked best effort). Slices, each shippable: **S1** shared rules (T1-T8); **S2** client storage and sign-in (T9-T13); **S3** reading and expiry (T14-T17); **S4** writing (T18-T20); **S5** window and docs (T21-T24). The rollout notes keep the report of the non-technical walk (AC-1.7).

## 9. Facts checked, gaps and blockers
Read on 2026-12-14 (links): Google's native-app OAuth page `https://developers.google.com/identity/protocols/oauth2/native-app`: the loopback redirect `http://127.0.0.1:<port>` on a random port is the supported form; PKCE always; refresh tokens are always returned for installed apps and `prompt=consent` forces a new one; the client secret is documented as optional and desktop apps are public clients; revoke is `https://oauth2.googleapis.com/revoke` with an access or refresh token. OAuth overview `https://developers.google.com/identity/protocols/oauth2`: an app whose publishing status is «Testing» gets refresh tokens that expire in 7 days unless only name, email and profile scopes are requested (this confirms the premise of Q20). Calendar scopes `https://developers.google.com/workspace/calendar/api/auth`: `calendar.readonly`, `calendar.events`, `calendar.calendarlist.readonly`, `calendar`.
- **Not confirmed in a page:** that moving to «In production» removes the 7-day expiry and shows the one-time unverified-app screen (the pages read do not say it), and the sensitivity category of the Calendar scopes. T1 verifies both from Google's consent-screen help; if the expiry rule does not lift, the guide's publish step and AC-1.8 are dropped, as Q20 says.
- **The client secret:** Google documents it as optional for desktop clients, but the console issues one; the plan keeps the field required (AC-1.4) and sends the secret when present. T1 checks whether a call without it works; if so the field becomes optional (an amendment to AC-1.4 for the human).
- **050 is not built.** No `src/shared/calendar`, no `CalendarService`, no `calendar_list_events` exist today, and 050's T12 waits for ADR 0025 (the iCal parser library) to be accepted. 053's S1 (pure rules) and S2 can start earlier, but they need 050 T1's types; S3 onward needs 050's registry and service (T14-T17), its read tool and audience gate (T19, T20) and its settings section (T21-T23, T29).
- **051 is built** (T1-T40; the credential store, loopback, URL guard, classifier, `OAuthHostPort`). Two limits found in code: the refresh coalescing and `guardedFetch` of 051 live inside the MCP OAuth path (`coordinator/mcp-oauth.ts`), so T11 writes a small per-account coalescer and reuses the guard's checks (extracting them only if that is tiny); and `oauth.authorize` takes a `serverUrl` for `isAllowedOAuthUrl`, which for Google is `https://accounts.google.com`.
- **For the human at review:** whether `calendar.calendarlist.readonly` should be named explicitly (the plan relies on `calendar.readonly` covering the calendar list; T11 checks it against the fixture and the manual walk checks it against a real account).
