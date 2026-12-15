# 058 — Tasks

<!--
One task = one failing test, then the minimum code. `implementer` takes one at a time, top to bottom.
Check a box only when the named test passes and `pnpm run check:fast` is green.
Tests live in tests/routine-equivalence.test.ts, tests/routine-judge.test.ts and tests/routines-tools.test.ts; every `it` name starts with its AC id.
-->

## Pure functions in `shared` (src/shared/routines/equivalence.ts)
- [x] **T1** (AC-1.2) Test `tests/routine-equivalence.test.ts` › `AC-1.2 same reminder after normalisation` fails (accents, case, repeated spaces, punctuation at the ends, CRLF, empty-after-normalisation is never equal) → `normaliseText` and the reminder branch of `exactVerdict`
- [x] **T2** (AC-1.3) `AC-1.3 schedules that are the same` fails (empty days = seven days, order of days, `once` in the same minute vs a minute later, `interval` minutes) → `sameSchedule`
- [x] **T3** (AC-1.4, AC-1.5, BR-4) `AC-1.4 same agent, same schedule, same task or name` and `AC-1.5 a reminder and a task are never equivalent` fail → routine branch of `exactVerdict`, kind and agent guards
- [x] **T4** (AC-1.1, AC-1.7) `AC-1.1 exact verdict reads no clock, file or model` and `AC-1.7 fired one-offs are skipped` fail (a `now` argument only; empty list and no match give `none`) → finish `exactVerdict`
- [x] **T5** (AC-1.6, BR-11, BR-15) `AC-1.6 candidates` fails (same kind and agent, paused included, fired one-off excluded, newest first, 51 entries keep the 50 with best code score then newest, empty gives no call) → `chooseCandidates`, `JUDGE_CANDIDATE_CAP = 50`
- [x] **T6** (AC-1.8) `AC-1.8 combination order` fails (exact same first and judge never consulted, then judge same, retime, similar, all different gives none, at most 3 matches with a same one first then newest) → `combineVerdicts`
- [x] **T7** (AC-1.9, BR-10) `AC-1.9 fallback never creates when something is close` fails (same schedule other words is `similar`, same words other schedule is `retime`, neither is `none`; code never calls two wordings the same) → `fallbackOutcome`
- [x] **T8** (AC-1.10, AC-6.2) `AC-1.10 adversarial inputs` and `AC-6.2 the exact functions read no state and call no model` fail (malformed entry skipped without throwing, very long text, answer naming a non-candidate id, answer for another kind, inputs not mutated) → fix whatever they find in T1 to T7

## The judge: schema, prompt (src/shared/routines/judge.ts)
- [x] **T9** (AC-2.4) `tests/routine-judge.test.ts` › `AC-2.4 strict answer schema` fails (unknown, missing and duplicate ids, a value outside the four, an extra field, non-JSON, fenced JSON accepted only if valid, all else invalid) → `JudgeAnswerSchema`, `parseJudgeAnswer`
- [x] **T10** (AC-2.3, AC-6.3, BR-8) `AC-2.3 request and candidates inside the external-data frame` and `AC-6.3 hostile routine text reaches the judge only inside the frame` fail (planted instruction, fake closing delimiter, invisible characters; the prompt asks only for a verdict per candidate) → `judgePrompt` using `spotlight` of `shared/contacts/spotlight.ts`
- [x] **T11** (AC-6.1, BR-8) `AC-6.1 model-facing routine text is English, keys in es and en` fails (extend `tests/i18n-model.test.ts`; the new `tool.routine.*` keys exist in both dictionaries, the model reads `en`, no answer repeats more of a routine than `list_routines` shows) → add the keys to `src/shared/i18n/en/tools.ts` and `es/tools.ts`

## The adapter (src/coordinator/routines/judge.ts)
- [x] **T12** (AC-2.2, AC-2.6, Q10) `tests/routine-judge.test.ts` › `AC-2.2 cheapest keyed economy row, no tools, one call for all candidates` and `AC-2.6 cap checked before the call, spend recorded` fail (fake provider sees `tools: []`; a call that would cross the shared day cap is not made; spend recorded after, the estimate recorded when the call throws) → `RoutineJudge` using `pickDreamModel`, `estimateCallUsd`, `wouldCross` and `recordSpend`
- [x] **T13** (AC-2.5, AC-2.8) `AC-2.5 judge unavailable falls back` and `AC-2.8 audit and logs carry no routine text` fail (no key, offline, read-only mode, provider error, abort, timeout, cap, refusal, tool call, invalid answer, each as `unavailable` with its reason; a planted name never reaches audit, log or error) → finish the adapter's failure paths

## The create tools (src/coordinator/tools/routines.ts)
- [x] **T14** (AC-2.7, AC-2.9) `tests/routines-tools.test.ts` › `AC-2.7 the judge is an injected port` and `AC-2.9 no setting and no card for the judge` fail (a context without a judge uses the fallback; no `host.request` call; settings schema unchanged) → `routineJudge?` on `ToolContext`, the shell that calls it
- [x] **T15** (AC-3.1, AC-3.2, AC-3.5, AC-3.6, AC-3.8) `AC-3.1`, `AC-3.2`, `AC-3.5`, `AC-3.6` and `AC-3.8` fail (exact same saves nothing and names the existing one, twice in one turn; no match creates exactly as before; invalid requests fail before any comparison and before any judge call; every saved routine is compared) → exact check in `create_reminder` and `create_routine`
- [x] **T16** (AC-2.1, AC-3.3, AC-3.9) `AC-2.1 order: exact first, then at most one judge call`, `AC-3.3` and `AC-3.9` fail (zero calls on exact same or no candidates; one call otherwise; `similar` and `retime` save nothing and list id, kind, text, schedule, agent, paused; a paused match says it is paused and nothing is re-enabled) → judge path and answers
- [x] **T17** (AC-3.4, BR-12) `AC-3.4 confirmed_new` fails (bypasses `similar`, `retime` and a judge-made `same`; never an exact `same`; the judge is not called again; the approval card is untouched) → the optional `confirmed_new` input

## The update tools
- [x] **T18** (AC-4.1, AC-4.4, AC-4.5, AC-4.7) `AC-4.1`, `AC-4.4`, `AC-4.5` and `AC-4.7` fail for `update_reminder` (id, `createdAt` and run state kept, a field not given unchanged, unknown id or the wrong tool named, nothing to change, a one-off moved later fires again, invalid schedules fail as in creation, `tool.routine.cannotSave`) → `update_reminder`
- [x] **T19** (AC-4.2, AC-4.3, AC-4.6, BR-6) `AC-4.2`, `AC-4.3` and `AC-4.6` fail for `update_routine` (name, task, schedule, agent, workspace, enabled; an update that would be an exact `same` as another entry is refused naming it and the judge is not called; risks `memory` and `write`; both listed in `routineTools`; read-only mode blocks `update_routine`) → `update_routine`

## Existing duplicates
- [x] **T20** (AC-5.1, AC-5.2, AC-5.3) `AC-5.1 list_routines marks the later exact duplicate`, `AC-5.2 nothing is deleted, merged or paused by a comparison` and `AC-5.3 a list with no duplicates answers as before` fail (`similar` never marked; no model call; the saved list is unchanged after any outcome) → `duplicateOf` and the marker in `list_routines`

## Wiring and rules with no new logic
- [x] **T21** (AC-3.7) `AC-3.7 prompt rule: list_routines first` fails (the system prompt builder carries the rule; the check runs when the tool runs, after the approval card of `create_routine`) → the rule in `src/coordinator/prompts/system.ts` and its use in `agent.ts`
- [x] **T22** Wire it: `src/coordinator/index.ts` builds `RoutineJudge` beside `createFollowups` (same `pickDreamModel` row, `getProvider`, the follow-up service's `spentToday` and `recordSpend`), `agent.ts` passes `routineJudge` into the context like `followups` (no new logic; typecheck, lint and `tests/architecture.test.ts` green; one manual create in `pnpm run dev`)
- [x] **T23** Append an Amendment block to `.specify/specs/035-alma-initiatives/spec.md`, under its "Amendments" heading, additive and nothing else of 035 edited: the sentence of Q21 reads "heartbeat, follow-up judgments, recommendation passes and routine duplicate judgments" (spec §7.1; 057 appends its own block for the recommendation part: do not merge the two edits if both are pending)
- [x] **T24** (AC-6.4) Update the docs of plan §7: 018 note, `docs/references/tools.md`, `docs/references/limits.md`, `docs/modules/routines.md`, `docs/security/CONTROLS.md`, `docs/security/PRIVACY.md`, the 004 risk table
- [ ] **T25** (AC-6.5) [manual] With a real key, try an exact duplicate, a reworded duplicate, the same thing at another time and a different thing; the four outcomes are as AC-1.8 says. Never in CI. Note the result in the PR
- [ ] **T26** Run `pnpm run check` and `pnpm vitest run tests/specs.test.ts`; set the spec to `implemented` only when every AC cites its test or is `[manual]`
