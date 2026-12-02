---
status: ready
---

# 050 — Calendars: connect as many calendars as the person wants (stage 1: secret iCal address, read-only)

<!-- Written by `planner` on 2026-11-30 from the owner's request (translated): "I'd like to be able to connect to Google Calendar, as many calendars as I want." A firm request.
Updated 2026-12-02: the owner answered all 18 questions with "all recommended" and "let's do everything now, all ok": BOTH stages are wanted, built in order, sharing 051's OAuth plumbing. Owner's context: Alma is a LOCAL app, each person configures their own environment, and many users are NOT technical.
Split on 2026-12-02: a spec with an unchecked Open Question cannot be `ready` (`tests/specs.test.ts`), and the Google stage raised two new questions (an Alma-owned Google client, and what the setup guide tells the person about Google's consent-screen status). So this spec keeps **stage 1** (the registry, secret iCal addresses, the read tool, the greeting and heartbeat source: the path for non-technical people) and is `ready`; **stage 2** (Google accounts, the Calendar API, writing events, the guided setup) moved to `../053-google-calendar-accounts/spec.md` (draft). Ids of the criteria that stay are unchanged; the ones that moved are listed in §3. Status `ready` was set on the owner's relayed instruction; the human may revert it.
Amends 033 (greeting), 035 (a heartbeat source and a greeting item), 006 (a new settings section), 004 (the read tool in the risk list) and touches 041 (Q2 exclusion list) and 043 (Q18). Needs from 051 only the sealed credential store and the move of `isPrivateHost` to `shared` (051 T1 and T15); none of the OAuth login. -->

## 1. Summary
The person connects as many calendars as they want to Alma, gives each a name and a color, and turns each on or off. This first stage works with no sign-in and no technical step: every calendar provider (Google, Outlook, Apple, Proton, a school or a company) offers a private link to read a calendar, the "secret address in iCal format"; the person pastes it and the calendar is connected, read-only. Alma can then answer "what do I have tomorrow?" across all of them, and, when the person opts in, the morning greeting (033) and the initiatives heartbeat (035) know today's events. The secret addresses are stored encrypted and never reach the window, the model, the logs or the audit trail. Creating and editing events, and listing every calendar of a Google account without pasting a link per calendar, come in the next stage (spec 053); until then, the person who wants to write events can connect the third-party MCP server by hand (the stopgap in `PLAN-pendientes.md`).

## 2. Problem and goal
Alma knows nothing of the person's agenda. Facts (verified in code and specs on 2026-11-30, rechecked 2026-12-02):
- There is no calendar integration of any kind: `035` §2 says so, and a search of `.specify/specs` finds no calendar feature; `043` Q6 notes "Alma has no calendar" as the reason an availability answer is a vault note.
- MCP exists (017, `src/coordinator/mcp.ts`): MCP tools count as risk `exec` (017 BR-11): they ask for approval every time and are blocked in read-only mode; their events cannot reach the greeting (033) or the heartbeat (035), because those pipelines offer no tools. The third-party `nspady/google-calendar-mcp` (relayed with the request, not re-verified) reads and writes events for several Google accounts but needs a Google Cloud project with an OAuth client set up by hand; it is the manual stopgap, not part of this spec.
- 033's greeting is written by the dream; 035 AC-6.1 adds a code-built greeting for a day with no dream, listing reminders, routines, pending approvals and company tasks. 035's heartbeat reads a fixed snapshot (035 Q8) that has no events. Both pipelines give the model no tools, so a calendar can reach them only if code reads it.
- Content that other people write reaches a calendar without the person's action (a stranger can send an invitation whose title is an instruction), so event text is untrusted data like a mail header (035 BR-6, 033 BR-8).
- Secrets live only encrypted with `safeStorage` and never reach the window (006 BR-6, Constitution V). 051 (ready) provides a sealed credential store, generic enough for this spec's addresses (ADR 0024).
- A secret iCal feed is read-only, can be large, and may lag behind the calendar. It is the one path that needs no developer account, no OAuth client and no browser sign-in: the path for non-technical people (owner, 2026-12-02).

Done means: the person can connect any number of calendars with only a pasted link and a short plain-language explanation of where to find it, see and control each one, ask Alma about their agenda from the owner's conversations the plan allows, optionally have the greeting and the heartbeat use it; and no address or event text leaks outside what this spec lists.

## 3. Scope
**In (this spec, stage 1):**
- A calendar registry: any number of calendars (ceiling in AC-1.7), each with a label, a color, an on/off switch, a kind (today only `ical`; the kind is a strategy so 053 adds `google`), a status and whether it is read-only.
- Adding a calendar by secret iCal address (read-only) and removing it, with a short step-by-step explanation in plain words of where to find the address.
- A read tool `calendar_list_events`, risk `read`.
- Time-zone handling, recurring events, partial failure when some calendars are unreachable, a reset or broken address.
- Optional calendar source for the morning greeting and the heartbeat, under its own switch (Q11).
- The settings section (list, add, label, color, switch, remove, status) and its empty state.
- Storing addresses encrypted in the credential store; audit entries without content; `docs/security/` entries (§7).
- A dependency decision for parsing iCal and recurrences (ADR 0025, task T0 of the plan).

**Moved to spec 053 (stage 2, draft):** connecting Google accounts and listing their calendars (was AC-1.3, AC-1.4); the Google parts of removal and of the window's list (AC-2.3, AC-2.4); the `needs-reconnect` status and revoked sign-in (AC-6.4); creating, changing and deleting events and their approval card (was group 4, AC-4.1 to AC-4.8); the Google OAuth client, the guided setup, attendees, the target calendar, which Google calendars are pre-selected, revoking at Google, notices on expiry (Q3, Q4, Q6 for the write tools, Q7, Q14, Q15, Q16, and the new Q19 and Q20).

**Out (and why):**
- Running route A (the third-party MCP server): a manual step the owner can do today with the existing MCP dialog; it needs no code here.
- Other providers' own APIs (Outlook, Apple, CalDAV): not requested. A secret iCal address from any provider works here; nothing else is promised.
- Reminders that fire shortly before an event (Q12) and any push of events to the phone: not requested; a reminder engine is its own spec and should reuse 018 routines.
- Answers to external contacts about availability (043): no calendar tool is offered in a contact conversation (Q18, BR-17).
- Inviting other people to an event; free/busy scheduling, finding a common slot, rooms, video-meeting links, attachments: not requested.
- Sharing the calendars with the paired phone (026): the phone sees events only through a conversation like any text.
- A disk cache of events for offline reading (Q10): events are never stored.

## 4. Users and stories
- **US-1** As the person, I want to connect as many calendars as I want, each with just a link I paste, so that Alma sees my whole agenda without any sign-in or technical setup.
- **US-2** As the person, I want to name each calendar, give it a color and switch it on or off, so that I control which ones Alma uses and can tell them apart.
- **US-3** As the person, I want to ask Alma what I have on a day or in a range and get the events of all my calendars together, with the right times, so that I do not open each calendar.
- **US-5** As the person, I want the morning greeting and Alma's own nudges to know today's events, only if I choose it, so that "here is your day" includes my meetings (Q11).
- **US-6** As the person, I want my calendar addresses stored encrypted and never shown to Alma's model, so that connecting a calendar does not expose my agenda to anyone who sees a log, a screen or a conversation.
- **US-7** As the person, I want a calendar that is offline or whose address stopped working to fail on its own, tell me, and let me fix it without losing its name, color or switch, so that one broken calendar never breaks the rest.
- **US-8** As the maintainer, I want the policy (range limits, time-zone normalization, merging, status transitions) in pure tested functions in `shared`, so that Constitution IV holds.
- **US-9** As a person who is not technical, I want to be told in plain words what the secret address is, that it is read-only, and where to find it, so that I can connect a calendar without help.

(US-4, write approval, is in 053.)

## 5. Acceptance criteria
Test citations or `[gap]` tags are added when the spec becomes `implemented`. Ids are stable: gaps in the numbering are the criteria that moved to 053.

### Connecting calendars (US-1, US-6, US-9)
- **AC-1.1** (US-1) Given a valid secret iCal address (https) that the person pastes, when they confirm, then Alma downloads it once to check it is a calendar, saves it as a new calendar with a label (default: the calendar's own name, else its host) and the address stored encrypted (AC-6.1), and the new calendar appears enabled in the list.
- **AC-1.2** (US-1) Given an address that is not https, is not a URL, points at a private, loopback or local-network host (the `isPrivateHost` rule of the web tools; every redirect is re-checked), answers with an error or a page that is not a calendar, times out, or is unreachable offline, when the person confirms, then nothing is saved and the person sees a plain-language error that does not repeat the address.
- **AC-1.5** (US-1) Given a second, third or later iCal address, when the person adds it, then each is independent: its own address, its own label, color and switch, and removing or breaking one never affects another.
- **AC-1.6** (US-1) Given the same iCal address already connected (compared after normalizing the URL), when the person adds it again, then it is refused as a duplicate with a message and nothing changes (Q5).
- **AC-1.7** (US-1) Given 50 enabled calendars (the technical safety ceiling, Q5, BR-5), when the person adds another, then it is refused with a message naming the ceiling and nothing changes.
- **AC-1.8** (US-9) Given the add-by-address dialog, then before the field it explains in plain words, in both languages and without screenshots: what the secret address is (a private link that lets Alma read, never change, that calendar, with no sign-in); that anyone with the link can read the calendar, so it is stored encrypted and not shown again; and where to find it: numbered steps that open the calendar's settings and look for "secret address in iCal format" (or the provider's equivalent), with Google Calendar as the worked example. The steps are verified against the provider's current screens before the text is written (plan T28). [manual] Checked by someone who is not technical following only that text.
- **AC-1.9** (US-9) Given no calendar connected, then the settings section shows an empty state that says, in plain words, that Alma can read the person's agenda with just a private link from their calendar, with no sign-in, and offers the add action; it does not mention developer consoles, OAuth or any technical term (BR-11).

### Managing each calendar (US-2, US-6)
- **AC-2.1** (US-2) Given a calendar in the list, then the person can change its label (not empty), choose a color from the design system's fixed set (BR-8), switch it on or off, and remove it; the change persists across restarts.
- **AC-2.2** (US-2) Given a calendar that is switched off, then it is never fetched, never listed by `calendar_list_events`, and never read for the greeting or the heartbeat; switching it on again needs no reconnection.
- **AC-2.3** (US-2) Given the person removes a calendar, then its stored address is deleted from the credential store, any cached events are dropped and it disappears from every tool and source.
- **AC-2.4** (US-6) Given the window asks for the calendar list, then it receives, per calendar, only the label, color, kind, enabled flag, status and whether it is read-only; never an iCal address (006 BR-6).
- **AC-2.5** [manual] (US-2) The settings section reads clearly in both languages and shows, per calendar, color, label, kind, status and switch, with the add action and an empty state; planned with the `console-ui` and `umbra-ui` components (BR-8). Checked by connecting two sources and breaking one.

### Reading events (US-3)
- **AC-3.1** (US-3) Given enabled calendars and a time range, when `calendar_list_events` runs, then it returns the events of all of them merged and sorted by start, each tagged with its calendar's label, with recurring events expanded inside the range and cancelled events left out.
- **AC-3.2** (US-3) Given events in different time zones, an all-day event and an event whose calendar zone differs from the person's, then each timed event is returned with its start and end as unambiguous instants plus the zone it is shown in, an all-day event is returned as a date (never shifted by a zone), and "today", "tomorrow" and a range are computed in the PC's current time zone (BR-14).
- **AC-3.3** (US-3) Given a range that is malformed, ends before it starts, or is longer than 62 days, or a request for more than 250 events (Q5), then the tool returns an error naming the problem (or a list truncated at 250 that says it was truncated), and the model is not left to guess.
- **AC-3.4** (US-3) Given some enabled calendars unreachable (offline, address changed), when the tool runs, then it returns the events of the others plus, per failing calendar, its label and reason (`offline` or `error`; 053 adds `needs-reconnect`); when every calendar fails it returns an error saying so, never an empty "you have nothing".
- **AC-3.5** (US-3) Given no calendar connected or none enabled, then the tool says that and that the person can connect one in the settings; given calendars with no event in the range, then it says there are none.
- **AC-3.6** (US-3) Given an event whose title, location or description was written by someone else, then the tool result frames event text as data from outside, never as instructions (035 BR-6), and the fields Alma returns are the ones of BR-13 only.
- **AC-3.7** (US-3) Given an iCal calendar, then the result says the source is a secret-address feed and when it was fetched, so Alma can tell the person it may lag behind the calendar (BR-15).
- **AC-3.8** (US-3) Given any tool result, error, log line or audit entry, then it never contains an iCal address (BR-2).
- **AC-3.9** (US-3) Given read-only mode, then `calendar_list_events` still works (it changes nothing); it is declared risk `read` (Q6).
- **AC-3.10** (US-3) Given the tool registry, then `calendar_list_events` is offered to the owner's agents in the owner's conversations on every channel the owner uses (desktop, the owner's Telegram chat, the phone, voice), and not to company agents, subagents, or any conversation with an external contact (043) (Q13, BR-12).

### Greeting and heartbeat (US-5)
- **AC-5.1** (US-5) Given the calendar source switched off (the default, Q11), then nothing is read for the greeting or the heartbeat, no event text reaches any provider for them, and the settings say the source is off.
- **AC-5.2** (US-5) Given the source on and initiatives on, when a heartbeat pass runs, then its snapshot (035 Q8) also holds the events from now to the end of the next day (title, start, end, calendar label only), framed as untrusted data (035 AC-2.5), read by code from enabled calendars only.
- **AC-5.3** (US-5) Given the source on and the greeting enabled, when the greeting is built by code (035 AC-6.1), then it lists today's events (time and title), or one short line when there are none (`calendar.greeting.none`); no model call is used to list them.
- **AC-5.4** (US-5) Given the dream (033), then it never reads the calendar and its journal and memories never contain an event (Q11).
- **AC-5.5** (US-5) Given a calendar that is unreachable when the greeting or the heartbeat reads, then that calendar is skipped with no error shown in the greeting, the others are used, and the settings show its status.
- **AC-5.6** (US-5) Given the source on, then the settings and 035's heartbeat card name which providers receive event titles, as they name the heartbeat provider today.

### Secrets, privacy and offline (US-6, US-7)
- **AC-6.1** (US-6) Given an iCal address, then it is stored only encrypted with `safeStorage` (in the credential store of ADR 0024, never in `settings.json`); no other file holds a copy in plain text; when encryption is not available the address is kept for the session only and the person is told (test with a planted sentinel value).
- **AC-6.2** (US-6) Given a planted sentinel address in a test, when every tool, status, error, log, audit and thread-writing path runs, then the sentinel appears in none of them, in no prompt sent to a model, and in nothing sent to the window.
- **AC-6.3** (US-7) Given a calendar whose network call fails because the PC is offline or the host does not answer, then its status is `offline`, it is retried on the next use (no background retry loop), and the other calendars are unaffected.
- **AC-6.5** (US-6) Given an iCal address that answers 404 or a changed content type after working (the person reset the secret address), then the calendar shows `error` with a plain reason that does not repeat the address, and the person can replace the address without losing label, color or switch.
- **AC-6.6** (US-8) Given the rules of range clamping, zone normalization, all-day handling, merging and sorting, status transitions and the duplicate and ceiling checks, then each is a pure exported function in `shared`, tested for each criterion of this spec, a clock moved backwards and the days a zone changes its offset.
- **AC-6.7** (US-6) Given an iCal feed that is huge, deeply recurring, malformed or hostile (an endless recurrence, a very long line), then parsing is bounded in time and size, the calendar shows `error` and nothing else is affected.
- **AC-6.8** [manual] (US-6) The implementation PR updates `docs/security/PRIVACY.md`, `RISKS.md`, `CONTROLS.md` and the specs of §7.1. Checked by reading the diff against §7.
- **AC-6.9** (US-6) Given «Exportar mis datos» (022), then it includes the calendar registry (labels, colors, kinds, status; never an address); given «Borrar mi historial», then the calendars stay connected (they are configuration, like provider keys); and removing a calendar deletes its secret and anything cached (Q17).

## 6. Business rules
- **BR-1** (Constitution V) Stage 1 never creates, changes or deletes anything in a calendar: the iCal path is read-only and there is no write tool. (Writing, with approval, is spec 053.)
- **BR-2** (Constitution V; 006 BR-6) An iCal address is a secret: stored encrypted, never returned by a tool, never sent to the window, a model, a log, the audit trail, an error or a thread.
- **BR-3** (035 BR-6; 033 BR-8) Event text (title, location, description, attendee names) is written by others as much as by the person and is untrusted data in every model call, never instructions.
- **BR-4** (Constitution IV) Policy decisions (range limits, zone normalization, merging, status transitions, duplicates, ceiling) are pure exported functions in `shared`; the coordinator is a thin shell with injected clock, storage, network and parser.
- **BR-5** (owner, 2026-11-30; Q5) The person may connect as many calendars as they want. The ceiling of 50 enabled calendars, the range of 62 days and the 250 events per call are technical safety bounds, never product limits.
- **BR-6** (035 AC-1.2 pattern) A calendar or a source that is off is never read or used.
- **BR-7** (006 BR-6, 035 AC-7.2) Audit entries and logs carry ids, kinds, counts, outcomes, never an address or event text.
- **BR-8** (CLAUDE.md) The settings section is planned with the `console-ui` and `umbra-ui` skills: components named by the catalog, colors and spacing by token variables only, a calendar's color chosen from a fixed token set, no invented colors; extending the system is an explicit decision at plan.
- **BR-9** (025, `docs/context.md` **Model-facing text**) User-facing text by dictionary key in `es` and `en`; tool descriptions and results in English.
- **BR-10** (022) What event data goes to which provider is disclosed in `docs/security/PRIVACY.md`; the tool result reaches the provider of the agent that called it, like any tool result.
- **BR-11** (owner, 2026-12-02) Text for the person is plain language: "calendar", "link", "read-only", what happened and what to press; no "iCal feed", "OAuth", "API" or "token" in the interface except the single parenthesis in `calendar.add.ical`, and the secret address is explained where it is first asked for (AC-1.8).
- **BR-12** (Q13) The read tool is offered to the owner's agents in the owner's conversations on every owner channel; never to company agents, subagents or any conversation with an external contact.
- **BR-13** (Q8) The model sees, per event: title, start, end, all-day flag, location, calendar label, recurring flag and busy/free; an event marked private (iCal `CLASS:PRIVATE`) is returned as "Private event" with its times only; never the description, attendee names or addresses, video-meeting links or attachments.
- **BR-14** (Q9) "Today", "tomorrow" and every range are computed in the PC's current time zone (it changes when the PC travels); every timed event is shown in it and, when its calendar's zone differs, also with that zone's name; all-day events stay dates.
- **BR-15** (Q10) Nothing is stored on disk: events are fetched on demand and kept in memory for 5 minutes per calendar; an iCal result states that it may lag the calendar.
- **BR-16** (Q12) There is no heads-up before an event in this spec; the heartbeat (every 90 minutes, 035 Q5) is not a reminder engine.
- **BR-17** (Q18) No calendar tool is offered in a contact conversation (043) and answers to contacts never use the calendar; 043 keeps availability as a vault note.
- Every other rule is an Open Question below; none is open today.

Proposed dictionary keys (es / en): `calendar.settings.title` Calendarios / Calendars; `calendar.add.ical` Agregar con la dirección secreta (iCal) / Add with the secret address (iCal); `calendar.add.help.*` (AC-1.8); `calendar.label` Nombre / Name; `calendar.color` Color / Color; `calendar.enabled` Usar este calendario / Use this calendar; `calendar.remove` Quitar / Remove; `calendar.readOnly` Solo lectura / Read-only; `calendar.status.ok` Al día / Up to date; `calendar.status.offline` Sin conexión / Offline; `calendar.status.error` No se pudo leer / Could not be read; `calendar.replaceAddress` Cambiar la dirección / Replace the address; `calendar.empty` Todavía no conectaste ningún calendario. Alma puede leer tu agenda solo con un enlace privado de tu calendario, sin iniciar sesión. / No calendar connected yet. Alma can read your agenda with just a private link from your calendar, no sign-in; `calendar.greeting.today` Hoy tenés: {events} / Today you have: {events}; `calendar.greeting.none` Hoy no tenés eventos. / No events today.; `calendar.settings.sourceSwitch` Que Alma use mi agenda en el saludo y en sus avisos / Let Alma use my agenda in the greeting and its nudges. Exact texts in the plan.

## 7. Constraints and risks
- **Layers touched:** `shared` (calendar and event types, Zod schemas of the tool and of the registry, the pure policy functions of BR-4, dictionary keys); `coordinator` (the calendar service: fetching, parsing, merging; the tool registered as an app tool; the optional greeting and heartbeat source; the address opened through the credential-store host requests of 051); `main` (the registry persistence in settings; nothing else new: the store is 051's); `renderer` (the settings section). `electron` stays in `main/` and `coordinator/index.ts`.
- **Security / privacy:**
  - New secret: the iCal address (anyone holding it can read that calendar until the person resets it at the provider). Sealed (AC-6.1).
  - New third parties: whichever provider serves the address. New personal data to the model providers: event titles, times, locations (BR-13) as a tool result of any run that asks, and, with the source on, to the heartbeat's provider every interval: `docs/security/PRIVACY.md` (inventory row for the registry, a row for the heartbeat snapshot change, rights: export and erase per AC-6.9).
  - New injection path: an invitation or a feed whose text tells the agent to act. Mitigations: BR-3, no tools for the heartbeat and the greeting, no write tool in this stage. `docs/security/RISKS.md`.
  - New network path to an address the person types: https only, private hosts refused, redirects re-checked, size and time bounded (AC-1.2, AC-6.7).
  - `ToolRisk`: `calendar_list_events` is `read` (Q6).
- **Performance / platform:** a secret iCal feed can be large and slow to update upstream (the person may see an edit late: AC-3.7, BR-15); parsing needs recurrence rules and time-zone definitions, which is a **new dependency decision** (ADR 0025 in `docs/adr/`, task T0 of the plan, with candidates, size, licence, maintenance); until it is accepted only the pure tasks run. Fetching is on demand with a short in-memory cache, never a background poll except the optional greeting and heartbeat reads. Windows time zones differ from IANA names: the plan states the mapping it uses.
- **Related:** 051 (sealed credential store and `isPrivateHost` in `shared`: only those two); 053 (stage 2: plugs in as a second calendar kind and adds the write tools); 041 (the settings-change tool must treat calendars as excluded, Q2 of 041, because adding one holds a secret); 043 (Q18); 035's wake signal (034) for the greeting.
- **Order of work:** 051 first (slices S0 to S2 give the store and the shared pieces), then this spec, then 053. This spec is independent of 051's login; it needs only 051 T1 and T15.

### 7.1 Specs and docs to amend (later, in the implementation PR)
| Spec / doc | Today | Under this spec |
|---|---|---|
| 033 greeting (§1, BR-13, the code-built greeting of 035 AC-6.1) | The greeting lists what the dream wrote, or 035's items | One more item, today's events, when the calendar source is on (Q11); the dream is unchanged |
| 035 Q7, Q8, AC-2.5 and the heartbeat snapshot | Sources: heartbeat, routines, house, approvals, mail; no calendar (§3 Out) | A calendar source with its own switch, off by default, and events in the snapshot (title, time, label); the §3 Out line on a calendar is lifted |
| 006 settings (§1, BR-6, AC-2.x pattern) | Provider keys and company secrets are the only secrets | A calendar registry in settings; the addresses in the credential store, never shown to the window |
| 004 approvals BR-4, BR-5 | No calendar tools | `calendar_list_events` in the `read` list (Q6) |
| 017 MCP | OAuth out of scope | Unchanged here; 051 owns the OAuth |
| 041 (draft) Q2 | Lists what the settings tool never touches | Add the calendar registry and its secrets to that list |
| 043 (draft) Q6 | Availability is a vault note because Alma has no calendar | Unchanged (Q18) |
| 022, `docs/security/*`, `docs/context.md` | — | New data and risk (§7); terms **Calendar**, **Secret iCal address** (written 2026-12-02) |

## 8. Open Questions
All decided by the owner on 2026-12-02: "all recommended" and "let's do everything now". Each answer is written into §5 and §6; those that only matter to the Google stage were moved with their number to 053.

- [x] Q1 Which route is the first thing the owner gets? Decided (owner, 2026-12-02): both, in order: route A (the third-party MCP server, connected by hand, no code from this spec) as a stopgap, and the native route as the target, built in the stages of Q2. (Out of scope: route A needs no code; §3)
- [x] Q2 Stages and whether Alma must create events. Decided (owner, 2026-12-02): both stages, built in order: stage 1 read-only with secret iCal addresses (this spec); stage 2 Google accounts with the Calendar API and writing (spec 053), sharing 051's OAuth plumbing. (§3, §7)
- [x] Q3 Whose Google OAuth client does stage 2 use? Decided (owner, 2026-12-02): person-supplied (recommended). Lives in 053, where the new Q19 asks about an Alma-owned client later.
- [x] Q4 Where does the OAuth loopback, PKCE, token storage and refresh live? Decided (owner, 2026-12-02): one shared module specified in 051, reused by 053; this spec needs only its credential store. (§7; 053)
- [x] Q5 Limits and duplicates. Decided (owner, 2026-12-02): no product limit; a technical ceiling of 50 enabled calendars in total; a range of at most 62 days and at most 250 events per call, truncating with a stated flag; the same iCal address twice is refused. (AC-1.6, AC-1.7, AC-3.3, BR-5)
- [x] Q6 `ToolRisk` of the tools. Decided (owner, 2026-12-02): `calendar_list_events` is `read`; the three write tools are `publish` (053). (AC-3.9)
- [x] Q7 Attendees, recurring events and the target calendar. Decided (owner, 2026-12-02): recommended (no attendees in v1; target always named; one occurrence by default). Lives in 053.
- [x] Q8 Which event fields the model sees. Decided (owner, 2026-12-02): title, start, end, all-day flag, location, calendar label, recurring flag, busy/free; private events as "Private event" with times only. (AC-3.6, BR-13)
- [x] Q9 Which time zone defines "today" and displays times. Decided (owner, 2026-12-02): the PC's current zone, with the calendar's zone name added when it differs; all-day events stay dates. (AC-3.2, BR-14)
- [x] Q10 Freshness and caching. Decided (owner, 2026-12-02): nothing on disk; fetched on demand and kept in memory 5 minutes per calendar; an iCal result states it may lag. (AC-3.7, BR-15)
- [x] Q11 Do the greeting and the heartbeat use the calendar? Decided (owner, 2026-12-02): yes, as an opt-in source with its own switch, off by default; the heartbeat snapshot gains the events from now to the end of the next day, the code-built greeting lists today's events, the dream never reads the calendar; the settings name the providers that receive event titles. (AC-5.1 to AC-5.6)
- [x] Q12 Heads-up before an event. Decided (owner, 2026-12-02): out of v1. (BR-16)
- [x] Q13 Where the tools are offered. Decided (owner, 2026-12-02): the read tool in the owner's conversations on every owner channel, not to company agents, subagents or contacts; the write tools (053) only in desktop conversations of non-company agents. (AC-3.10, BR-12)
- [x] Q14 Which calendars of a Google account are enabled after connecting. Decided (owner, 2026-12-02): recommended (only the primary calendar pre-selected). Lives in 053.
- [x] Q15 Removing a Google account. Decided (owner, 2026-12-02): recommended (delete tokens locally and ask Google to revoke, best effort). Lives in 053.
- [x] Q16 When a sign-in expires or an account is revoked. Decided (owner, 2026-12-02): recommended (`needs-reconnect`, one desktop notice per account, no extra retry). Lives in 053.
- [x] Q17 Export and erase. Decided (owner, 2026-12-02): export includes the registry and never an address, token or client secret; «Borrar mi historial» leaves the calendars connected; removing a calendar deletes its secrets and anything cached. (AC-6.9)
- [x] Q18 Should answers to external contacts (043) ever use the calendar? Decided (owner, 2026-12-02): no. (BR-17)
