# 050 — Plan

<!-- Spec 050 is `ready` (all 18 questions decided by the owner on 2026-12-02, recommended answers; stage 1 only, the Google stage is spec 053). Contracts and signatures only; no logic. AC-x.y, BR-n and Qn are the spec's. Written by `planner` on 2026-12-02 without web access: library and provider facts are NOT verified here; T0 and T28 verify them before anything depends on them. -->

## 1. Approach
A calendar is an entry in a small registry (settings: label, color, switch, kind, read-only) plus, for the `ical` kind, a secret address sealed in 051's credential store (ADR 0024; slot `ical:<id>@<origin>`). Every decision is a pure function in `shared/calendar/*` (range and day math in the PC's zone, URL normalization and duplicates, the ceiling, the fields the model may see, merging and truncation, status transitions, the tool's availability, the greeting line, the heartbeat snapshot items). The coordinator is a thin shell: a `CalendarService` that asks a `CalendarSource` per kind to fetch events for a range, merges them, keeps a 5-minute memory cache and reports partial failure. The only source in this spec is `IcalSource`: a guarded download (https, no private host, redirects re-checked, size and time caps) and an injected `IcsParser` port that turns the text into raw events inside the requested range. The kind is a strategy (`Record<CalendarKind, CalendarSource>`), so spec 053 adds `google` without touching the service, the tool or the greeting.

Rejected: (a) the address as a sealed field inside `settings.json` with a mask like MCP values (a second masking path; the credential store already exists and keeps the address out of everything the window receives, AC-2.4); (b) an events cache on disk (Q10: nothing stored); (c) one new tool per kind (the model sees calendars, not providers); (d) writing a recurrence expander by hand (a library; the choice is ADR 0025, T0); (e) a background poll (BR-15, AC-6.3).

**Dependency decision (Constitution V and spec §7): ADR 0025** records the parsing library for iCal and recurrences (candidates the owner relayed or the planner knows of, all unverified here: `ical.js`, `node-ical`, `rrule` with a separate parser; criteria: size, licence, maintenance, bounded recurrence expansion, `TZID`/IANA handling, no native code, runs in the coordinator's utility process). T0 writes it and the owner accepts it. The parser sits behind the `IcsParser` port, so only one adapter file depends on the choice, and every pure task runs before the ADR is accepted.

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | NEW `src/shared/calendar/{types,range,address,events,status,format,audience,greeting,colors}.ts` (the pure rules of §3.3); `src/shared/types.ts` (`Settings.calendars`, `CalendarEntry`, `CalendarView`, requests `calendar.*`); `src/shared/defaults.ts` (`calendars: { list: [], source: false }`); `src/shared/i18n/{es,en}/*` (keys of §3.7) | pure logic used by the coordinator, main (export) and the window |
| coordinator | NEW `src/coordinator/calendar/{service,source-ical,fetch,ics-adapter}.ts`; NEW `src/coordinator/tools/calendar.ts`; `src/coordinator/tools/index.ts` and `agent.ts` (offer per audience); `src/coordinator/initiative/snapshot.ts` and the code-built greeting call site (events from `CalendarService` when the source is on); `src/coordinator/index.ts` (the `calendar.*` requests, wiring) | network, parsing and tools are coordinator work |
| main | `src/main/settings.ts` (persist `calendars`, include it in the public view and in the export; no secret in it); `src/main/index.ts` only for the credential host requests already added by 051 | registry persistence; the address is never in settings |
| renderer | `src/renderer/src/components/SettingsDialog.tsx` (a calendars section, tab or card: T29 reads the neighbours and decides) | UI only |
| tests | NEW `tests/calendar-*.test.ts` (§6), `tests/fixtures/calendar/*.ics` | |

No new arrow breaks `docs/architecture.md`: `shared/calendar` imports only `shared/private-host` (051 T1) and Zod; the coordinator reaches the credential store through the host requests of 051 (`credential.*`); `electron` is not touched. The parsing library is imported only in `ics-adapter.ts`.

## 3. Contracts
Signatures only.

### 3.1 Types and settings (`src/shared/calendar/types.ts`, `shared/types.ts`)
```ts
export type CalendarKind = 'ical'                       // 053 adds 'google'
export type CalendarColor = 'accent' | 'warm' | 'success' | 'warning' | 'danger' | 'neutral'
export type CalendarStatus = 'ok' | 'offline' | 'error'  // 053 adds 'needs-reconnect'

export interface CalendarEntry { id: string; kind: CalendarKind; label: string; color: CalendarColor; enabled: boolean; readOnly: boolean }
export interface CalendarView extends CalendarEntry { status: CalendarStatus; fetchedAt?: number }   // no address, ever (AC-2.4)
// Settings: calendars: { list: CalendarEntry[]; source: boolean }     // source = Q11 switch, default false

// Requests (renderer -> main -> coordinator):
//   { method: 'calendar.list' }                                                        -> CalendarView[]
//   { method: 'calendar.add'; address: string; label?: string }                         -> { ok: true; id: string } | { ok: false; error: CalendarAddError }
//   { method: 'calendar.update'; id: string; label?: string; color?: CalendarColor; enabled?: boolean }
//   { method: 'calendar.replaceAddress'; id: string; address: string }                  -> same result as add
//   { method: 'calendar.remove'; id: string }
//   { method: 'calendar.setSource'; on: boolean }
export type CalendarAddError = 'not-url' | 'not-https' | 'private-host' | 'credentials-in-url' | 'unreachable' | 'offline' | 'not-a-calendar' | 'too-large' | 'duplicate' | 'ceiling' | 'no-secure-storage'
```
The address travels from the window to the coordinator once, when typed. No response or event carries it back.

Colors map to existing Umbra tokens only (BR-8): `accent` `--accent`, `warm` `--accent-warm`, `success` `--success`, `warning` `--warning`, `danger` `--danger`, `neutral` `--text-secondary`. Six choices; more is a design-system extension and an owner decision (§9 item 5).

### 3.2 The source strategy and the parser port (coordinator)
```ts
export interface RawEvent {
  uid: string; title: string
  start: { kind: 'instant'; iso: string } | { kind: 'date'; date: string }      // instants are UTC ISO; all-day is a calendar date
  end:   { kind: 'instant'; iso: string } | { kind: 'date'; date: string }
  zone?: string                                   // the calendar's zone for this event, IANA, when known
  location?: string
  status: 'confirmed' | 'tentative' | 'cancelled'
  private: boolean; recurring: boolean; busy: boolean
}
export interface IcsParser {                       // implemented by ics-adapter.ts per ADR 0025
  parse(text: string, range: { from: Date; to: Date }, limits: ParseLimits): { name?: string; events: RawEvent[]; truncated: boolean }
}
export interface ParseLimits { maxOccurrencesPerSeries: number; maxEvents: number; budgetMs: number }

export type SourceOutcome = { ok: true; events: RawEvent[]; fetchedAt: number; name?: string } | { ok: false; reason: 'offline' | 'error' }
export interface CalendarSource { fetch(entry: CalendarEntry, range: { from: Date; to: Date }, signal: AbortSignal): Promise<SourceOutcome> }

export interface CalendarServiceDeps {
  registry(): CalendarEntry[]
  saveRegistry(list: CalendarEntry[]): void            // through the existing coordinator -> main settings path
  credentials: OAuthHostPort['credentials']            // 051's port: get / set / delete / deleteWhere
  sources: Record<CalendarKind, CalendarSource>
  now(): Date; zone(): string                          // the PC's current IANA zone (BR-14)
  audit(entry: { action: string; actor: 'user' | 'agent'; target?: string; outcome: string }): void
}
export class CalendarService {
  list(): CalendarView[]
  add(input: { address: string; label?: string }): Promise<{ ok: true; id: string } | { ok: false; error: CalendarAddError }>
  replaceAddress(id: string, address: string): Promise<same>
  update(id: string, patch: { label?: string; color?: CalendarColor; enabled?: boolean }): void
  remove(id: string): Promise<void>
  eventsBetween(range: { from: Date; to: Date }, opts: { forSource?: boolean }): Promise<ListResult>   // enabled calendars only
}
```
`fetch.ts` exposes `fetchCalendarText(url, deps): Promise<{ ok: true; text: string } | { ok: false; reason: CalendarAddError }>` with the caps of §9 item 2 (https, `isPrivateHost` through `isFetchableCalendarUrl`, manual redirects at most 3 hops each re-checked, response size cap while streaming, time cap by `AbortSignal`).

### 3.3 Pure functions (`src/shared/calendar/*`; exported, tested without the library or the network)
```ts
export const MAX_ENABLED_CALENDARS = 50, MAX_RANGE_DAYS = 62, MAX_EVENTS = 250, CACHE_MS = 300_000   // Q5, BR-15

// range.ts
export function parseRange(input: { from: string; to: string }, zone: string, now: Date):
  { ok: true; from: Date; to: Date } | { ok: false; error: 'malformed' | 'inverted' | 'too-long' | 'nonexistent-date' }
export function dayBounds(day: 'today' | 'tomorrow', zone: string, now: Date): { from: Date; to: Date }       // DST days are 23 or 25 hours
export function endOfNextDay(zone: string, now: Date): Date                                                    // heartbeat snapshot (AC-5.2)

// address.ts
export function isFetchableCalendarUrl(raw: string): { ok: true; url: URL } | { ok: false; error: 'not-url' | 'not-https' | 'private-host' | 'credentials-in-url' }
export function addressKey(url: URL): string                                  // normalized: lower-case host, no fragment, default port dropped; the duplicate test (AC-1.6)
export function canAdd(list: readonly CalendarEntry[], candidateKey: string, existingKeys: readonly string[]): 'ok' | 'duplicate' | 'ceiling'

// events.ts
export interface ModelEvent { id: string; calendar: string; title: string; start: string; end: string; zone: string; allDay: boolean; location?: string; recurring: boolean; busy: boolean; private: boolean }
export function toModelEvent(raw: RawEvent, label: string, zone: string): ModelEvent | null   // null for cancelled; BR-13: private -> title 'Private event', no location
export function mergeEvents(groups: { label: string; events: ModelEvent[] }[], limit: number): { events: ModelEvent[]; truncated: boolean }

// status.ts
export function nextStatus(prev: CalendarStatus, outcome: { ok: true } | { ok: false; reason: 'offline' | 'error' | 'not-a-calendar' | 'not-found' }): CalendarStatus

// format.ts
export interface ListResult { events: ModelEvent[]; truncated: boolean; failures: { label: string; reason: 'offline' | 'error' }[]; sources: { label: string; kind: CalendarKind; fetchedAt: number }[]; calendarsConsidered: number }
export function formatListResult(result: ListResult, range: { from: Date; to: Date }, zone: string): string   // English; data frame (BR-3), lag note for ical (AC-3.7), failures per label, "no calendar connected" and "nothing in range" texts

// audience.ts
export function calendarToolsAllowed(ctx: { companyAgent: boolean; subagent: boolean; contactConversation: boolean }): boolean   // BR-12, Q13

// greeting.ts
export function greetingEventsLine(events: readonly ModelEvent[], zone: string, language: Language): { key: 'calendar.greeting.today' | 'calendar.greeting.none'; params: Record<string, string> }
export function snapshotEvents(events: readonly ModelEvent[], now: Date, zone: string): { title: string; start: string; end: string; calendar: string }[]   // title, time, label only (AC-5.2)

// colors.ts
export const CALENDAR_COLOR_TOKEN: Record<CalendarColor, string>
```
Zod schemas: `CalendarEntrySchema` (label 1 to 80 characters trimmed, color enum, id), `CalendarListInputSchema` for the tool.

### 3.4 Tool definition (`src/coordinator/tools/calendar.ts`)
```ts
// name: 'calendar_list_events'   risk: 'read'   (Q6)
// input (Zod): { from: string; to: string; calendars?: string[] }   // ISO date or date-time in the PC's zone, or 'today' | 'tomorrow' for either bound
// result: text from formatListResult; error text for the range errors of parseRange (AC-3.3)
// ToolContext gains: calendars: Pick<CalendarService, 'eventsBetween' | 'list'>   (the tool cannot add, remove or read addresses)
```
Registered in `tools/index.ts`; included in an agent's tool list only when `calendarToolsAllowed(...)` is true (T20 reads how company agents, subagents and the owner's channel conversations are told apart today and fills `ctx` accordingly; contact conversations (043) do not exist yet, the flag is `false` until 043 lands and the function is ready for it).

### 3.5 Greeting and heartbeat hooks
`InitiativeSources`/`gatherSnapshot` and the code-built greeting (`buildDayGreeting`, 035 AC-6.1) receive an optional `calendarEvents(range): Promise<ModelEvent[]>` dependency that is `undefined` unless `settings.calendars.source` is true; the snapshot adds the items of `snapshotEvents` under the existing untrusted-data frame (`shared/initiative/frame.ts`), and the greeting adds one line from `greetingEventsLine`. The dream (033) gets no dependency (AC-5.4).

### 3.6 Fixtures
`tests/fixtures/calendar/*.ics`: `simple.ics`, `recurring-exdate.ics`, `allday.ics`, `zones.ics` (TZID Europe/Berlin and America/Argentina/Buenos_Aires), `dst-week.ics`, `cancelled.ics`, `private.ics`, `invitation-injection.ics` (a title that tells the agent to act), `malformed.ics`, `huge.ics` (generated in the test, not committed), `endless-rrule.ics`. A fake `fetch` serves them; no test uses the internet.

### 3.7 Dictionary keys (`src/shared/i18n/{es,en}`)
| Key | es | en |
|---|---|---|
| `calendar.settings.title` | Calendarios | Calendars |
| `calendar.add.ical` | Agregar con la dirección secreta (iCal) | Add with the secret address (iCal) |
| `calendar.add.help.title` | ¿Qué es la dirección secreta? | What is the secret address? |
| `calendar.add.help.what` | Es un enlace privado que tu calendario te da para que otra aplicación pueda leerlo, sin iniciar sesión. Alma solo lo lee: nunca cambia nada de tu calendario. | It is a private link your calendar gives you so another app can read it, with no sign-in. Alma only reads: it never changes anything in your calendar. |
| `calendar.add.help.careful` | Cualquiera que tenga ese enlace puede leer tu calendario. Alma lo guarda cifrado y no lo vuelve a mostrar. | Anyone who has that link can read your calendar. Alma stores it encrypted and never shows it again. |
| `calendar.add.help.steps` | (written by T28 after checking the provider's current screens; numbered steps, Google Calendar as the worked example) | (same) |
| `calendar.add.address` | Pegá acá el enlace | Paste the link here |
| `calendar.label` / `calendar.color` / `calendar.enabled` | Nombre / Color / Usar este calendario | Name / Color / Use this calendar |
| `calendar.remove` / `calendar.readOnly` | Quitar / Solo lectura | Remove / Read-only |
| `calendar.status.ok` / `.offline` / `.error` | Al día / Sin conexión / No se pudo leer | Up to date / Offline / Could not be read |
| `calendar.replaceAddress` | Cambiar el enlace | Replace the link |
| `calendar.empty` | Todavía no conectaste ningún calendario. Alma puede leer tu agenda solo con un enlace privado de tu calendario, sin iniciar sesión. | No calendar connected yet. Alma can read your agenda with just a private link from your calendar, no sign-in. |
| `calendar.error.notUrl` / `.notHttps` / `.privateHost` / `.credentials` | Eso no parece un enlace. / El enlace tiene que empezar con https. / Ese enlace apunta a una dirección de tu red, no a un calendario en internet. / El enlace no debe llevar usuario ni contraseña. | That does not look like a link. / The link must start with https. / That link points to an address on your own network, not to a calendar on the internet. / The link must not carry a user name or password. |
| `calendar.error.unreachable` / `.offline` / `.notACalendar` / `.tooLarge` / `.duplicate` / `.ceiling` | No se pudo abrir el enlace. / No hay conexión a internet. / Ese enlace no es un calendario. / Ese calendario es demasiado grande para leerlo. / Ya conectaste este calendario. / Llegaste al máximo de 50 calendarios activos. | The link could not be opened. / There is no internet connection. / That link is not a calendar. / That calendar is too large to read. / You already connected this calendar. / You reached the limit of 50 active calendars. |
| `calendar.error.noSecureStorage` | Este equipo no tiene almacenamiento seguro: el enlace se guarda hasta que cierres Alma. | This computer has no secure storage: the link is kept until you close Alma. |
| `calendar.greeting.today` / `.none` | Hoy tenés: {events} / Hoy no tenés eventos. | Today you have: {events} / No events today. |
| `calendar.settings.sourceSwitch` | Que Alma use mi agenda en el saludo y en sus avisos | Let Alma use my agenda in the greeting and its nudges |
| `calendar.settings.sourceProviders` | Los títulos de tus eventos se envían al proveedor del latido de Alma: {provider}. | Your event titles are sent to Alma's heartbeat provider: {provider}. |
| `tool.calendar.*` (model-facing, English in both) | the result texts of `formatListResult` and the range errors | same |

BR-11: the words "OAuth", "API", "token" do not appear in any `calendar.*` key; "iCal" appears only in `calendar.add.ical`. The error keys never contain the address.

### 3.8 UI components named (BR-8; umbra-ui and console-ui)
A calendars section in the Settings dialog built from the classes `SettingsDialog.tsx` already uses on Umbra's `plain-app.css`: `.card`, `.row` / `.row.space`, `label.field` with `input`, `label.check` (the on/off switch, the `Toggle` pattern with `role="switch"`), `button.primary` (Add), `button.ghost.small`, `button.danger.small` (Remove), `.badge` (`ok`, `danger`, neutral for offline), `.muted.small`, `.text-danger`, `Icon` (Lucide md 24 / sm 20, stroke 1.75; `CalendarDays`, `Plus`, `Trash2`). A color is chosen from six round swatches in a `radiogroup` of `button` elements (`role="radio"`, `aria-checked`, 44 px touch, focus halo like every Umbra control); the swatch fill is the token of §3.1 through `CALENDAR_COLOR_TOKEN`, never a hex value. The empty state is a `.card` with `.muted` text and the Add button. The add dialog is the existing modal pattern (Umbra `Modal`: `dialog aria-modal`, a focus trap), the help as an `<ol>` of `.muted.small` paragraphs above the `input`. Errors use `.text-danger`. No new class, color or component; if the section needs one, T29 stops and extends the system explicitly. Sound events as the neighbours (`select`, `toggle-on/off`, `error`).

## 4. Data and persistence
- `settings.json` gains `calendars: { list: CalendarEntry[], source: boolean }`: no secret in it. Default `{ list: [], source: false }`. An older `settings.json` with no `calendars` loads the default (006's Zod defaults).
- The address: credential store slot `ical:<id>@<origin of the address>`, payload JSON `{ address: string }`, sealed by 051's store; with no secure storage it lives in memory for the session and the person is told (AC-6.1). Removing a calendar deletes the slot; replacing the address overwrites it only after the new address passed the checks.
- Events are never stored (BR-15): an in-memory map keyed by calendar id and range, 5 minutes, dropped on removal, on a switch off, on replacing the address and on quit.
- Export (`privacy.export`) includes `calendars.list` and `source`; never an address (AC-6.9). `privacy.erase` leaves `calendars` alone.

## 5. Dependency injection
- `CalendarService` receives the registry accessors, the credential port of 051, the sources, a clock and the zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`, injected so tests move it), and `audit`. `IcalSource` receives `fetchCalendarText` deps (a `fetch`, timers) and an `IcsParser`. Tests inject fakes: a `fetch` serving fixtures, a fake parser for service tests and the real adapter only in `calendar-ical.test.ts`.
- The tool receives `ctx.calendars` (a narrowed port). The greeting and the snapshot receive `calendarEvents` or nothing.
- The window requests go through the same path as `mcp.reconnect`.

## 6. Test strategy
Titles start with the AC id and `(050)`. Files: `tests/calendar-rules.test.ts` (shared pure), `tests/calendar-fetch.test.ts`, `tests/calendar-ical.test.ts` (adapter against fixtures; after ADR 0025), `tests/calendar-service.test.ts`, `tests/calendar-tool.test.ts`, `tests/calendar-initiative.test.ts`, `tests/calendar-settings.test.ts`, `tests/calendar-security.test.ts`, `tests/calendar-i18n.test.ts`. The renderer has no component harness: its decisions are in `shared`, its wiring is `[manual]`.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `calendar-service` → `AC-1.1 (050) a valid secret address is checked once, saved with a default label and the address sealed` | label from the feed's name, else host; enabled |
| AC-1.2 | `calendar-rules` → `AC-1.2 (050) isFetchableCalendarUrl refuses non-https, non-URL, private hosts and credentials`; `calendar-fetch` → `AC-1.2 (050) redirects are re-checked, errors, timeouts, non-calendar pages and offline save nothing and never repeat the address`; `calendar-service` → `… nothing is saved` | `http:`, `javascript:`, `192.168.x.x`, `[::1]`, a redirect to a private host, a 500, an HTML page |
| AC-1.5 | `calendar-service` → `AC-1.5 (050) calendars are independent: removing or breaking one leaves the others` | |
| AC-1.6 | `calendar-rules` → `AC-1.6 (050) the same address after normalization is a duplicate`; `calendar-service` → `… refused, nothing changes` | case, fragment, default port, trailing slash |
| AC-1.7 | `calendar-rules` → `AC-1.7 (050) the 51st enabled calendar is refused`; `calendar-service` | disabled ones do not count |
| AC-1.8 | [manual] a non-technical person follows only the help (T30); `calendar-i18n` → `AC-1.8 (050) the help keys exist in es and en and contain the three parts` | |
| AC-1.9 | `calendar-i18n` → `AC-1.9 (050) the empty state names the private link and no technical word` | |
| AC-2.1 | `calendar-service` → `AC-2.1 (050) label, color and switch persist and an empty label is refused`; `calendar-rules` → `colors are the six tokens only` | label of spaces; unknown color |
| AC-2.2 | `calendar-service` → `AC-2.2 (050) a switched-off calendar is never fetched, listed or read for the greeting or the heartbeat` (fetch spy count 0) | switching back on needs no re-add |
| AC-2.3 | `calendar-service` → `AC-2.3 (050) removing deletes the sealed address and the cache and it disappears from every source` | |
| AC-2.4 | `calendar-settings` → `AC-2.4 (050) CalendarView and the public settings carry no address` (planted sentinel, whole payload searched) | |
| AC-2.5 | [manual] two sources, one broken, both languages | |
| AC-3.1 | `calendar-rules` → `AC-3.1 (050) merge sorts by start, tags the label and leaves cancelled out`; `calendar-ical` → `AC-3.1 (050) recurring events expand inside the range, EXDATE and overrides respected` | series starting years ago; a moved occurrence |
| AC-3.2 | `calendar-rules` → `AC-3.2 (050) instants, all-day dates and zones`; `dayBounds` over DST days; `calendar-ical` → `… TZID Europe/Berlin and Buenos Aires` | all-day not shifted; clock moved backwards; the zone changed while open |
| AC-3.3 | `calendar-rules` → `AC-3.3 (050) parseRange rejects malformed, inverted and over-62-day ranges`; `mergeEvents` truncates at 250 and says so; `calendar-tool` → `… the tool returns the error text` | `2026-02-30`, `to` before `from`, 63 days, 251 events |
| AC-3.4 | `calendar-service` → `AC-3.4 (050) a failing calendar is reported by label and reason and the others still return; all failing is an error, never "nothing"` | offline, 404, all three failing |
| AC-3.5 | `calendar-tool` → `AC-3.5 (050) no calendar, none enabled, and none in range each say so` | |
| AC-3.6 | `calendar-rules` → `AC-3.6 (050) toModelEvent returns only the BR-13 fields and a private event as "Private event"`; `formatListResult` frames event text as outside data; `calendar-tool` → `… an invitation whose title is an instruction stays inside the frame` | `invitation-injection.ics`; a description and attendees present in the feed |
| AC-3.7 | `calendar-rules` → `AC-3.7 (050) the result says secret-address feed and when it was fetched` | |
| AC-3.8 | `calendar-security` → `AC-3.8 (050) no tool result, error, log or audit contains the address` | |
| AC-3.9 | `calendar-tool` → `AC-3.9 (050) calendar_list_events is risk read and works in read-only mode` | approval mode `blocked` still runs it |
| AC-3.10 | `calendar-rules` → `AC-3.10 (050) calendarToolsAllowed`; `calendar-tool` → `… the tool is in the owner's tool list and absent for company agents, subagents and a contact conversation` | |
| AC-5.1 | `calendar-initiative` → `AC-5.1 (050) with the source off nothing is read and no event text reaches the provider` | fetch spy 0; prompt scanned |
| AC-5.2 | `calendar-initiative` → `AC-5.2 (050) the snapshot holds title, start, end and label from now to the end of the next day, inside the untrusted frame` | an event ending at midnight; the zone |
| AC-5.3 | `calendar-rules` → `AC-5.3 (050) greetingEventsLine lists today's events or the none line`; `calendar-initiative` → `… the code-built greeting uses it with no model call` | |
| AC-5.4 | `calendar-security` → `AC-5.4 (050) the dream pipeline has no calendar dependency and its journal never contains an event` | source scan of `coordinator/dream/**` |
| AC-5.5 | `calendar-initiative` → `AC-5.5 (050) an unreachable calendar is skipped silently in the greeting and the heartbeat` | |
| AC-5.6 | `calendar-i18n` → `AC-5.6 (050) the source switch text and provider line exist`; the card is [manual] | |
| AC-6.1 | `calendar-service` → `AC-6.1 (050) the address is sealed in the credential store and not in settings`; with no secure storage it lives in memory and the person is told | sentinel not in `settings.json` nor the store file in clear |
| AC-6.2 | `calendar-security` → `AC-6.2 (050) a planted sentinel appears in no tool result, status, error, log, audit, thread, prompt or window payload` | |
| AC-6.3 | `calendar-service` → `AC-6.3 (050) an offline calendar is retried on the next use with no background timer` (fake timers: none scheduled) | |
| AC-6.5 | `calendar-service` → `AC-6.5 (050) a feed that now answers 404 or another content type shows error with a reason that omits the address, and replacing the address keeps label, color and switch` | |
| AC-6.6 | `calendar-rules` → one case per rule (range, zone, all-day, merge, status, duplicate, ceiling), a clock moved backwards and the DST days | |
| AC-6.7 | `calendar-fetch` → `AC-6.7 (050) a response over the size cap stops reading`; `calendar-ical` → `AC-6.7 (050) an endless RRULE, a huge feed, a 1 MB line and a malformed file end as error within the budget and touch nothing else` | |
| AC-6.8 | [manual] read the diff against §7 | |
| AC-6.9 | `calendar-settings` → `AC-6.9 (050) the export includes the registry and never an address; erase history leaves the calendars; removal deletes the secret` | |

BR-1 is the absence of any write tool (`calendar-security` → `BR-1 (050) the tool registry has no calendar write tool in this stage`); BR-2 is AC-3.8 plus AC-6.2; BR-3 is AC-3.6; BR-4 is AC-6.6; BR-5 is AC-1.7 and AC-3.3; BR-6 is AC-2.2 and AC-5.1; BR-7 is AC-6.2 (audit lines); BR-8 and BR-11 are the manual UI check and `calendar-i18n` (banned words); BR-12 is AC-3.10; BR-13 is AC-3.6; BR-14 is AC-3.2; BR-15 is `calendar-service` → `BR-15 (050) events are cached 5 minutes in memory only and nothing is written to disk`; BR-16 is the absence of a timer (AC-6.3); BR-17 is AC-3.10.

## 7. Security and privacy impact
- **Tool:** `calendar_list_events` is `read`; no write tool exists in this stage (BR-1). Offered per audience (Q13).
- **Secret:** the iCal address, sealed in 051's credential store; never in settings, window, model, log, audit, thread or error (AC-6.1, AC-6.2). With no secure storage: session only and the person is told.
- **Network:** the person-typed address is fetched with https only, private hosts refused, redirects re-checked (max 3), size and time capped (AC-1.2, AC-6.7). Constitution V: local network and private hosts stay off-limits.
- **Injection:** event text is untrusted data in the tool result and in the heartbeat snapshot (BR-3); the greeting is built by code; the heartbeat and the greeting have no tools; no write tool.
- **Third parties and data:** whichever host serves the address; event titles, times and locations reach the provider of the agent that called the tool, and, with the source on, the heartbeat's provider every interval (`calendar.settings.sourceProviders` names it).
- **Docs in the same PR (T31):** `PRIVACY.md` (inventory row for the registry and the address, the heartbeat snapshot change, rights: export and erase), `RISKS.md` (a feed with hostile text; an address that leaks gives read access until reset), `CONTROLS.md` (sealed address, https-only fetch, bounded parsing, read-only stage), `docs/references/settings.md` and `data.md`, `docs/references/tools.md`, ADR 0025; and the amendments of spec §7.1.

## 8. Rollout
- The source switch is off by default and there are no calendars: nothing changes for anyone until they add one.
- First use: the empty state explains the private link in plain words; the add dialog explains where to find it (AC-1.8, AC-1.9). No technical word.
- Order of work across the three specs: **051 slices S0 and S2** (the credential store T15 and `isPrivateHost` in `shared` T1 are all this spec needs) -> **this spec** -> **053**. This spec can start as soon as 051 T1 and T15 are done; it never needs 051's login.
- Slices inside this spec, each shippable: **S0** ADR 0025 (T0); **S1** pure core (T1 to T10); **S2** fetch, parser, service (T11 to T18); **S3** the tool and its availability (T19, T20); **S4** settings, export and window wiring (T21 to T23); **S5** greeting and heartbeat source (T24 to T26); **S6** texts and window (T27 to T30); **S7** docs and closure (T31 to T33). After S3 the person can already ask Alma about their agenda through the chat by adding an address with the settings once S4 is done.
- Turning it off: remove the calendars or switch them off; the source switch off stops the greeting and heartbeat reads.

## 9. Open items for the owner
None blocks a task; each has a default the owner may overturn.
1. **ADR 0025 (the library)** is written in T0 with facts verified from the package pages; the owner accepts it before T12. Everything before it is pure.
2. **Technical safety bounds** (spec §3 asks for "bounded in time and size" without numbers): download timeout 15 s, response size cap 5 MiB, at most 3 redirect hops, parse budget 5 s, at most 1000 expanded occurrences per series inside a range, at most 5000 raw events per feed. Defaults; they are constants in one file.
3. **Where the registry setting lives:** `settings.calendars` (a new top-level key, with its own switch `source`), not under `initiatives.sources` where 035's mail source lives, because the switch also governs the greeting and the settings section is the calendars' own. The heartbeat reads it.
4. **How a conversation's audience is known** (company agent, subagent, owner's channel, contact) is read from `agent.ts` in T20. If today's code cannot tell the owner's phone or Telegram conversations apart from a future contact conversation, the function returns `false` for anything it cannot prove is the owner's, and the gap goes to 043.
5. **Six calendar colors** (the existing tokens). More colors are a design-system extension, not done here.
6. **A feed that serves no name:** the default label is the host. A label longer than 80 characters is cut.
7. **Where the settings section lives** (a new tab or a card inside an existing one) is decided in T29 by reading the neighbours.
8. **Route A stopgap how-to** (the third-party MCP server) stays in `PLAN-pendientes.md`; no doc is written by this spec.
