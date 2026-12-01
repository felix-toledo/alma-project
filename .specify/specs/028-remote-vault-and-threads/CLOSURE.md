# Spec 028 closure checklist (owner)

Prepared 2026-12-01. Status in `spec.md` is still `ready`; 69/69 tasks are ticked. Nothing was flipped.

## Docs changed for 028 (per `git log`, first commit 12aaaca)
- `docs/security/RISKS.md` - R-14 extended: phone starts runs in desktop conversations, "Permitir todo" means exec/write do not ask, copying accepted.
- `docs/security/CONTROLS.md` - rows for the Notes/History/continue switches, exclusion list, read-only vault access, audit actions.
- `docs/security/PRIVACY.md` - one more flow (vault text and conversations to the owner's phone), no new third party.
- `docs/modules/remote-access.md` - routes, flows, scopes, limits, phone navigation, tests, known limits.
- `docs/modules/security.md` - outbound table row: vault content now also reaches the phone (R-14).
- `docs/context.md` - glossary: Continue conversations, Run tie; Notes/History statuses corrected.
- Also touched by T65: `vault-and-knowledge.md`, `settings.md`, `approvals.md` (module docs).
- Later commits (55fc17d, 08d2762, c80cf03) edited the same files for other specs.

## ACs still tagged
- `[gap]`: none (the only match is the explanatory sentence at spec.md line 68).
- `[manual]` (need a human, real phone or screen reader): AC-2.13, AC-5.5, AC-6.1, AC-6.2, AC-6.7, AC-6.9, AC-6.10, AC-6.12, AC-7.3 (docs diff, this checklist).

## Doc claims checked against code
Matching:
- 60 requests/min, 1 MiB request, 8000 chat chars, 30 first-load messages, 2 MiB photo: `src/shared/remote/limits.ts`.
- Relay frames 900/min, 120 attempts/min per address, 10 anonymous handshakes/min: `src/shared/remote/relay-limits.ts`.
- Phone file 700 000 bytes: `src/shared/attach/phone.ts`.
- `isReachable` rejects `node_modules`: `src/shared/vault/` (line ~83).
- R-02 mitigated (`server_host: 127.0.0.1`): `src/coordinator/home/engine.ts:138`.
Mismatches:
- `docs/modules/remote-access.md` lines 3, 94 and 213 say the relay is "built, not deployed". `RELAY_DOMAIN` is set to `almaproject.app` in `relay-config.ts` and the Worker was deployed 2026-11-09 (spec 027). Stale text from 027, not a 028 claim; fix before or with the flip.
- `plan.md:259` says R-02 is "still open" (`0.0.0.0`); code and RISKS.md say mitigated. Plan is historical; leave or annotate.
- Unchecked: the 1 MB note / 2 MB note-image limits (not in `limits.ts`; look in the notes flow).

## Steps to flip
1. Read `git diff 12aaaca^ -- docs/security docs/modules/remote-access.md docs/modules/security.md docs/context.md` against spec §7 (AC-7.3).
2. Do the `[manual]` phone checks above (or accept them as deferred, and say so).
3. Fix the stale "not deployed" lines if you agree.
4. In `spec.md` front matter change `status: ready` to `status: implemented`.
5. Update the 028 row in `.specify/specs/README.md` to match.
6. Run `pnpm run check`, then commit `docs(specs): close spec 028`.
7. Remember: R-01 (libsignal deps) still gates the release.
