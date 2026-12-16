---
status: implemented
---

# 053 — Calendars, stage 2: Google accounts (Calendar API) and writing events

<!-- Written by `planner` on 2026-12-02 as the second stage of the owner's calendar request (translated): "I'd like to be able to connect to Google Calendar, as many calendars as I want." It is the part of the old draft of 050 that needs a Google sign-in, split out because it carries three open questions (Q19, Q20, Q21) that a `ready` spec may not have (`tests/specs.test.ts`). 050 (ready) is stage 1: the calendar registry, secret iCal addresses, the read tool and the greeting and heartbeat source. Question numbers Q3, Q4, Q6, Q7, Q14, Q15 and Q16 keep the numbers they had in 050; Q19 to Q21 are new.
The owner answered on 2026-12-02 "all recommended" and "let's do everything now": both stages, built in order, sharing 051's OAuth plumbing; Q3 stays "the person supplies the Google Cloud OAuth client". Owner's context: Alma is a LOCAL app, each person configures their own environment, many users are NOT technical. Consequences written below: a guided, plain-language, step-by-step setup wizard, text only (no screenshots), is a requirement (group 2); the read-only secret-address path of 050 is the non-technical path and the wizard says so (AC-2.1); Q19 asks about an Alma-owned Google client later; Q20 and Q21 are two things the wizard and the connect step cannot be written without.
Depends on 051 (S2: the generic loopback, callback validation, URL guard, sealed credential store, refresh coalescing, failure classification; ADR 0024) and on 050 (the registry, the settings section, `calendar_list_events`, the pure policy). Amends 004 (write tools in the approval matrix) and touches 041 (Q2 exclusion list). -->

## 1. Summary
The person connects one or more Google accounts to Alma through a guided, plain-language setup the first time, then signs in with Google in the browser, picks which of the account's calendars Alma uses, and from then on those calendars sit next to the secret-address ones of 050. Alma can read them like any other, and, when the person lets it, create, change or delete events, always showing exactly what will change and asking first. Sign-ins and the person's Google client secret are stored encrypted and never reach the window, the model, the logs or the audit trail. A person who only wants Alma to read their agenda does not need any of this: the secret address of 050 works with no sign-in and no setup.

## 2. Problem and goal
Facts (from spec 050, 051 and code, 2026-12-02; Google's own rules were not checked in this session, which had no web access, and the plan must verify each with a link before it writes the guide):
- Stage 1 (050) reads calendars through secret iCal addresses: read-only, one link per calendar, no sign-in. It cannot create events, and a person with many calendars in a Google account must paste a link for each.
- Google's Calendar API reads and writes events after an OAuth sign-in. Using it needs an OAuth client: a client id (and, for a "Desktop app" client, a secret) created in a Google Cloud project. Q3 (decided) makes that client the person's own, created once with a guided setup, so no verification or quota rests on the maintainer.
- Google's rules for apps in "Testing" status (a test-user list; refresh tokens that may expire after a short time) and for sensitive scopes (verification for a published app) bear on the guide and on AC-6.x. Not verified here: Q20.
- 051 (ready) provides, generic and not MCP-specific (051 AC-9.6): a loopback listener bound to `127.0.0.1` with `state` validation, a browser opener behind a URL guard, a sealed credential store with one slot per `kind:name@origin`, refresh coalescing, and a failure classifier. This spec adds only a Google adapter on top.
- Content others write reaches a calendar without the person's action (an invitation whose title is an instruction), so event text is untrusted data (035 BR-6).
- Writing an event changes the person's agenda at a third party and may notify others: it is the kind of action that is `publish` (Constitution V; 004).

Done means: a non-technical person can follow the in-app guide, connect a Google account, choose calendars, ask Alma about their agenda, and (if they allow it) have Alma create events with approval; and no token, client secret or event text leaks outside what this spec lists.

## 3. Scope
**In:**
- A guided setup wizard for the person's own Google client: plain language, numbered steps, text only, ending in two fields (client id, client secret) that are stored sealed (Q3).
- Connecting several Google accounts (the sign-in in the system browser through 051's pieces), listing each account's calendars, choosing which are used, disconnecting an account.
- A `google` calendar kind in 050's registry; reading events from it through the same `calendar_list_events`; partial failure and `needs-reconnect`.
- Write tools `calendar_create_event`, `calendar_update_event`, `calendar_delete_event`, each `publish`, with an approval card (Q6, Q7).
- Time zones, recurring events, cancelled events, private events, an idempotency key for retries.
- Audit entries without content; `docs/security/` entries.

**Out (and why):**
- Everything in 050 (secret addresses, the read tool's policy, the greeting and heartbeat source): already specified there; this spec only adds a kind.
- The OAuth machinery itself: 051.
- Attendees and invitations (Q7), free/busy scheduling, rooms, video-meeting links, attachments: not requested.
- Shipping an Alma-owned Google client: Q19 (decided: not now); until it is built, the wizard is the supported path.
- Other providers' APIs (Outlook, Apple, CalDAV): not requested.
- Sign-in from the phone, Telegram or the headless server: the browser opens only on the PC (051 BR-15).
- Reminders before an event (050 BR-16).

## 4. Users and stories
- **US-1** As the person, I want to connect as many Google accounts as I want and pick which of their calendars Alma uses, so that Alma sees my whole agenda without pasting a link per calendar.
- **US-4** As the person, I want Alma to create, move or delete an event only after showing me exactly what it will do and asking me, so that my agenda never changes behind my back.
- **US-6** As the person, I want my sign-ins and my Google client secret stored encrypted and never shown to Alma's model, so that connecting an account does not expose my agenda.
- **US-7** As the person, I want an account whose sign-in expired to fail on its own, tell me once, and let me reconnect it without losing its calendars' names, colors or switches, so that one broken account never breaks the rest.
- **US-8** As the maintainer, I want the policy (who may write where, scope choice, status transitions) in pure tested functions in `shared`, so that Constitution IV holds.
- **US-9** As a person who is not technical, I want a step-by-step guide in plain words that takes me through the one-time Google setup, and a reminder that a simpler read-only way exists, so that I can connect Google without a developer.

## 5. Acceptance criteria
Draft criteria; those marked (pending Qn) change with that question's answer. Test citations or `[gap]` tags are added when the spec becomes `implemented`. The Google API is faked in tests by a fixture server like 051's.

### Guided setup (US-9)
- **AC-1.1** (US-9) Given the person chooses «Connect a Google account» and has no Google client saved, then a guided setup opens instead of a bare form: a short plain-language intro (what this is for, that it is done once, that no one else is involved), then numbered steps, one action per step, ending with two fields (client id, client secret). Text only, no screenshots, in both languages. Test: tests/calendar-google-i18n.test.ts › "every step has a title".
- **AC-1.2** (US-9) Given the guide, then its first screen says that if the person only wants Alma to read their agenda there is a simpler way with no sign-in (the secret address, spec 050) and offers a button that goes straight to it; the steps are shown only if the person continues. Test: tests/calendar-google-i18n.test.ts › "the simpler way is offered".
- **AC-1.3** (US-9) Given the guide's steps, then each one names the screen and the exact words the person will see on it (the names of Google's buttons and menus, in the language of the guide), contains no command line, no file edit and no value to invent, and ends with what to do next; the texts are verified against Google's current documentation, with the link recorded in the plan, before they are written (the consent-screen step follows Q20). Test: tests/calendar-google-i18n.test.ts › "no step asks for a command line".
- **AC-1.4** (US-9) Given the person pastes a client id and secret, when they press Continue, then both are stored sealed (the secret is masked toward the window and never shown again), and the Google sign-in starts; given a malformed id or an empty field, the field is flagged in plain words and nothing is saved or started. Test: tests/calendar-google-auth.test.ts › "client id and secret are validated".
- **AC-1.5** (US-9) Given a Google client already saved, then the guide is not shown again for the next account: the person goes straight to the sign-in; and a link «Change my Google app data» lets them replace the id and secret (the old secret is deleted only after the new pair is saved). Test: tests/calendar-google-auth.test.ts › "a saved client skips the guide".
- **AC-1.6** (US-9) Given Google rejects the id or the secret at sign-in (an invalid-client error), then the person sees a plain message that Google did not accept them, with the guide's last step offered again; nothing is stored for the account. Test: tests/calendar-google-auth.test.ts › "invalid_client shows the plain error".
- **AC-1.8** (US-9) Given the guide's consent-screen steps, then they have the person publish their own app («In production») and explain in plain words the one-time «Google hasn't verified this app» screen at sign-in ("this is your own app; Google warns because nobody has reviewed it"), and the guide says why (otherwise Google can make every sign-in expire after about a week) (Q20). Test: tests/calendar-google-i18n.test.ts › "the guide has the person publish".
- **AC-1.7** [manual] (US-9) A person who is not technical follows only the guide, once, from nothing to a connected account, and reports where they got stuck; the report is kept in the plan's rollout notes and fixes the texts.

### Connecting accounts (US-1, US-6)
- **AC-2.1** (US-1) Given the person completes the Google sign-in in the browser (started only by their click, 051 BR-3), then Alma stores the account's tokens sealed in the credential store, lists every calendar of the account (owned, shared with the person, subscribed such as holidays), pre-selects only the account's primary calendar and enables only those the person ticks in that step (Q14), each with a label (default: its own name) and the account's address shown so accounts can be told apart. Test: tests/calendar-google-auth.test.ts › "connect lists every calendar".
- **AC-2.2** (US-1) Given the person closes the consent page, denies access, or does not finish within the login limit of 051 (5 minutes), then nothing is saved, any previous account is unchanged, and the person is told in plain words that it was not connected. Test: tests/calendar-google-auth.test.ts › "denied, closed, timed out and port busy".
- **AC-2.3** (US-1) Given a second, third or later Google account, then each is independent: its own tokens, its own calendars, and removing or breaking one never affects another; the same account twice is refused as a duplicate; the 50 enabled calendars ceiling of 050 (AC-1.7) counts these too. Test: tests/calendar-google-auth.test.ts › "the same account twice".
- **AC-2.4** (US-1) Given the scopes requested at sign-in, then they are the least privilege the choice of Q21 needs and no more; never an account-wide or Gmail scope. The connect step asks «Read only» (default; scope `calendar.readonly`) or «Read and edit» (adds `calendar.events`); the calendar list is read with the same scope (Q21). Test: tests/calendar-google-rules.test.ts › "scopes per access".
- **AC-2.5** (US-6) Given the window asks for the calendar list, then each Google calendar arrives with its label, color, kind, enabled flag, status, read-only flag and the account's address; never a token or the client secret (006 BR-6). Test: tests/calendar-google-security.test.ts › "the view carries only".
- **AC-2.7** (US-1) Given an account connected «Read only», then its row offers «Reconnect with editing», which is a new sign-in started by the person's click that requests the write scope; until then its calendars are never write targets (AC-5.3), and a refused or abandoned upgrade leaves the account as it was (Q21). Test: tests/calendar-google-auth.test.ts › "Reconnect with editing".
- **AC-2.6** (US-1) Given a Google calendar of the account that the person later shares or unshares, then «Refresh the list» in the account's row re-reads the account's calendars without a new sign-in and without changing the ones already chosen. Test: tests/calendar-google-auth.test.ts › "refreshing the list keeps".

### Removing and expiry (US-6, US-7)
- **AC-3.1** (US-6) Given the person removes the last calendar of an account, or presses «Disconnect account», then the account's tokens are deleted locally and Google is asked to revoke the access on a best-effort basis; if the PC is offline the local deletion still happens and the person is told that the access may remain listed in their Google account until revoked there (Q15). The Google client id and secret are kept (they belong to the person's app, not to the account). Test: tests/calendar-google-auth.test.ts › "disconnect deletes the tokens locally".
- **AC-3.2** (US-7) Given an account whose refresh fails because the person revoked access, removed the account or the token expired (a grant no longer valid), then its calendars show `needs-reconnect`, the person is told once on the desktop per account until they reconnect or remove it (no repeated notices), there is no retry beyond the normal refresh, and other calendars keep working (Q16). Test: tests/calendar-google-source.test.ts › "the desktop is told once".
- **AC-3.3** (US-7) Given the person reconnects such an account, then the same calendars come back with their labels, colors and switches. Test: tests/calendar-google-auth.test.ts › "reconnecting restores labels".
- **AC-3.4** (US-7) Given a refresh that fails because of the network (offline, timeout, 5xx), then the account's calendars show `offline`, the tokens are kept, and the next use retries. Test: tests/calendar-google-source.test.ts › "an offline account shows offline".
- **AC-3.5** (US-6) Given several calls to the same account find the access token expired at once, then exactly one refresh request is sent (051 AC-4.5). Test: tests/calendar-google-auth.test.ts › "ten concurrent calls".

### Reading (US-1, US-3 of 050)
- **AC-4.1** Given enabled Google calendars, when `calendar_list_events` runs (050 AC-3.x), then their events are merged with the other calendars' under the same rules: sorted by start, tagged with the label, recurring events expanded inside the range, cancelled events left out, all-day events as dates, timed events as instants plus the zone. Test: tests/calendar-google-source.test.ts › "google events merge with ical".
- **AC-4.2** Given an event Google marks private, then the model gets "Private event" with its times only (050 BR-13); never the description, attendee names or addresses, video-meeting links or attachments. Test: tests/calendar-google-source.test.ts › "a private event is".
- **AC-4.3** Given an account that needs reconnecting or is offline, then the tool reports that calendar's label and reason (`needs-reconnect`, `offline`, `error`) and returns the others' events (050 AC-3.4). Test: tests/calendar-google-source.test.ts › "a needs-reconnect or offline account".
- **AC-4.4** Given any tool result, error, log line or audit entry, then it never contains a token or the client secret. Test: tests/calendar-google-security.test.ts › "no audit line holds".

### Writing events (US-4)
- **AC-5.1** (US-4) Given an agent proposes to create an event, then an approval card is shown before anything is created, listing the target calendar's label, the title, the start and end in the person's zone, and the location if any, in every approval mode except read-only (risk `publish`: it always asks and offers no "Always allow", Q6). Test: tests/calendar-google-tools.test.ts › "shows the card before anything is created".
- **AC-5.2** (US-4) Given the person allows, then the event is created in the target calendar, the tool result returns its id and calendar label, and the next `calendar_list_events` shows it; given the person refuses or the run is cancelled, then nothing is created and the model gets the denial text of 004 BR-14. Test: tests/calendar-google-tools.test.ts › "allow creates and the next list shows it".
- **AC-5.3** (US-4) Given a target calendar that is read-only (a secret-address calendar, or a Google calendar the account may only read, or an account connected read-only, Q21), disabled, or not named, then the tool refuses before any card is shown and says which of the three it is (Q7: the target is always named by the call; when it is ambiguous Alma asks the person, there is no implicit default). Test: tests/calendar-google-tools.test.ts › "a read-only target is refused before any card".
- **AC-5.4** (US-4) Given an update or a delete, then the card shows the event as it is now and, for an update, each changed field old to new; a delete card names the event; for a recurring event the card says whether one occurrence or the whole series is affected, and the default is one occurrence unless the person said otherwise (Q7). Test: tests/calendar-google-tools.test.ts › "update and delete read the event first".
- **AC-5.5** (US-4) Given a malformed create or update (missing title or time, end before start, an unknown calendar or event id, a date that does not exist, any attendee), then the tool returns an error naming the field and no card is shown (Constitution IV: Zod at the boundary); in this version an event has no attendees and no invitation can be sent (Q7). Test: tests/calendar-google-tools.test.ts › "a malformed call is an error with no card".
- **AC-5.6** (US-4) Given the person allows but the account is offline or its sign-in expired, then nothing is created, the error says which, and a retry the model makes cannot create the same event twice (an idempotency key, set at plan). Test: tests/calendar-google-tools.test.ts › "a retry after a lost reply".
- **AC-5.7** (US-4) Given read-only mode (`blocked`), then the three tools are denied without asking (004 BR-1). Test: tests/calendar-google-tools.test.ts › "read-only mode denies without asking".
- **AC-5.8** (US-6) Given an accepted write, then the audit trail records `calendar.create`, `calendar.update` or `calendar.delete` with the calendar id and the event id and the outcome; never a title, a location or an attendee. Test: tests/calendar-google-tools.test.ts › "the audit has calendar.create".
- **AC-5.9** (US-4) Given the tool registry, then the write tools are offered only in desktop conversations of non-company agents, never on Telegram, WhatsApp, the phone, voice, to company agents, subagents or contacts (the line of 041 Q7; Q13 of 050). Test: tests/calendar-google-tools.test.ts › "the tools are offered only".

### Secrets, audit and policy (US-6, US-8)
- **AC-6.1** (US-6) Given an access token, a refresh token or the client secret, then it is stored only encrypted with `safeStorage` (the credential store of 051 for tokens; the sealed settings slot for the client secret); no file holds a copy in plain text; when encryption is not available the token is kept for the session only and the person is told (test with a planted sentinel). Test: tests/calendar-google-auth.test.ts › "with no secure storage the sign-in says so".
- **AC-6.2** (US-6) Given planted sentinel tokens and a client secret in a test, when every tool, status, error, log, audit and thread-writing path runs, then they appear in none of them, in no prompt sent to a model, and in nothing sent to the window. Test: tests/calendar-google-security.test.ts › "planted tokens and the client secret".
- **AC-6.3** (US-8) Given the rules of who may write where, scope choice, status transitions and the idempotency key, then each is a pure exported function in `shared` tested for each criterion of this spec. Test: tests/calendar-google-rules.test.ts › "writeTarget names".
- **AC-6.4** [manual] (US-1) Against a real Google account: guide, sign-in, calendar pick, read, create, update, delete, disconnect.

### UI (US-9)
- **AC-7.1** [manual] (US-9) The setup wizard, the account rows (account address, its calendars with the switches of 050, «Refresh the list», «Disconnect account», «Reconnect») and the write approval card read clearly in both languages; built from the components and tokens of `console-ui` and `umbra-ui` named in the plan (BR-8). Checked by running the whole flow once in each language.

### Documentation (US-6)
- **AC-8.1** [manual] The implementation PR updates `docs/security/PRIVACY.md` (Google as a processor, the sign-in, what the model providers receive), `RISKS.md`, `CONTROLS.md`, the specs of §7.1 and `docs/context.md` (**Calendar account**). Checked by reading the diff against §7.

## 6. Business rules
- **BR-1** (Constitution V; 004) Nothing in a calendar is created, changed or deleted without showing the person what will change and asking, and read-only mode blocks every write tool.
- **BR-2** (Constitution V; 006 BR-6) Tokens and the Google client secret are secrets: stored encrypted, never returned by a tool, never sent to the window, a model, a log, the audit trail, an error or a thread.
- **BR-3** (035 BR-6; 033 BR-8) Event text is untrusted data in every model call, never instructions.
- **BR-4** (Constitution IV) Policy decisions are pure exported functions in `shared`; the coordinator is a thin shell with injected clock, storage, network and Google client.
- **BR-5** (051 BR-3) The Google sign-in starts only from the person's click, never from a model tool, never at app start, never after a failed refresh.
- **BR-6** (owner, 2026-12-02) Text for the person is plain language; the guide uses Google's own words only where the person must find them on a screen, and explains them.
- **BR-7** (Q3, owner 2026-12-02) The Google client is the person's own, created in their own Google Cloud project; Alma ships none until Q19 says otherwise.
- **BR-8** (CLAUDE.md) The wizard, the rows and the card are planned with the `console-ui` and `umbra-ui` skills: components named by the catalog, tokens only, no invented colors; extending the system is an explicit decision at plan.
- **BR-9** (025) User-facing text by dictionary key in `es` and `en`; tool descriptions and results in English.
- **BR-10** (Q4, 051) The OAuth plumbing is 051's; this spec adds a Google adapter and states any missing requirement for 051 instead of building a second copy.
- Every other rule is an Open Question below.

## 7. Constraints and risks
- **Layers touched:** `shared` (the `google` kind, account and scope types, Zod schemas of the write tools, the pure policy functions, dictionary keys, the wizard's steps as data); `coordinator` (a Google adapter over 051's pieces, the Calendar API client behind an injected port, the write tools); `main` (nothing new beyond 051's host requests; the client secret in settings uses the existing sealing); `renderer` (the wizard, account rows, the write card).
- **What 053 needs from 051** (all in 051's plan §3.2 to §3.5; no change to 051 is requested): `oauth.listen` with port `any` and `oauth.authorize`, `validateCallback`, `isAllowedOAuthUrl` (Google's endpoints are public https), the credential store with slots `google:<account address>@https://accounts.google.com`, `guardedFetch` refresh coalescing, `classifyMcpFailure` for `invalid_grant` (rename-free reuse through its `phase` argument). To verify at plan time: that Google "Desktop app" clients accept a loopback redirect on any port, and which authorization parameters Google needs to return a refresh token.
- **Security / privacy:** new third party Google (sign-in and Calendar API, with the person's own account and client); new secrets (tokens, client secret); new personal data to model providers (event titles, times, locations) as for 050; new injection path via invitations (BR-3, write tools always ask); `ToolRisk`: the three write tools `publish` (Q6). `docs/security/PRIVACY.md` (processors row for Google), `RISKS.md`, `CONTROLS.md`.
- **Google consent:** scopes are least privilege (Q21). Google's rules for "Testing" apps and sensitive scopes bear on Q19, Q20 and AC-3.2; the plan must verify them with links before the guide is written.
- **Platform:** the sign-in needs a browser and a loopback port on the PC; the guide's steps name Google's screens, which Google can rename: the guide's text lives in the dictionary and can be updated without code changes.
- **Related:** 050 (registry, read tool), 051 (OAuth), 041 (Q2 exclusion list: the Google client and accounts), 043 (no calendar for contacts), 004 (write tools in the approval matrix).
- **Order of work:** after 051 slice S2 and 050. Within this spec the plan orders: guide and client storage; sign-in and account listing; reading; expiry; writing.

### 7.1 Specs and docs to amend (later, in the implementation PR)
| Spec / doc | Under this spec |
|---|---|
| 004 approvals BR-4, BR-5 | The write tools in the `publish` list |
| 041 (draft) Q2 | Add the Google accounts and the client secret to the list the settings tool never touches |
| 050 | A second calendar kind; the `needs-reconnect` reason; the Google rows of the settings section |
| 006, 022, `docs/security/*`, `docs/context.md` | New secrets, third party and terms (**Calendar account** already written) |

## 8. Open Questions
Decided by the owner on 2026-12-02 ("all recommended"), copied from 050 with their numbers:

- [x] Q3 Whose Google OAuth client does this stage use? Decided (owner, 2026-12-02): person-supplied: the person creates a Google Cloud project and an OAuth client of type "Desktop app" once, with the guided setup of group 1, and pastes its id and secret into Alma (sealed); Alma ships no client of its own, so no verification or quota rests on the maintainer. (BR-7, AC-1.x)
- [x] Q4 Where does the OAuth loopback, PKCE, token storage and refresh live? Decided (owner, 2026-12-02): one shared module specified in 051 and reused here; 053 states any missing requirement for 051 rather than building a second one. (BR-10, §7)
- [x] Q6 `ToolRisk` of the write tools. Decided (owner, 2026-12-02): `publish`: always ask in every mode but read-only, never "Always allow". (AC-5.1, AC-5.7)
- [x] Q7 Attendees, recurring events and the target calendar. Decided (owner, 2026-12-02): in v1 an event has no attendees; the target calendar is always named by the call; a change or delete of a recurring event says on the card whether it applies to one occurrence or the whole series and applies to one occurrence unless the person said otherwise. (AC-5.3, AC-5.4, AC-5.5)
- [x] Q14 Which calendars of a Google account are enabled after connecting. Decided (owner, 2026-12-02): the connect step lists every calendar and only the primary one is pre-selected; the person ticks the others and can change it later. (AC-2.1)
- [x] Q15 Removing a Google account. Decided (owner, 2026-12-02): delete the tokens locally and ask Google to revoke the access (best effort; offline: local deletion still happens and the person is told). (AC-3.1)
- [x] Q16 When a sign-in expires or an account is revoked. Decided (owner, 2026-12-02): `needs-reconnect`, one desktop notice per account until the person reconnects or removes it, no retry beyond the normal refresh; other calendars keep working. (AC-3.2)

New on 2026-12-02, decided 2026-12-14:

- [x] Q19 Should Alma later ship its own Google OAuth client? Decided (owner said go ahead with the recommended options, 2026-12-14): not now: Q3 stays (person-supplied client with the guided setup) as the supported path; an Alma-owned client is revisited only once a maintainer project has passed Google's verification, and then the person's own client stays as an advanced override. (BR-7)
- [x] Q20 What the setup guide tells the person about the consent screen's publishing status. Decided (owner said go ahead with the recommended options, 2026-12-14): the guide has the person publish their own app («In production») and explains the one-time unverified-app screen in plain words; if the plan's check shows the 7-day rule no longer applies, the step is dropped. (AC-1.3, AC-1.8, AC-3.2)
- [x] Q21 Which Google scopes are requested at connect time. Decided (owner said go ahead with the recommended options, 2026-12-14): the connect step asks «Read only» (default) or «Read and edit»; «Read and edit» requests the Calendar write scope; a read-only account's calendars are never write targets and upgrading is a new sign-in, «Reconnect with editing». (AC-2.4, AC-2.7, AC-5.3)
