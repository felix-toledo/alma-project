# 058 — Plan

<!-- Written 2026-12-15, once spec.md is `ready` (the owner's own message "ok todo ok" settled Q19; Q10 to Q18 on 2026-12-14). Contracts and signatures, never logic. -->

## 1. Approach
Three layers, as the spec says (BR-3): the system prompt tells Alma to call `list_routines` first (AC-3.7); a free exact check, pure and in `shared`, runs inside the two create tools; a cheap no-tools judge, behind an injected port, decides the rest. Every rule (exact equality, the candidate choice, the combination of verdicts, the fallback, the judge's strict answer schema, the judge's prompt builder) is a pure function in `shared/routines/`, tested first. The coordinator holds only a thin adapter (`RoutineJudge`) that picks the economy row with `pickDreamModel`, checks the shared day cap before the call, calls the provider with `tools: []`, and records the spend through `FollowupService.recordSpend`; it is modeled on `followup/judge.ts` and reused as a pattern, not extended. The tools get the judge through `ToolContext` the way they get `followups`, so every tool test uses a fake.

Rejected: putting the comparison in the prompt only (code cannot test it, Constitution IV); a judge that also runs in `update_*` and `list_routines` (Q17: a model is never called to read or to edit); a separate cost cap (Q10: the shared day cap of 035). No ADR: nothing here is hard to reverse (no dependency, no storage format).

`033 T5` (the economy-model table) is done: `ECONOMY_MODELS` holds anthropic, deepseek, xai and meta rows checked on 2026-12-14. 058 neither edits nor depends on it beyond calling `pickDreamModel`; with no key for any row the fallback runs (AC-2.5).

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | new `src/shared/routines/equivalence.ts` (normalisation, `sameSchedule`, `exactVerdict`, `chooseCandidates`, `combineVerdicts`, `fallbackOutcome`); new `src/shared/routines/judge.ts` (answer schema, `parseJudgeAnswer`, prompt builder, the `RoutineJudgePort` type); `src/shared/i18n/en/tools.ts` and `es/tools.ts` (new `tool.routine.*` keys); `src/shared/types.ts` unchanged | pure rules and types used by the tools and the adapter; tested without a model |
| coordinator | `src/coordinator/tools/routines.ts` (the check in both create tools, `confirmed_new`, the two update tools, the marking in `list_routines`); new `src/coordinator/routines/judge.ts` (the adapter); `src/coordinator/tools/types.ts` (`routineJudge?` on `ToolContext`); `src/coordinator/agent.ts` (passes it through like `followups`; the prompt rule; registers the two new tools in `routineTools`); `src/coordinator/index.ts` (builds the adapter beside `createFollowups`) | the tools and the one model call; no `electron` import |
| main | none | settings and routine saving already pass through `ctx.saveRoutines` |
| renderer | none | no UI in v1 (BR-13, Q7); nothing user-facing is added |

No new arrow breaks `docs/architecture.md`: `shared` imports nothing from `coordinator`; the adapter imports `shared/dream/model` and `shared/contacts/spotlight` as the follow-up judge does. `tests/architecture.test.ts` covers it.

## 3. Contracts
Signatures only.

```ts
// src/shared/routines/equivalence.ts
export interface RoutineRequest { kind: 'reminder' | 'task'; schedule: RoutineSchedule; text: string; name?: string; agentId?: string }
export type ExactVerdict = { kind: 'none' } | { kind: 'same'; match: Routine }
export type Verdict = 'same' | 'retime' | 'similar' | 'different'
export type Outcome = { kind: 'none' } | { kind: 'same' | 'retime' | 'similar'; matches: Routine[]; by: 'exact' | 'judge' | 'fallback' }  // at most 3 matches
export const JUDGE_CANDIDATE_CAP = 50
export function normaliseText(text: string): string
export function sameSchedule(a: RoutineSchedule, b: RoutineSchedule): boolean
export function exactVerdict(request: RoutineRequest, saved: readonly Routine[], now: number): ExactVerdict
export function chooseCandidates(request: RoutineRequest, saved: readonly Routine[], now: number): Routine[]
export function combineVerdicts(exact: ExactVerdict, candidates: readonly Routine[], judged: ReadonlyMap<string, Verdict> | null): Outcome
export function fallbackOutcome(request: RoutineRequest, candidates: readonly Routine[]): Outcome
export function duplicateOf(saved: readonly Routine[], now: number): ReadonlyMap<string, string>   // later id -> earlier id, exact `same` only (AC-5.1)

// src/shared/routines/judge.ts
export const JudgeAnswerSchema: z.ZodType<Record<string, Verdict>>      // strict: one entry per candidate id, four values, nothing else
export function parseJudgeAnswer(raw: string, candidateIds: readonly string[]): ReadonlyMap<string, Verdict> | null  // null = invalid (AC-2.4)
export function judgePrompt(request: RoutineRequest, candidates: readonly Routine[], random: () => number): { system: string; prompt: string }
export type JudgeResult = { kind: 'verdicts'; verdicts: ReadonlyMap<string, Verdict> } | { kind: 'unavailable'; reason: 'no-key' | 'offline' | 'blocked' | 'cap' | 'error' | 'invalid' }
export interface RoutineJudgePort { judge(request: RoutineRequest, candidates: readonly Routine[], signal: AbortSignal): Promise<JudgeResult> }
```

Tool changes (names and risks; schemas extend the existing ones):
- `create_reminder` (`memory`) and `create_routine` (`write`): one new optional input `confirmed_new: boolean`; unchanged otherwise (AC-3.5). The answers for `same`, `similar` and `retime` are `tool.routine.*` keys (AC-6.1).
- `update_reminder` (`memory`): `{ id, message?, when? }`.
- `update_routine` (`write`): `{ id, name?, task?, when?, agent?, workspace?, enabled? }`.
- `list_routines` (`read`): same output; a duplicate line gets one extra marker.
- `ToolContext.routineJudge?: RoutineJudgePort`.

Judge answer wire format (the model's output, validated): a JSON object mapping each candidate id to one of `same | retime | similar | different`. No free-text field.

Dictionary keys, `en` and `es` (the model reads `en` only): `tool.routine.exists`, `tool.routine.existsPaused`, `tool.routine.similar`, `tool.routine.retime`, `tool.routine.askPerson`, `tool.routine.reminderUpdated`, `tool.routine.routineUpdated`, `tool.routine.nothingToChange`, `tool.routine.wouldDuplicate`, `tool.routine.wrongTool`, `tool.routine.duplicateOf`, `tool.routine.judge.system`, `tool.routine.judge.prompt`. Final wording is the implementer's, in the neighbors' style; each is English-only in effect.

## 4. Data and persistence
Nothing new is stored. The saved routines stay in the settings (`ctx.settings.routines`, written only by `ctx.saveRoutines`). An update keeps the id, `createdAt` and run state (AC-4.1). The judge's spend goes into the existing day counter of the follow-up store through `recordSpend`; no judge text, no verdict and no name is stored (AC-2.8, AC-6.2). No migration; files of the previous version are read as they are.

## 5. Dependency injection
- `ToolContext.routineJudge?: RoutineJudgePort`, absent in tests that do not need it (then the create tools use the fallback, AC-2.5) and in contexts with no model.
- `RoutineJudge` (coordinator) is built from: `pickRow(): EconomyRow | null` (production: `pickDreamModel(hasKey, ECONOMY_MODELS)`), `provider(row)`, `settings()`, `spentToday()` and `recordSpend(usd)` (the follow-up service's own), `random()` (default `secureRandom`), `now()`, `audit`, `log`. Tests pass a fake provider that returns scripted turns, including a tool call, a refusal, non-JSON and a throw.
- The tools receive a clock only through the existing `toSchedule(when, now)`; `exactVerdict` and `chooseCandidates` take `now` as a parameter (AC-1.1, AC-1.7).
- Tests fake: the port (fixed verdicts, `unavailable` of each reason, a counter of calls), the provider, the clock and the random source. No test calls a model (AC-2.7).

## 6. Test strategy
Files: `tests/routine-equivalence.test.ts` (shared pure), `tests/routine-judge.test.ts` (schema, prompt, adapter), `tests/routines-tools.test.ts` (extended: create, update, list). `it(...)` names start with the AC id so `tests/specs.test.ts` finds them.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `routine-equivalence` → `AC-1.1 exact verdict reads no clock, file or model` | `now` is the only time input; same result with the clock moved |
| AC-1.2 | `routine-equivalence` → `AC-1.2 same reminder after normalisation` | accents, case, repeated spaces, punctuation at the ends, CRLF |
| AC-1.3 | `routine-equivalence` → `AC-1.3 schedules that are the same` | empty days = seven days, `lun, mar` = `mar, lun`, once in the same minute vs one minute later |
| AC-1.4 | `routine-equivalence` → `AC-1.4 same agent, same schedule, same task or name` | other agent, same text: never |
| AC-1.5 | `routine-equivalence` → `AC-1.5 a reminder and a task are never equivalent` | exact, candidates, judge input |
| AC-1.6 | `routine-equivalence` → `AC-1.6 candidates` | paused included, fired one-off excluded, other kind and other agent excluded, 51 entries keep 50 by code score then newest, empty list gives no call |
| AC-1.7 | `routine-equivalence` → `AC-1.7 fired one-offs are skipped` | empty list, no match |
| AC-1.8 | `routine-equivalence` → `AC-1.8 combination order` | every precedence with a fake answer, at most 3 matches, same first then newest, judge not consulted after exact same |
| AC-1.9 | `routine-equivalence` → `AC-1.9 fallback never creates when something is close` | same schedule other words, same words other schedule, neither |
| AC-1.10 | `routine-equivalence` → `AC-1.10 adversarial inputs` | empty after normalisation never equivalent, very long text, malformed entry skipped without throwing, judge answer naming a non-candidate id, answer for another kind |
| AC-2.1 | `routines-tools` → `AC-2.1 order: exact first, then at most one judge call` | exact same: zero calls; no candidates: zero; otherwise one |
| AC-2.2 | `routine-judge` → `AC-2.2 cheapest keyed economy row, no tools, one call for all candidates` | no key for any row; the provider sees `tools: []` |
| AC-2.3 | `routine-judge` → `AC-2.3 request and candidates inside the external-data frame` | planted instruction, fake closing delimiter, invisible characters; empty tool list |
| AC-2.4 | `routine-judge` → `AC-2.4 strict answer schema` | unknown id, missing candidate, duplicate id, value outside the four, extra field, non-JSON, refusal, tool call: all invalid |
| AC-2.5 | `routine-judge` and `routines-tools` → `AC-2.5 judge unavailable falls back and the tool never throws` | no key, offline, provider error, abort, timeout, cap, invalid answer |
| AC-2.6 | `routine-judge` → `AC-2.6 cap checked before the call, spend recorded` | a call that would cross is not made; an exact-cap landing (nano-dollar compare); spend recorded after, and the estimate on a throw |
| AC-2.7 | `routines-tools` → `AC-2.7 the judge is an injected port` | context without a judge |
| AC-2.8 | `routine-judge` → `AC-2.8 audit and logs carry no routine text` | a planted secret-looking name never appears in audit, log or error |
| AC-2.9 | `routine-judge` → `AC-2.9 no setting and no card for the judge` | settings schema unchanged; no `host.request` call |
| AC-3.1 | `routines-tools` → `AC-3.1 create_reminder same: nothing saved, existing named` | two calls in one turn |
| AC-3.2 | `routines-tools` → `AC-3.2 create_routine same: nothing saved` | |
| AC-3.3 | `routines-tools` → `AC-3.3 similar and retime save nothing and list the matches` | answer lists id, kind, text, schedule, agent, paused |
| AC-3.4 | `routines-tools` → `AC-3.4 confirmed_new` | bypasses similar, retime and a judge-made same; never an exact same; judge not called again |
| AC-3.5 | `routines-tools` → `AC-3.5 no match creates exactly as before` | a call that never sets `confirmed_new` |
| AC-3.6 | `routines-tools` → `AC-3.6 invalid requests fail before any comparison` | past date, unknown agent, bad time, interval under 5: the judge is never called |
| AC-3.7 | `routines-tools` → `AC-3.7 prompt rule: list_routines first` | the check runs when the tool runs; a prompt-builder test for the rule |
| AC-3.8 | `routines-tools` → `AC-3.8 every saved routine is compared` | dialog-made, other agent, company routine |
| AC-3.9 | `routines-tools` → `AC-3.9 a paused match is said to be paused and never re-enabled` | |
| AC-4.1 | `routines-tools` → `AC-4.1 update_reminder keeps id, createdAt and run state` | field not given unchanged |
| AC-4.2 | `routines-tools` → `AC-4.2 update_routine changes the allowed fields` | enabled, agent, workspace |
| AC-4.3 | `routines-tools` → `AC-4.3 an update that would duplicate is refused, naming the other` | judge not called |
| AC-4.4 | `routines-tools` → `AC-4.4 unknown id and wrong tool for the id` | no field to change |
| AC-4.5 | `routines-tools` → `AC-4.5 a one-off moved later fires again; invalid schedules fail as in creation` | |
| AC-4.6 | `routines-tools` → `AC-4.6 update tools declare their risk` | `memory` and `write`; listed in `routineTools`; read-only mode blocks `update_routine` |
| AC-4.7 | `routines-tools` → `AC-4.7 an update that cannot save says so` | `tool.routine.cannotSave`, nothing changes |
| AC-5.1 | `routines-tools` → `AC-5.1 list_routines marks the later exact duplicate` | `similar` never marked; no model call |
| AC-5.2 | `routines-tools` → `AC-5.2 nothing is deleted, merged or paused by a comparison` | after any outcome the saved list equals what it was |
| AC-5.3 | `routines-tools` → `AC-5.3 a list with no duplicates answers as before` | |
| AC-6.1 | `i18n-model` (extended) and `i18n` → `AC-6.1 model-facing routine text is English, keys in es and en` | no answer repeats more text than `list_routines` shows |
| AC-6.2 | `routine-equivalence` → `AC-6.2 the exact functions read no state and call no model` | frozen inputs are not mutated |
| AC-6.3 | `routine-judge` → `AC-6.3 hostile routine text reaches the judge only inside the frame` | same test data as AC-2.3 |
| AC-6.4 | [manual] docs diff against §7.1 | |
| AC-6.5 | [manual] four creates by hand against a real key, never in CI | |

Pure logic stays in `src/shared/routines`; the tools are checked through their `run` with a fake context, as `tests/routines-tools.test.ts` already does.

## 7. Security and privacy impact
- Tool risks: `create_reminder` `memory`, `create_routine` `write` (unchanged), `update_reminder` `memory`, `update_routine` `write` (BR-6). The check in `create_routine` runs after its approval card (AC-3.7). No tool is added that acts outward.
- New flow of personal data: on a create call with a candidate, the request's text and the candidates' names, tasks, schedules and agents go to the cheapest keyed economy provider (at most 50 candidates). `docs/security/PRIVACY.md` is updated (AC-6.4).
- Hostile text steering the judge: the frame, no tools, a strict four-value schema, and nothing deleted, merged, paused or sent because of a verdict (BR-5). `docs/security/CONTROLS.md` gets the update tool's risk.
- No new secret; no key, no routine text in audit, log or error (AC-2.8). The spend is in the existing counter.
- Docs to update in the implementation PR: 018 (a note on AC-5.x and BR-14), `docs/references/tools.md`, `docs/references/limits.md` (the 50-candidate cap), `docs/modules/routines.md`, `docs/security/CONTROLS.md`, `docs/security/PRIVACY.md`, 004 risk table. The 035 Q21 sentence is an Amendment block appended to the 035 spec as its own task (T23), additive, nothing else of 035 changes.

## 8. Rollout
No flag and no setting (Q18). It runs on the first create call after the update. With no economy key, or the cap spent, or offline, Alma only asks more often. First run: nothing is shown to the person; Alma's own reply is the whole interface.
