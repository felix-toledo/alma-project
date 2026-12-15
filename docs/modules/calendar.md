# Calendars

> Lets Alma read the person's agenda from calendars they connect with a private link (a secret iCal address), with no sign-in. Read-only. Spec: [050](../../.specify/specs/050-google-calendar/spec.md). Library: [ADR 0030](../adr/0030-ical-parsing-library.md).

## What it does

- The person connects as many calendars as they want (a technical ceiling of 50 enabled), each with a name, a color, an on/off switch and a status (up to date, offline, could not be read).
- Alma answers "what do I have on Thursday?" with the tool `calendar_list_events`: the events of all enabled calendars merged and sorted, recurring events expanded, cancelled ones left out, in the PC's time zone (all-day events stay dates).
- With the calendar source switch on (off by default) the code-built morning greeting lists today's events and the heartbeat sees the events from now to the end of tomorrow. The dream never reads the calendar.
- Nothing is ever written to a calendar: there is no write tool in this stage (writing is spec 053).

## How to use it

Settings, Calendars tab. "Add calendar" shows what the secret address is, numbered steps (Google Calendar as the example) and a field; the link is checked once, saved encrypted and never shown again. Each row has the name, the status, six color swatches, the on/off switch, "Replace the link" (keeps name, color and switch) and "Remove" (deletes the address and anything cached). The last card has the source switch and names the provider that receives event titles.

## How it works

- `src/shared/calendar/*`: the pure rules (range and day math with `Intl`, URL normalization and duplicates, the ceiling, what the model may see of an event, merging, status transitions, the tool's audience, the greeting line and the snapshot items, the result text).
- `src/coordinator/calendar/`: `service.ts` (registry, sealed addresses in the credential store of spec 051, 5-minute memory cache, partial failure), `source-ical.ts` (a strategy per kind), `fetch.ts` (guarded download), `ics-adapter.ts` (the only file that imports `ical.js`), `feeds.ts` (greeting and heartbeat), `credentials.ts`.
- `src/coordinator/tools/calendar.ts`: the tool. `agent.ts` offers it only where `calendarToolsAllowed` says so.
- `src/renderer/src/components/CalendarsSettings.tsx`: the settings tab.

## Google accounts (spec 053)

A second calendar kind. The person's own Google app (client id in settings, secret sealed) and one sign-in per account (tokens sealed, one refresh at a time). Pure rules in `src/shared/calendar/google/` (scopes, who may write where, status, event shapes, cards, the guide as data); the adapter in `src/coordinator/calendar/google/` (`auth`, `api`, `source`, `accounts-service`, `write-port`); the tools in `src/coordinator/tools/calendar-write.ts`. The window: `GoogleSetup.tsx`, the account cards in `CalendarsSettings.tsx`, `CalendarWriteCard.tsx`.

## Limits and bounds

Download 15 s and 5 MiB, 3 redirects, https only, private hosts refused; parse 5 s, 5000 events per feed, 1000 occurrences per series in the range, 20,000 recurrence steps, lines up to 100,000 characters; ranges up to 62 days, 250 events per call. A feed may lag the real calendar by minutes or hours (the result says so).

## How it is tested

`tests/calendar-rules`, `calendar-fetch`, `calendar-ical` (fixtures in `tests/fixtures/calendar`), `calendar-service`, `calendar-tool`, `calendar-initiative`, `calendar-settings`, `calendar-security`, `calendar-google-{rules,auth,api,source,tools,security,i18n}`, `calendar-i18n`. Manual: the window, a real feed, a non-technical walk-through of the help.
