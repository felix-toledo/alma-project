---
status: accepted
---

# iCal and recurrences are parsed with `ical.js`, behind one adapter file

Spec 050 reads the secret iCal address of a calendar: it needs a parser for `.ics` text and the expansion of recurring events (`RRULE`, `EXDATE`, moved occurrences) inside a range. The library is `ical.js` 2.2.1 (Mozilla / Thunderbird calendar team), installed with `pnpm add --save-exact`. Only `src/coordinator/calendar/ics-adapter.ts` imports it; the rest of the code sees the `IcsParser` port of spec 050 plan §3.2, so replacing the library touches one file. Accepted by the owner on 2026-12-14. The plan of spec 050 called this ADR "0025"; that number was already taken by the passkey unlock ADR, so it is 0030.

## Why

Facts checked on 2026-12-14 from the npm registry (`pnpm view`) and by running it on fixtures:

| Library | Licence | Dependencies | Unpacked size | Last release | Verdict |
|---|---|---|---|---|---|
| [`ical.js`](https://github.com/kewisch/ical.js) 2.2.1 | MPL-2.0 | none | 1.2 MB (1.4 MB on disk, ships four builds; one is bundled) | 2025-08 | chosen |
| [`node-ical`](https://github.com/jens-maus/node-ical) 0.27.7 | Apache-2.0 | `rrule-temporal`, `temporal-polyfill` | 0.46 MB plus the two | 2026-12 | rejected: pulls a Temporal polyfill, fetches URLs itself (we need our own guarded fetch), parses into objects whose time zones follow the host |
| [`rrule`](https://github.com/jakubroztocil/rrule) 2.8.1 | BSD-3-Clause | `tslib` | 0.69 MB | 2023-11 | rejected: only recurrences, no parser; two libraries instead of one; no release for three years |
| [`ts-ics`](https://github.com/Neuvernetzung/ts-ics) 2.4.9 | MIT | `@standard-schema/spec` | 0.19 MB | 2026-11 | rejected: parses but does not expand recurrences |

- No native code, no network access of its own, pure JavaScript: runs in Electron's utility process and under pnpm (the install and a run in Node were done here).
- It parses and expands recurrences in one place. On the spec's cases it returned the right instants: a `TZID=Europe/Berlin` daily event with its own `VTIMEZONE` kept 09:00 wall-clock across the March change (08:00Z, 07:00Z), an `EXDATE` was skipped and an all-day event came back as a date.
- Recurrence expansion is a pull iterator (`event.iterator().next()`), so the adapter can stop after N occurrences or after a deadline: the bound of AC-6.7 needs no thread.
- MPL-2.0 is a file-level licence: using the package unmodified adds no obligation to our code.

## Considered options

- **`node-ical`**, **`rrule` plus a parser**, **`ts-ics`**: see the table.
- **A hand-written parser and expander**: rejected (plan §1 (d)); recurrence rules and `VTIMEZONE` are where hand-written code is wrong.
- **`ical.js` (chosen).**

## Consequences

- **Time zones.** An IANA `TZID` with no `VTIMEZONE` in the file comes back from `ical.js` as "floating". The adapter therefore turns the wall-clock time plus the `TZID` name into an instant with `Intl.DateTimeFormat` (the same tool `shared/calendar/range.ts` uses); a `TZID` that `Intl` does not know (a Windows name such as "W. Europe Standard Time") falls back to the file's own `VTIMEZONE`, and failing that to the PC's zone.
- **Bounds (AC-6.7).** The parser is synchronous and cannot be interrupted while it reads text, so the text is bounded first (5 MiB by the download cap, any line over 100,000 characters refuses the file) and the expansion is bounded by counts and a deadline inside the iterator loop. If a real feed shows a parse that is slow without a long line, move the adapter to a worker thread terminated at the budget; the port does not change.
- **Bundle.** About 0.5 MB of minified JavaScript is added to the coordinator bundle; no other dependency.
- **Maintenance.** The last release is from 2025-08. If it stops being maintained, the adapter is the only file to change.
