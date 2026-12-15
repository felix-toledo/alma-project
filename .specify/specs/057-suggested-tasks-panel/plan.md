# 057 — Plan

<!-- Written 2026-12-15, once spec.md is `ready` (Q1 to Q27 answered 2026-12-14; Q28, Q29 and 058's Q19 by the owner's own message "ok todo ok" on 2026-12-15). Contracts and signatures, never logic. The folder keeps its old name 057-suggested-tasks-panel; every term, key and file below says "recommendation". Skills loaded for the UI part: `console-ui` and `umbra-ui`. -->

## 1. Approach
Two flows that share one store and nothing else. **Generation**: after a heartbeat pass and after a completed dream, a separate, no-tools, schema-validated call (the recommendation pass, optionally followed by one second call that carries up to 3 note excerpts: AC-2.10) turns the day into cards. Admission, expiry, the card lifecycle, feedback, "is a pass due" and the cost check are pure functions in `shared/recommendation`. **Doing**: only the person's press of Do reaches `RecommendationService.do`, which creates a thread and starts one ordinary agent run through the `startRun` entry that routines use; `InitiativeService`, the heartbeat, the dream and the pass receive no dependency able to start a run (AC-6.11, tested over the construction). The browser gets a third kind of run, `do`, decided by a pure tool-list builder: read tools always, action tools while 037's actions switch is on, every action call elevated to the `publish` approval path; a saved login only on a site the person saved AND flagged for recommended tasks.

Rejected: putting the pass inside the heartbeat's own call or the dream's memory call (Q11: a bad output could invalidate them and mail would reach the memory call); a model tool to list or do recommendations (out of scope); a credential store for sign-ins (Q28: 037's encrypted session is reused). No new ADR: no new dependency or storage format beyond one JSON file like `followups.json`; 036 and 037 are amended by Amendment blocks, not by an ADR.

Dependencies already built: 035 (decisions, sent log, feedback, caps, snapshot; ready, partly uncommitted: work against the working tree), 033 (the dream, `ECONOMY_MODELS` with its four rows, 033 T5 done), 018, 043, 004, 054, 036, 037 (the browser manager and its saved list), 058 (a Do run's `create_routine` goes through its check, AC-6.15: nothing to build here). **037 T80 (cookie encryption in the build) is the owner's**; until it lands `canKeepLogins` is false, so AC-6.21 holds everywhere and AC-6.22 to AC-6.26 are exercised only with a fake `BuildFacts`.

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | new `src/shared/recommendation/`: `settings.ts`, `model.ts` (card, kinds, history), `schema.ts` (output and `readNotes`), `due.ts`, `admit.ts`, `state.ts`, `answer.ts`, `snapshot.ts` (input builder and note choice), `cost.ts`, `task.ts` (a Do run's first message), `panel.ts` (view model: groups, badge, header, reasons), `browser.ts` (the Do-run tool list, the elevation, the saved-login rule); changed `src/shared/browser/offers.ts` (`RunKind` gains the `do` fact), `src/shared/browser/logins.ts` (`SavedEntry` gains `forRecommended`), `src/shared/browser/settings.ts` (sanitize and patch it), `src/shared/types.ts` (messages, `Settings.recommendations`), `src/shared/i18n/{en,es}/recommendation.ts`, `src/shared/initiative/settings.ts` untouched | pure rules and types used by more than one layer; tested without a model or a window |
| coordinator | new `src/coordinator/recommendation/`: `store.ts` (`recommendations.json`), `pass.ts` (the one or two calls), `service.ts` (`RecommendationService`: generation chain, Do, Stop, answers, restart sweep), `prompts` entry `src/coordinator/prompts/recommendation.ts`; changed `src/coordinator/index.ts` (build and wire; `startRun` gets a `doRun` option), `src/coordinator/agent.ts` (the browser tool list by run kind, the unattended-approval definition), `src/coordinator/initiative/heartbeat.ts` and `src/coordinator/dream/service.ts` (one optional `onFinished(outcome)` dependency each, ignored when absent; no behavior change), `src/coordinator/initiative/approvals.ts` (a Do run not open on screen counts as unattended), `src/coordinator/tools/browser-actions.ts` (per-call card for a Do run), `src/coordinator/dream/` untouched otherwise | the shell around the pure functions; the only code that starts a Do run |
| main | changed `src/main/browser/manager.ts` (the persistent partition for a `do` run on a flagged saved site; the browser's life while an approval is pending; cleaning only when no run holds the partition), `src/main/index.ts` (settings persistence, IPC for the panel, opening the conversation on Do, the one desktop notification of AC-6.8) | `electron` stays here; the settings and window |
| renderer | new `src/renderer/src/recommendations/RecommendationsView.tsx`, `RecommendationCard.tsx`, `RecommendationSettings.tsx`; changed `components/Sidebar.tsx` (`AppMode` gains `recommendations`, the entry and badge), `App.tsx` (the view), `components/BrowserSettings.tsx` (the per-site "also for recommended tasks" switch), `components/SettingsDialog.tsx` (the section) | the panel and its settings; no logic beyond what `shared/recommendation/panel.ts` returns |
| remote-client | none | out of scope (spec 3) |

No new arrow breaks `docs/architecture.md`: `shared` imports nothing else; `electron` appears only in `main/` and `coordinator/index.ts`; the renderer calls IPC messages only. `tests/architecture.test.ts` covers it.

## 3. Contracts
Signatures only.

```ts
// shared/recommendation/model.ts
export const RECOMMENDATION_KINDS = ['mail', 'notes', 'conversation', 'routine', 'research', 'other'] as const
export type RecommendationKind = (typeof RECOMMENDATION_KINDS)[number]
export type CardState = 'recommended' | 'running' | 'ready' | 'done' | 'failed' | 'stopped' | 'capped' | 'interrupted' | 'dismissed' | 'expired'
export interface Card { id: string; itemKey: string; kind: RecommendationKind; title: string; reason: string; task: string; origin: 'heartbeat' | 'dream'; sources: RecommendationKind[]; state: CardState; createdAt: number; threadId?: string; resultLine?: string; waitingApproval?: boolean; decidedAt?: number }
export interface RecommendationStoreState { cards: Card[]; history: Card[]; nowPerKind: Record<string, number>; spend: { day: string; generationUsd: number; doUsd: number } | null; lastSkip?: SkipReason }
export type SkipReason = 'none' | 'off' | 'no-key' | 'offline' | 'read-only' | 'cap' | 'panel-full'

// settings.ts  (merge/sanitize/accept pair like initiative/settings.ts; invalid field keeps the previous value)
export interface RecommendationSettings { enabled: boolean; origins: { heartbeat: boolean; dream: boolean }; sources: { conversations: boolean; notes: boolean; mail: boolean }; doCapPerTaskUsd: number; doCapPerDayUsd: number }
export const RECOMMENDATION_BOUNDS: { doCapPerTaskUsd: { min: 0.05; max: 5; default: 0.5 }; doCapPerDayUsd: { min: 0.1; max: 20; default: 2 } }
export const MAX_CARDS_RECOMMENDED = 5, EXPIRY_DAYS = 7, DISMISS_DAYS = 10, HISTORY_DAYS = 90, MAX_DO_RUNS = 2

// schema.ts
export const RecommendationOutputSchema: z.ZodType<{ recommendations: RecommendationDraft[]; readNotes?: string[] }>  // strict; readNotes only in the first call
export function parseRecommendations(raw: string, phase: 'first' | 'second'): RecommendationDraft[] | null  // null = empty pass

// due.ts
export interface DueFacts { settings: RecommendationSettings; origin: 'heartbeat' | 'dream'; upstream: 'ran' | 'blocked' | 'skipped'; cardsRecommended: number; spentToday: number; capUsd: number; nightSpent?: number; nightCapUsd?: number; estimateUsd: number; approvalMode: ApprovalMode; hasKey: boolean; online: boolean; initiativesOn: boolean; dreamOn: boolean; now: number }
export function isPassDue(facts: DueFacts): { due: true } | { due: false; reason: SkipReason }

// admit.ts
export function admit(draft: RecommendationDraft, ctx: { live: Card[]; history: Card[]; silenced: ReadonlySet<string>; scheduled: ScheduledItem[]; origin: 'heartbeat' | 'dream'; now: number; id: string }): { admit: Card } | { drop: 'silenced' | 'duplicate' | 'dismissed' | 'not-now-today' | 'scheduled' | 'full' | 'invalid' }
export function expire(cards: Card[], now: number): { keep: Card[]; expired: Card[] }

// state.ts
export type CardEvent = 'do' | 'finish' | 'fail' | 'stop' | 'cap' | 'restart' | 'done' | 'dismiss' | 'notNow' | 'never' | 'expire'
export function transition(state: CardState, event: CardEvent, ctx: { doRunsRunning: number; modeBlocked: boolean }): CardState | { refused: 'wrong-state' | 'too-many' | 'blocked' }

// answer.ts   (reuses applyAnswer of shared/initiative/feedback)
export type RecommendationAnswer = 'do' | 'dismiss' | 'notNow' | 'never'
export function applyRecommendationAnswer(prev: FeedbackState, kind: RecommendationKind, answer: RecommendationAnswer, now: number): { feedback: FeedbackState; removeKind?: RecommendationKind; dismissUntil?: number }

// cost.ts
export function doCallWouldCross(task: { spent: number; next: number; cap: number }, day: { spent: number; next: number; cap: number }): 'task' | 'day' | null

// task.ts
export function doFirstMessage(card: Card, evidence: string, random: () => number): string   // card.task exactly, then the evidence in the external-data frame

// panel.ts
export interface PanelView { recommended: CardView[]; running: CardView[]; badge: number; header: { generationUsd: number; doUsd: number; skip: SkipReason }; off: boolean }
export function panelView(state: RecommendationStoreState, settings: RecommendationSettings): PanelView

// browser.ts
export type DoBrowserTools = { read: true; actions: boolean; handoff: boolean }
export function doBrowserOffer(facts: { switchOn: boolean; actionsOn: boolean; conversationOpen: boolean; depth: number; hasSeat: boolean }): DoBrowserTools
export function effectiveRisk(kind: 'do' | 'other', tool: BrowserToolName): ToolRisk   // a per-run elevation: publish for the six action tools in a Do run; declared risks untouched
export function doMaySignIn(site: string, saved: readonly SavedEntry[], build: BuildFacts, keepLogins: boolean): boolean  // saved AND forRecommended AND canKeepLogins
```

Changed signatures: `RunKind` gains `do?: true`; `offersBrowser` and `offersBrowserActions` take `doRun`; `SavedEntry` gains `forRecommended?: boolean` (off by default; removed with the entry by Forget); `startRun` options gain `doRun?: { cardId: string }`; the heartbeat and dream dependencies gain `onFinished?(outcome: { ran: boolean; blocked?: string; at: number }): void`.

IPC (renderer to coordinator, `shared/types.ts`): `recommendation.list` (answers a `PanelView`), `recommendation.do { id }`, `recommendation.stop { id }`, `recommendation.answer { id, answer }`, `recommendation.markDone { id }`; live event `recommendation.panel { view }`; settings go through the existing settings update. Dictionary keys: the list of the spec's "Proposed dictionary keys" plus `recommendation.blocked.*` (offline, no key, read-only, busy, cap) and `recommendation.settings.*` in `en` and `es`; final wording in the neighbors' style.

Tools: none added (BR-16). Effective risk of the six browser action tools changes only inside a Do run.

Prompts (English, `coordinator/prompts/recommendation.ts`): the generation system prompt and the second-call prompt; both say never recommend what a scheduled routine or reminder will deliver (AC-3.4) and carry text only inside the frame.

## 4. Data and persistence
- `<userData>/recommendations.json`: `RecommendationStoreState`, written atomically like `followups.json` (`FollowupStore` is the pattern); live cards until the person acts or the 7-day expiry; history 90 days (BR-22); no mail, note or message text outside a card's title, reason, task text and result line (AC-7.3, AC-6.25: no session data).
- Settings: `Settings.recommendations` (defaults: off; origins on; conversations and notes on; mail off; caps 0.5 and 2), sanitized on load like the initiative settings; `browser.saved[].forRecommended` in the existing browser settings.
- Sent log of 035: an admitted card is one entry under source `recommendation` with its item key and day (AC-3.8); no channel count changes.
- Silenced kinds: stored in 035's feedback store under `recommendation:<kind>` (AC-5.3).
- Export and erase: the data export includes the file; «Borrar mi historial» deletes it and, through 037's own flow, the persistent browser session and the saved list (AC-7.3, AC-6.24).
- Migration: none; a missing file is an empty state; an older build never wrote `forRecommended`, read as false.
- Restart: on start every card in `running` becomes `interrupted` (AC-6.9); no run resumes.

## 5. Dependency injection
- `RecommendationService` receives: `store`, `settings()`, `now()`, `id()`, `pass` (the model call: a `Provider` plus the economy row from `pickDreamModel`), `snapshot()` (the heartbeat's `Snapshot` reader), `notes` (the vault reader: list, read excerpt), `mail` (a bounded fetch of the newest 20, headers and 300 characters), `sentLog`, `feedback`, `recordSpend` (the follow-up service's), `startRun` (the only run entry), `createThread`, `openConversation`, `notify`, `audit`, `log`, `broadcast`, `unattended` (the Telegram route of 035 group 5). Nothing else in the engine gets `startRun`.
- Tests fake all of them: the provider scripts the first and second call (valid, invalid JSON, refusal, tool call, throw, a `readNotes` list with a path outside the list); the clock, the random source, the store (in memory), `startRun` (records the options and resolves or rejects), the mail fetch, the vault reader, `BuildFacts`.
- The browser manager of `main` receives `BuildFacts` and the run kind; its test fakes the session engine (the pattern of the existing manager tests).

## 6. Test strategy
Test files (all under `tests/`): `recommendation-settings.test.ts`, `recommendation-due.test.ts`, `recommendation-schema.test.ts`, `recommendation-snapshot.test.ts`, `recommendation-admit.test.ts`, `recommendation-state.test.ts`, `recommendation-answer.test.ts`, `recommendation-cost.test.ts`, `recommendation-task.test.ts`, `recommendation-panel.test.ts`, `recommendation-browser.test.ts` (shared tool-list builder), `recommendation-pass.test.ts`, `recommendation-service.test.ts`, `recommendation-store.test.ts`, `recommendation-do-session.test.ts` (main browser manager), `recommendation-i18n.test.ts`. Each `it` name starts with its AC id.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `recommendation-due` → `AC-1.1 off by default: no pass, no read, no card` | no provider call, no mail fetch, no note read; the panel view says off |
| AC-1.2 | `recommendation-settings` → `AC-1.2 switches and defaults on turning on` | origin and source off are never run or read; mail off on first enable; heartbeat origin needs the initiatives switch |
| AC-1.3 | [manual] read the settings screen in both languages with and without a key | |
| AC-1.4 | `recommendation-settings` → `AC-1.4 Do caps are bounded` | NaN, a string, below and above the bounds keep the previous value |
| AC-1.5 | `recommendation-panel` → `AC-1.5 header shows spend and the last skip reason` | each reason: none, off, no key, offline, read-only, cap, panel full |
| AC-1.6 | `recommendation-service` → `AC-1.6 master switch off keeps cards and a running Do` | no new pass or card; a running Do not stopped |
| AC-2.1 | `recommendation-due` and `recommendation-service` → `AC-2.1 a pass after a heartbeat pass` | upstream blocked or skipped: none; full panel; cap |
| AC-2.2 | `recommendation-due` and `recommendation-service` → `AC-2.2 a pass after a completed dream` | no-new-message night, failed or aborted dream, read-only: none; a dream stopped at its cap still triggers |
| AC-2.3 | `recommendation-schema` and `recommendation-pass` → `AC-2.3 no tools, strict schema, a separate call` | invalid output, refusal, tool call become an empty pass and never touch the heartbeat or dream result |
| AC-2.4 | `recommendation-snapshot` → `AC-2.4 what the pass reads and never reads` | journal folder, company threads, attachments, audit, secrets, external inbox contents (counts only), a note outside the vault, sent mail; 20 newest mail with 300 characters; 7-day limit |
| AC-2.5 | `recommendation-snapshot` → `AC-2.5 untrusted text inside the external-data frame` | planted instruction, fake closing delimiter; the tool list is empty |
| AC-2.6 | `recommendation-cost` and `recommendation-pass` → `AC-2.6 cap checked before the call` | would-cross is `capped` with no call; night cap after a dream; spend recorded through the shared recorder; no key shows "no key" |
| AC-2.7 | `recommendation-due` and `recommendation-admit` → `AC-2.7 panel full` | no call; more drafts than room: admitted in order, the rest dropped |
| AC-2.8 | `recommendation-due` → `AC-2.8 offline or read-only: no pass, nothing spent` | |
| AC-2.9 | `recommendation-due` → `AC-2.9 is a pass due` | each reason it says no; a clock moved backwards |
| AC-2.10 | `recommendation-pass` → `AC-2.10 two-step note reading` | path not in the list, in the journal folder or outside the vault ignored; at most 3 notes of 2,000 characters with an omitted marker; at most one second call; the cap blocks the second call and keeps the first call's cards; notes source off reads nothing |
| AC-3.1 | `recommendation-admit` → `AC-3.1 a valid draft becomes a card` | one invalid or over-long draft drops alone |
| AC-3.2 | `recommendation-admit` → `AC-3.2 a silenced kind is dropped` | never this kind; two not-now in a row |
| AC-3.3 | `recommendation-admit` → `AC-3.3 duplicates` | live key, dismissed 9 and 11 days ago, not-now the same day |
| AC-3.4 | `recommendation-admit` → `AC-3.4 restating a scheduled item is dropped` | a reminder, a routine result within 2 hours, a covered source family |
| AC-3.5 | `recommendation-admit` → `AC-3.5 five recommended cards at most` | running and ready cards do not count |
| AC-3.6 | `recommendation-admit` → `AC-3.6 an unanswered card expires after 7 days` | running and ready never expire; no push |
| AC-3.7 | `recommendation-admit` → `AC-3.7 admission is one pure function` | the 02:00 day edge, a clock moved back, hostile title (markup, fake delimiter, a long run) |
| AC-3.8 | `recommendation-store` → `AC-3.8 an admitted card is in the sent log as recommendation, not as a push` | |
| AC-4.1 | [manual] open the panel in both languages and both themes | |
| AC-4.2 | `recommendation-panel` → `AC-4.2 card actions by state` | running: Stop and Open chat; ready: result line, Open chat, Mark as done |
| AC-4.3 | `recommendation-panel` → `AC-4.3 empty and off` | |
| AC-4.4 | `recommendation-panel` and `recommendation-service` → `AC-4.4 badge counts recommended and ready, no notification for a new card` | no sound, toast or desktop notification |
| AC-4.5 | `recommendation-panel` → `AC-4.5 result line is the last assistant text, cut, as text only` | markup in the result |
| AC-4.6 | `recommendation-state` → `AC-4.6 endings without a result say why` | failed, stopped, capped, interrupted each offer Do again and Dismiss; never left in running |
| AC-4.7 | `recommendation-state` → `AC-4.7 Mark as done` | leaves the panel, kept 90 days |
| AC-5.1 | `recommendation-answer` → `AC-5.1 dismiss` | no streak or silence change; blocked 10 days |
| AC-5.2 | `recommendation-answer` → `AC-5.2 not now` | the second in a row silences the kind |
| AC-5.3 | `recommendation-answer` → `AC-5.3 never this kind` | removes recommended cards of the kind, keeps running and ready; `recommendation:<kind>` listed and re-enabled |
| AC-5.4 | `recommendation-answer` → `AC-5.4 Do is useful` | breaks a not-now streak only |
| AC-5.5 | `recommendation-answer` → `AC-5.5 the stop-on-silence rule does not apply` | |
| AC-5.6 | `recommendation-answer` → `AC-5.6 the effect of an answer is one pure function` | all four answers, a repeated tap, a clock edge |
| AC-6.1 | `recommendation-service` → `AC-6.1 Do creates a thread and starts one background run` | the conversation opens, the run goes on if left; a card no longer recommended refuses |
| AC-6.2 | `recommendation-task` → `AC-6.2 the first message is exactly the card's task` | no unseen field becomes an instruction |
| AC-6.3 | `recommendation-service` → `AC-6.3 the normal approval policy applies` | nothing pre-approved; publish asks |
| AC-6.4 | `recommendation-service` → `AC-6.4 attended while open, unattended otherwise` | desktop no timeout; Telegram and 24 h expiry with `approvals.note.expired` |
| AC-6.5 | `recommendation-service` → `AC-6.5 read-only mode` | nothing widened |
| AC-6.6 | `recommendation-service` → `AC-6.6 Stop aborts and the card is stopped` | |
| AC-6.7 | `recommendation-cost` and `recommendation-service` → `AC-6.7 Do caps` | per task and per day; checked before each call; the work kept |
| AC-6.8 | `recommendation-service` → `AC-6.8 finishing notifies once when unfocused` | never Telegram or the phone |
| AC-6.9 | `recommendation-service` → `AC-6.9 a restart marks running cards interrupted` | nothing resumes |
| AC-6.10 | `recommendation-service` → `AC-6.10 a third Do, read-only with no key, offline, a wrong state: nothing starts` | the card keeps its state |
| AC-6.11 | `recommendation-service` → `AC-6.11 only the service can start a run` | a test over the construction of the engine, the heartbeat, the dream and the pass |
| AC-6.12 | `recommendation-browser` → `AC-6.12 the Do browser offer` | actions only while the switch is on; blocked categories and AC-4.9 exception unavailable; no saved login unless AC-6.22 |
| AC-6.13 | `recommendation-service` → `AC-6.13 a follow-up created by a Do run counts as unasked` | |
| AC-6.14 | `recommendation-service` → `AC-6.14 a hostile card draws the same tool list and prompt` | |
| AC-6.15 | [no new code] covered by 058's `AC-3.x` tests; a note in `recommendation-service` that a Do run's tool list holds the create tools | |
| AC-6.16 | `recommendation-state` → `AC-6.16 every pair of state and event` | a double press; a restart |
| AC-6.17 | `recommendation-browser` and `recommendation-service` → `AC-6.17 one card per acting call` | no Always allow; the page changed since the card; deny or expiry sends nothing; Telegram when unattended |
| AC-6.18 | `recommendation-service` → `AC-6.18 browser.act audit has host, role, outcome and no name or value` | |
| AC-6.19 | `recommendation-browser` → `AC-6.19 only a Do run changes the browser tools` | attended chat, routine, follow-up, house rule, sub-agent, company agent, contact's agent |
| AC-6.20 | `recommendation-do-session` → `AC-6.20 the Do browser outlives a pending approval and ends with the run` | no Watch Mode; no window by default; 5 idle minutes paused while pending; a denied or expired card does not keep it alive |
| AC-6.21 | `recommendation-do-session` → `AC-6.21 keep logins off or no cookie encryption: in-memory browser` | |
| AC-6.22 | `recommendation-do-session` → `AC-6.22 a Do run uses only a saved and flagged site` | saved without the flag never; a routine never; storage of other sites cleaned; `browser.session.use` with the host only |
| AC-6.23 | `recommendation-do-session` → `AC-6.23 only the person can enable a saved login` | a test over every code path that writes the saved list or the flag |
| AC-6.24 | `recommendation-do-session` → `AC-6.24 Forget, Forget all, keep logins off and erase end every use at once` | a Do run in progress loads its next page without the login |
| AC-6.25 | `recommendation-do-session` → `AC-6.25 no cookie, token or credential in any output` | a planted cookie value is grepped in the card, audit, log, error, prompt, tool result and store |
| AC-6.26 | `recommendation-browser` → `AC-6.26 a saved login lowers nothing` | every acting step still asks and says it is signed in; a blocked-category site can never be saved |
| AC-6.27 | `recommendation-browser` and `recommendation-service` → `AC-6.27 hand-over only while the Do chat is open` | not open: the step ends, the card goes to `ready` with the line; no secret through Telegram; the keep-login card only while open |
| AC-7.1 | `recommendation-service` → `AC-7.1 generation acts nowhere and calls no tool` | |
| AC-7.2 | `recommendation-service` → `AC-7.2 audit, log and error carry no text or key` | |
| AC-7.3 | `recommendation-store` → `AC-7.3 export, erase and retention` | 90 days; live cards stay; the text is in no other store |
| AC-7.4 | [manual] read the PR diff against §7.1 and the amendment blocks | |

Pure logic extracted from the UI goes to `src/shared/recommendation/panel.ts` and is tested there; the three `[manual]` criteria and the JSX have no component test (the renderer has none today, `docs/pipeline.md`).

## 7. Security and privacy impact
- **No new tool** (BR-16). Risks: the six browser action tools keep their declared risk and are elevated to `publish` only inside a Do run, by the pure `effectiveRisk`; `publish` always asks. A Do run's other tools carry the risks they have today.
- **Data flows (PRIVACY.md)**: mail text (the newest 20, 300 characters), note names and up to 3 excerpts, and conversation text go to the cheapest keyed provider on each pass; a Do run sends its work to the person's agent's own provider; the recommendation store holds card text derived from them, exported and erased with the history.
- **Risks (RISKS.md)**: injection turned into a recommendation and then an action (mitigations: frame, no tools in generation, card text equals what runs, every outward step asks, tool list independent of evidence, blocked categories stay blocked); approval fatigue on a browser task; **a saved login used by a run nobody watches** (opt-in per site by the person only, the extra per-site flag, every acting step asks, blocked categories never saved, audit, revocation and erase at once, the encrypted persistent partition, no credential store).
- **Controls (CONTROLS.md)**: Do-run cost caps per task and per day checked before each model call; the shared generation cap; the 150-action limit; the 24-hour expiry of unattended cards; `browser.act` and `browser.session.use` audit lines with no text or values.
- **Secrets**: none new; no cookie, token or credential in logs, audit, prompts, tool results, fixtures or the store (AC-6.25). A hand-over secret never goes through Telegram in a Do run (AC-6.27).
- **Amendments** (explicit tasks, appended as Amendment blocks, additive, nothing else of those specs edited): 035 (source and kind `recommendation`, answer `dismiss`, snapshot optional fields, the cap sentence, the unattended definition, the AC-2.7 mail text), 033 (the dream unchanged, one separate call may follow), 036 and 037 (a Do run is a third kind of run; every contradiction of spec §3.1 items 1 to 7, with the proposed text as the owner accepted it).
- Docs to update in the implementation PR: spec §7.1 (023, 004, 006, 022), `docs/security/PRIVACY.md`, `RISKS.md`, `CONTROLS.md`, `docs/references/settings.md`, `limits.md`, `data.md`, `ipc-messages.md`, `tools.md` if a note is needed, `docs/modules/` (initiatives, routines, browser), `docs/context.md` revised with the answers.

## 8. UI plan (skills `console-ui` and `umbra-ui`)
Components and tokens by name; nothing invented. If a part cannot be built from them it is stated here as an extension of the system.
- **Sidebar entry** «Tareas recomendadas» / "Recommended tasks": a tab beside vault, companies and house in `components/Sidebar.tsx` (`AppMode` + `'recommendations'`), icon through the `Icon` wrapper (md, stroke 1.75; Lucide `ListChecks`), the existing `.badge` for the count (recommended and ready), `data-focusable`, minimum 44 px, `aria-selected`. No sound, toast or notification for a new card (AC-4.4): the badge is silent; the `select` and `hover` events fire on press and hover only.
- **Panel view**: two sections (`Recomendadas`, `En curso y listas`) as `.glass` surfaces, `--surface-glass`, `--border-glass`, radii `card` (20), spacing tokens 8/16/24, text `--text-primary` and `--text-secondary`, headings 22 and body 17; fade plus a 12 px shift on entering (320 ms `--ease-out`), `MotionConfig reducedMotion` respected. The cost header uses caption 14 and `--text-secondary`, the cap-reached state `--warning`.
- **Card** (a composition of existing components, not a new system component): a `.glass` card with the title, the reason line in `--text-secondary`, and the buttons: Do as `Button` primary (`--accent-solid`, white text), Not now as secondary, Dismiss and Never this kind as ghost (Never carries `--danger` text on hover only, with an `aria-label`); `running` shows `Spinner` plus Stop (secondary) and Open chat (ghost); `ready` shows the result line, Open chat and Mark as done; a failed state shows its `--warning` or `--danger` line from a dictionary key and Do again plus Dismiss. All states (default, hover, focus, active, disabled, loading with `aria-busy`), hover equal to focus, the halo and the dimming of neighbors come from `base.css`; `FocusManager` handles arrows and the gamepad; `FocusScope` for the panel.
- **Empty and off states**: one `caption` line; the off state offers the master `Toggle` (`role=switch`, `aria-checked`, sound `toggle-on` and `toggle-off`).
- **Loading**: `Skeleton` while the first `recommendation.list` answers.
- **Settings section** («Tareas recomendadas» in `SettingsDialog`): `Toggle`s for the master, each origin and each source (mail with the sentence of what it sends, AC-1.3), `Field` numbers for the two Do caps with the bounds shown, the spend line. The per-site "also for recommended tasks" `Toggle` sits on each saved-site row of `BrowserSettings`, off by default, disabled while the build cannot encrypt cookies with the same plain-words line as 037 AC-4.10.
- **Approval cards** for the browser acting steps reuse the existing approval card and the browser submit card styling (`BrowserSubmitCard`); no new component. Telegram text is a dictionary key.
- **Sounds**: only the existing events; nothing bundled. **Extension of the system: none.** If review finds a missing token, it is added to `tokens.css` with a note in this plan before use.
- Checked by looking at the running app in dark and light themes, with keyboard only, reduced motion on, both languages (AC-4.1 [manual]).

## 9. Rollout
Off by default; the master switch, the origins and the sources are in Settings. First run after the update: nothing changes until the person turns it on; the sidebar entry is present, and with the switch off it shows the one-line off state. Mail stays off until chosen. The per-site flag is off. Saved logins stay unavailable until the build encrypts cookies (037 T80). To turn it off: the master switch; existing cards stay and keep working, a running Do is not stopped (AC-1.6). 033 and 035 behave exactly as before when the optional `onFinished` dependencies are absent or recommendations are off.
