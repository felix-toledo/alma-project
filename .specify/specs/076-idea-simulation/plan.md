# 076 — Plan

## 1. Approach
A pure module in `shared` holds every rule (limits, call estimate, parsing personas and turns, turn order, which facts a turn sees, report text). A small runner in `coordinator/company` drives one simulation: one persona call, then people × rounds turn calls, then one report call, each checked against the cap with spec 033's `wouldCross` and priced with `costAt` on the chosen economy row. Simulations live in their own JSON file per company, apart from the company's board and spend (BR-6), and the tab receives the whole simulation on each change.

Rejected: running MiroFish beside Alma (owner's decision, spec header); reusing the meeting engine, whose turns are company members and whose spend goes to the month (BR-6).

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | `simulation.ts` (new), `types.ts` (requests, event, `Simulation`), `i18n/{es,en}/simulation.ts` (new) + index | pure rules used by coordinator and renderer |
| coordinator | `company/simulation.ts` (new runner + store), `prompts/simulation.ts` (new), `index.ts` (wiring, requests) | model calls, vault writes, persistence |
| main | — | |
| renderer | `companies/Simulations.tsx` (new), `CompaniesView.tsx` (new tab), `companies.css` | the tab |

## 3. Contracts
```ts
// shared/simulation.ts
export const SIM_LIMITS: { people: Range; rounds: Range; capUsd: Range }   // BR-3
export const SIM_NOTES: { max: 3; chars: 4000 }                             // BR-9
export const SIM_FAIL_STREAK = 3                                            // AC-4.2
export type Stance = 'for' | 'against' | 'undecided'
export interface SimSettings { people: number; rounds: number; capUsd: number; model?: { provider: EconomyProvider; model: string } }
export interface Persona { id: string; name: string; profile: string; stance: Stance }
export interface SimPost { id: string; round: number; personaId: string; text: string; stance: Stance; replyTo?: string }
export interface SimFact { round: number; text: string }   // counts from `round` on
export interface SimNote { round: number; personaId: string; kind: 'turnFailed' }
export type SimStatus = 'running' | 'done' | 'stopped' | 'capped' | 'failed' | 'interrupted'
export interface Simulation { id; companyId; idea; notes: string[]; settings: SimSettings & { model }; personas; posts; facts; skipped: SimNote[]; status; round; spentUsd; startedAt; endedAt?; reportPath?; reportFailed?: boolean }
clampSettings(input: Partial<SimSettings>): SimSettings
callCount(people: number, rounds: number): number                       // 1 + p*r + 1
ideaIssue(idea: string): 'short' | null
cutNotes(notes: { path: string; text: string }[]): { path: string; text: string }[]
parsePersonas(text: string, count: number): Omit<Persona, 'id'>[] | null
parseTurn(text: string, postIds: readonly string[]): { text: string; stance: Stance; replyTo?: string } | null
factsFor(facts: SimFact[], round: number): string[]
stanceByRound(sim: Simulation): { round: number; for: number; against: number; undecided: number }[]
reportPath(date: Date, idea: string): string                             // Simulaciones/<date> <idea>.md
reportNote(sim: Simulation, summary: string | null, language: Language): string
interruptOnLoad(sims: Simulation[]): Simulation[]                         // BR-12
```
Requests: `company.simulation.list {companyId}` → `Simulation[]`; `company.simulation.start {companyId, idea, notes: string[], settings}` → `Simulation`; `company.simulation.fact {companyId, simulationId, text}`; `company.simulation.stop {…}`; `company.simulation.delete {…}`; `company.simulation.notes {companyId}` → `string[]` (Markdown paths of the company vault); `company.simulation.models` → economy rows with a key.
Event: `{ type: 'company.simulation'; companyId; simulation: Simulation }`.

## 4. Data and persistence
`<dataDir>/companies/<companyId>.simulations.json` (array, newest first, `.tmp` then rename). All kept (BR-11); delete removes the entry only. On load, `running` → `interrupted` (BR-12). Report notes in the company vault, `Simulaciones/`.

## 5. Dependency injection
`SimulationRunner` gets `{ complete(row, system, prompt, maxTokens) → {text, usage}, readNote(company, path), writeNote(company, path, content), listNotes(company), rows() (economy rows with a key), emit(sim), language(), now(), file }`. Tests fake `complete` with scripted answers and failures, and use a temp dir.

## 6. Test strategy
| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1, 1.2, 1.4, 3.1, BR-3, BR-9 | `tests/simulation-rules.test.ts` | short idea, out-of-range settings, bad JSON, wrong count, notes too many/long |
| AC-2.2, 2.3, 2.5, 4.1, BR-10 | `tests/simulation-rules.test.ts` | unknown reply id, fact mid-round |
| AC-1.1, 1.3, 1.4, 2.1, 2.4, 3.2, 3.3, 3.4, 4.1–4.5 | `tests/simulation-runner.test.ts` | cap hit, stop mid-run, 3 failures, report failure, no key, restart |

## 7. Security and privacy impact
No agent tool, no secret, no third party. Data flow: idea + chosen notes go to the chosen provider. `docs/security/CONTROLS.md` gets a line.

## 8. Rollout
No flag: a new tab. Nothing runs until the person presses Simular.
