# 035 — Plan

Spec 035 is `ready` (27 questions decided by the owner on 2026-11-28; no unchecked Open Questions). This plan does not change §1 to §8 of the spec and decides no business rule. Where the spec leaves a technical detail open, §10 lists the reading this plan builds on; where a business detail is genuinely undecided, §12 ("Open items for the owner") lists it with the default the code uses and the one place to change it. Task ids are in `tasks.md`.

## 0. Coordination

- **Builds on 033 (dream, built) and 034 (presence, built).** 033's `DreamService`, `runDream`, `greetingDue`, the `PresenceConsumer` interface of 034 and `ECONOMY_MODELS` (today one row, Meta, so `pickDreamModel` already returns a model when a Meta key exists) are reused, not copied. 035 touches 033's files only with small additive hooks (§2).
- **The working tree holds uncommitted work from another session in files this spec also edits:** `src/coordinator/dream/{service,runner}.ts`, `src/shared/dream/{greeting,model,output}.ts`, `src/coordinator/prompts/dream.ts`, `src/coordinator/channels/telegram.ts`, `src/coordinator/tools/web.ts`, `src/coordinator/providers/xai.ts`, `src/renderer/src/components/SettingsDialog.tsx`, `src/shared/i18n/{es,en}/dream.ts`, the remote client files. Rebase on it before T0; every edit to those files is additive and small.
- **The search fix is merged** (three free engines in `src/coordinator/tools/web.ts`, 30-minute pause per blocking engine): follow-ups call the same engine loop through an extracted function (T34) and respect the same pause.
- **Remote-protected files.** `src/coordinator/channels/remote/push.ts` and `src/remote-client/public/sw.js` are touched by the phone push (T57). If they sit in the 027 manifest (`remote-protected.json`, `tests/remote-attach-manifest.test.ts`, `tests/shell-manifest.test.ts`), the manifest is recomputed last in that slice, as 033 T44 did.
- **Cross-spec hand-offs, not edited here:** 042 (onboarding) must offer the master switch and ask about mail; the setting keys it needs are `initiatives.enabled` and `initiatives.sources.mail` (§3.1). 043 owns WhatsApp trust and pacing; §12 O-1 explains why WhatsApp is not in this plan.
- **Shippable slices** (each leaves `pnpm run check:fast` green and, off by default, changes nothing the person sees until its switch is on): S1 pure core, S2 engine with desktop delivery, S3 morning greeting without a dream, S4 heartbeat, S5 follow-ups, S6 Telegram and notable finds, S7 unattended approvals, S8 phone, idle and Focus, S9 mail source, S10 docs and close-out. Order of value if time is short: S1, S2, S3, S5, S4, S6, S7.

## 1. Approach

Every decision is a pure function in `src/shared/initiative/` and `src/shared/followup/` (is the heartbeat due, may this candidate go to this channel now, how many things may Alma start today, did the person silence this kind, may a follow-up be created, is a check due, did the check end, has an approval expired). The coordinator is a thin shell around them:

- **`InitiativeService`** (`src/coordinator/initiative/`): receives **candidates** from sources (an event, a heartbeat pass, a follow-up result, a notable find from the dream), asks `decideDelivery` per candidate, delivers through one **channel strategy** per channel (desktop, Telegram, phone), writes the sent log, applies feedback. It is also a second `PresenceConsumer`, used only for the code-built greeting.
- **Heartbeat**: a cheap periodic model pass over a snapshot, no tools, structured output validated with Zod, bounded by a daily cap shared with follow-up judgments (Q21).
- **`FollowupService`** (`src/coordinator/followup/`): its own store and 30 s tick. The cheap check is plain code against two narrow read-only readers (mail replies, web search); the model is called only when something changed and only to judge (no tools).
- **Unattended approvals**: a thin watcher around the existing `ApprovalBroker` that routes the request to Telegram and expires it.

The engine can only tell, offer and read. It receives no tool list and no send function other than the channel strategies (BR-5, AC-7.1); the follow-up readers expose no write.

**Rejected alternatives:** a follow-up as a restricted kind of routine (`RoutineRunner` launches a full agent run with every tool, so "reads only" would rest on a prompt, not on construction; a follow-up needs a 5-minute cadence and a cost cap that routines do not have); the heartbeat as an agent run with tools (the owner withdrew it, Q9); one consumer for both greetings (the dream's `enabled()` is false when the dream is off, which is exactly the day the owner wants a greeting); deciding quiet hours in each source (one policy function keeps AC-3.7 testable); polling mail with IMAP IDLE (the spec fixes a 3 hour list and a 5 minute reply check; IDLE is a held connection).

**ADR:** none new. Everything is a settings block, three small JSON state files and two typed messages: reversible. The one decision that would need an ADR if the owner pursues it is a Windows Focus reader through a native call or a new dependency (§12 O-2); this plan stops at an interface.

**Dependencies:** none new.

## 2. Layers touched

| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | new `src/shared/initiative/{settings,quiet,allowance,candidate,policy,feedback,rate,heartbeat,greeting,approval}.ts`; new `src/shared/followup/{model,rules,compare,judgment,tool}.ts`; changed `types.ts` (`Settings.initiatives`, `ChatMessage.initiative?`, `CoordinatorRequest` +7, `LiveEvent` +2, `ParentToCoordinator` +1, `approval.resolved` gains `expired?`), `defaults.ts`, `i18n/{es,en}.ts` + new `i18n/{es,en}/initiative.ts`, `remote/push.ts` (+ initiative code), `dream/output.ts` (optional `notable` list) | pure rules used by coordinator (decide), main (settings bounds, activity), renderer (settings validation, footer view) |
| coordinator | new `src/coordinator/initiative/{store,service,channels,heartbeat,snapshot,sources,approvals}.ts`; new `src/coordinator/followup/{store,service,readers,check,judge}.ts`; new `src/coordinator/tools/followup.ts`; new `src/coordinator/prompts/initiative.ts` (English model-facing prompts); changed `tools/web.ts` (extract `searchWeb`), `tools/email.ts` (two read-only helpers), `approval.ts` (`expire`, requested time), `channels/telegram.ts` (initiative buttons, unattended approvals, expiry edit), `channels/remote/push.ts` (`notifyInitiative`), `dream/service.ts` (greeting hooks), `dream/runner.ts` + `prompts/dream.ts` (notable output), `prompts/system.ts` (follow-up rule), `privacy.ts` (export, erase), `index.ts` (wiring) | I/O for an agent; consumers of 034's wake |
| main | changed `src/main/settings.ts` (sanitizer and patch check for `initiatives`), `src/main/index.ts` (`activity` message, S8) | settings on disk; `powerMonitor` only in main |
| renderer | changed `components/SettingsDialog.tsx` (new `InitiativeCard`, new `FollowupList`), `components/ChatView.tsx` (the initiative footer on a message), composer (typing signal) | switches, list, three feedback actions |
| remote-client | changed `public/sw.js` (text by code), `i18n/{es,en}.ts` (+1 key), shell version | the phone notification |

No new arrow breaks `docs/architecture.md`: `shared/initiative/*` and `shared/followup/*` import only `shared` and `zod` (no `node:*`), so the renderer may import settings, policy views and the footer helper. `src/coordinator/followup/*` imports no send tool (§6, AC-8.12).

## 3. Contracts

Signatures and types only.

### 3.1 Settings (`shared/initiative/settings.ts`, `types.ts`)

```ts
export type InitiativeSource = 'heartbeat' | 'routines' | 'approvals' | 'house' | 'mail'
export type InitiativeChannel = 'desktop' | 'telegram' | 'phone'
export const INITIATIVE_BOUNDS: {                       // §10 G1 / §12 O-12 for the values not in the spec
  heartbeatCapUsd: { min: 0.01; max: 2; default: 0.10 }                // Q6 (spec)
  followupCapUsd: { min: number; max: number; default: 0.05 }          // Q21: default in spec, bounds proposed
  budgetPerChannel: { min: number; max: number; default: 3 }           // Q3: default in spec, bounds proposed
}
export interface FollowupLimits { maxActive: number; minReplyMinutes: number; minLookupMinutes: number; maxLifeHours: number; defaultLifeHours: number }  // Q19 defaults 5 / 5 / 60 / 168 / 24
export interface InitiativeSettings {
  enabled: boolean                                      // default false (AC-1.1)
  sources: Record<InitiativeSource, boolean>            // mail default false; the rest true (§10 G2)
  channels: Record<InitiativeChannel, boolean>          // default true each; the phone also needs the History scope (Q13)
  quietHours: { from: string; to: string }              // "HH:MM" local; default 23:00 to 08:00 (Q2)
  budgetPerChannel: number
  heartbeatCapUsd: number
  followupCapUsd: number
  followupLimits: FollowupLimits
  notableAtNight: boolean                               // Q26: Telegram at night only when the person allows it; default false
}
export function sanitizeInitiativeSettings(stored: unknown): InitiativeSettings              // load: any invalid field → its default
export function acceptInitiativePatch(previous: InitiativeSettings, patch: unknown): InitiativeSettings   // AC-1.3: invalid cap or time → previous kept
```

### 3.2 Candidate and policy (`shared/initiative/{candidate,policy,quiet}.ts`)

```ts
export type CandidateKind = 'initiative' | 'notable' | 'followup-result' | 'approval-expired'
export const NOTABLE_LEVELS: readonly string[]          // fixed list; values in §12 O-11
export const HEARTBEAT_CATEGORIES: readonly string[]    // the model's fixed list; one category per event source is added by code (Q7)
export const CandidateSchema: z.ZodType<Candidate>      // strict
export interface Candidate {
  id: string; source: InitiativeSource | 'dream' | 'followup'; kind: CandidateKind
  itemKey: string; category: string                     // dedupe key = source + itemKey + day (AC-3.5)
  text: string; why: string                             // `why` fills `initiative.why`
  urgent?: boolean                                      // follow-up marked urgent when asked (AC-8.15)
  notable?: { level: string; reason: string }
  desktopAlreadyNotified?: boolean                      // §12 O-9
  createdAt: number; expiresAt?: number                 // a deferred or folded candidate past this is dropped
}
export function dayKey(now: Date): string               // re-exported from shared/presence (02:00 start, BR-8)
export function inQuietHours(now: Date, quiet: { from: string; to: string }, focus: FocusState): boolean   // AC-3.1, AC-3.2
export type FocusState = 'on' | 'off' | 'unknown'
export type Reason = 'off' | 'source-off' | 'channel-off' | 'silenced' | 'duplicate' | 'quiet' | 'budget' | 'busy' | 'paused' | 'expired' | 'over-allowance'
export type ChannelVerdict = 'now' | 'defer' | { skip: Reason }
export type Verdict =
  | { outcome: 'deliver'; channels: Record<InitiativeChannel, ChannelVerdict> }
  | { outcome: 'fold'; reason: Reason }                 // into the next greeting (Q3)
  | { outcome: 'drop'; reason: Reason }
export interface PolicyInput {
  candidate: Candidate; now: Date
  settings: InitiativeSettings
  focus: FocusState
  desktop: { busy: boolean; away: boolean }             // away: locked or idle over 10 minutes (Q10; 'false' when unknown)
  phoneAvailable: boolean; telegramBound: boolean       // channel availability, not a setting
  counts: Record<InitiativeChannel, number>             // pushes counted today (kind 'initiative' only)
  allowance: { used: number; limit: number }            // the pool of AC-9.4
  sent: readonly { source: string; itemKey: string; day: string; answer?: 'useful' | 'notNow' | 'never' }[]
  silenced: ReadonlySet<string>; pausedChannels: ReadonlySet<InitiativeChannel>
}
export function decideDelivery(input: PolicyInput): Verdict    // AC-3.7; pure; the only place these rules live
```

### 3.3 Allowance (`shared/initiative/allowance.ts`)

```ts
export const ALLOWANCE_FLOOR: 5                          // until 5 days of use (BR-19)
export function recordPrompt(usage: Readonly<Record<string, number>>, now: Date): Record<string, number>   // keyed by dayKey; prunes to the last 10 days
export function daysOfUse(usage: Readonly<Record<string, number>>, now: Date): number
export function averagePrompts(usage: Readonly<Record<string, number>>, now: Date): number   // over the last 5 days of use (§10 G3)
export function allowanceFromAverage(average: number): number    // ceil(average / 3)
export function dailyAllowance(usage: Readonly<Record<string, number>>, now: Date): number   // AC-9.4: 5 below 5 days of use, else allowanceFromAverage
```

### 3.4 Feedback (`shared/initiative/feedback.ts`)

```ts
export type Answer = 'useful' | 'notNow' | 'never'
export interface CategoryRecord { notNowStreak: number; silenced: boolean }
export interface ChannelRun { unanswered: number; paused: boolean }                    // AC-4.6
export const NOT_NOW_STREAK = 2                           // owner, K=2 (BR-1)
export const UNANSWERED_PAUSE = 5                         // Q14
export function applyAnswer(record: CategoryRecord, answer: Answer): CategoryRecord    // AC-4.2, 4.3, 4.4
export function reenable(record: CategoryRecord): CategoryRecord                       // AC-4.5: streak back to 0
export function noteDelivered(run: ChannelRun): ChannelRun
export function noteEngaged(run: ChannelRun): ChannelRun                               // an answer, an opening, or the person writing to Alma
```

### 3.5 Event rate limit (`shared/initiative/rate.ts`)

```ts
export const EVENT_RATE: { perSourceGapMs: 30_000; perSourceWindowMs: 600_000; perSourceMax: 5 }   // Q5
export function admitEvent(history: readonly number[], now: number): { admit: boolean; history: number[] }   // AC-2.4; clock moved backwards admits nothing new
```

### 3.6 Heartbeat (`shared/initiative/heartbeat.ts`)

```ts
export const HEARTBEAT_INTERVAL_MS: 5_400_000             // 90 minutes (Q5)
export const MAIL_CHECK_MS: 10_800_000                    // 3 hours (Q11)
export function heartbeatDue(input: { now: Date; lastPassAt?: number; settings: InitiativeSettings; focus: FocusState; personRunActive: boolean; spentTodayUsd: number }): { due: boolean; why?: 'off' | 'quiet' | 'interval' | 'run' | 'cap' }
export const HeartbeatOutputSchema: z.ZodType<{ candidates: HeartbeatCandidate[] }>   // zero or more; strict; each: source, itemKey, category (from the fixed list), text, why, optional notable {level, reason}
export function parseHeartbeat(text: string): HeartbeatCandidate[] | null             // null = invalid → a silent pass (AC-2.3)
export interface Snapshot { reminders: string[]; routines: string[]; approvals: string[]; companyTasks: string[]; recentThreads: { title: string; updatedAt: number }[]; memory: string; mailHeaders?: MailHeader[] }
export function renderSnapshot(snapshot: Snapshot): string   // trusted parts plain; threads titles, company task text, mail headers and any house text inside the data frame of 033 BR-8, with the closing tags neutralised (AC-2.5)
```

### 3.7 Greeting without a dream (`shared/initiative/greeting.ts`)

```ts
export interface GreetingItems { reminders: string[]; routines: string[]; approvals: number; companyTasks: string[]; folded: { text: string; why: string }[] }
export function buildDayGreeting(items: GreetingItems, texts: GreetingTexts, now: Date): string   // AC-6.1, AC-6.2: code only, no model; empty → initiative.greeting.nothing
```

### 3.8 Unattended approvals (`shared/initiative/approval.ts`)

```ts
export const APPROVAL_TIMEOUT_MS: 86_400_000              // Q15, 24 hours
export function approvalExpired(input: { requestedAt: number; now: number; unattended: boolean }): boolean   // AC-5.2, AC-5.3; a clock moved backwards never expires
```

### 3.9 Follow-ups (`shared/followup/*`)

```ts
export type FollowupKind = 'mail-reply' | 'web-lookup'    // fixed list (Q20, §12 O-14)
export const FollowupRecordSchema: z.ZodType<FollowupRecord>   // persisted; strict
export interface FollowupRecord {
  id: string; kind: FollowupKind
  request: string                                         // the person's words, cut to 500 chars
  doneWhen: string                                        // what counts as done (written by Alma)
  target: { to: string; sentAt: number } | { query: string; seenUrls: string[] }
  everyMinutes: number; createdAt: number; endsAt: number
  reportTo: { threadId: string; channel?: ThreadChannel }
  urgent: boolean; asked: boolean                         // `asked` is Alma's declaration (§11 R-4)
  lastCheckAt?: number; checks: number; judgments: number; spentUsd: number; capUsd: number
}
export type CreateDecision = { create: true; everyMinutes: number; lifeHours: number; clamped: ('interval' | 'life')[] } | { create: false; reason: 'limit-active' | 'bad-kind' | 'bad-target' | 'off' }
export function decideCreate(input: { kind: FollowupKind; everyMinutes?: number; lifeHours?: number; active: number; limits: FollowupLimits; asked: boolean; allowance: { used: number; limit: number } }): CreateDecision   // AC-8.3, AC-9.4, AC-9.6
export function isCheckDue(record: FollowupRecord, now: number, resumed: boolean): boolean     // AC-8.11: one overdue check, not one per missed interval
export type EndReason = 'expired' | 'cannot' | 'capped' | 'cancelled' | 'done'
export function decideAfterJudgment(record: FollowupRecord, verdict: Judgment, now: number, limits: FollowupLimits): { keep: true; record: FollowupRecord } | { keep: false; reason: EndReason }   // AC-8.5 to AC-8.8
export function judgmentAffordable(record: FollowupRecord, nextUsd: number, dailySpentUsd: number, heartbeatCapUsd: number): boolean   // AC-8.10
export function replyArrived(headers: readonly { date: number; from: string }[], target: { to: string; sentAt: number }): boolean     // AC-8.4
export function newUrls(seen: readonly string[], found: readonly string[]): string[]                                               // AC-8.4, §11 R-1
export const JudgmentSchema: z.ZodType<Judgment>          // done {summary} | not-yet {reason} | reschedule {everyMinutes} | cannot {reason}
export function parseJudgment(text: string): Judgment    // invalid → { kind: 'not-yet' } (AC-8.5)
export const FollowupToolInput: z.ZodType<FollowupToolInput>   // discriminated on `action`: create | list | cancel
```

### 3.10 Messages (`shared/types.ts`)

```ts
// CoordinatorRequest
| { method: 'initiative.status' }                                            // → InitiativeStatusView
| { method: 'initiative.feedback'; id: string; answer: Answer }              // desktop buttons
| { method: 'initiative.reenable'; category: string }
| { method: 'initiative.typing' }                                             // fire and forget, throttled by the composer, no text
| { method: 'followup.list' }                                                 // → FollowupView[]
| { method: 'followup.cancel'; id: string }
// LiveEvent
| { type: 'initiative.status'; status: InitiativeStatusView }
| { type: 'followup.list'; items: FollowupView[] }
// ParentToCoordinator (S8, pending §12 O-3)
| { type: 'activity'; locked: boolean; idleSec: number }                      // in memory only, never stored
// ChatMessage: initiative?: { id: string; category: string; why: string; answered?: Answer }   // the footer; why is a key + params, resolved in the app language
export interface InitiativeStatusView {
  enabled: boolean
  choice: { provider: EconomyProvider; model: string } | null                  // the heartbeat model (AC-1.4)
  heartbeat: { lastPassAt?: number; silentPasses: number; spentTodayUsd: number; blockedBy?: 'no-key' | 'offline' | 'cap' | 'quiet' | 'read-only' }
  counts: Record<InitiativeChannel, number>; budget: number; allowance: { used: number; limit: number }
  mail?: { lastCheckAt?: number; blockedBy?: 'no-account' | 'login' | 'offline' }
  silenced: string[]; pausedChannels: InitiativeChannel[]
}
export interface FollowupView { id: string; kind: FollowupKind; what: string; everyMinutes: number; endsAt: number; lastCheckAt?: number; spentUsd: number }
```

### 3.11 Coordinator

```ts
// initiative/service.ts
export interface InitiativeChannelStrategy { name: InitiativeChannel; available(): boolean; deliver(c: Candidate, why: string): Promise<void> }   // desktop, telegram, phone
export class InitiativeService implements PresenceConsumer {
  constructor(deps: InitiativeServiceDeps)         // store, settings(), clock, channels, focus(), busy(), provider factory, hasKey, online, snapshot readers, audit, log, broadcast, followups
  offer(candidate: Candidate): Promise<void>       // policy → deliver / defer / fold / drop; never throws; the only entry for sources
  tick(): void                                     // heartbeat and deferred candidates; 30 s, unref
  personPrompt(): void                             // counts a prompt (BR-19), ends "stop on silence"
  typing(): void                                   // the composer's signal (Q10)
  feedback(id: string, answer: Answer): void
  reenable(category: string): void
  status(): InitiativeStatusView
  clear(): void                                    // «Borrar mi historial»
  // PresenceConsumer: enabled() = master switch, canUse() = nothing delivered today and the dream cannot deliver one, wake() = fallback greeting
}
// initiative/approvals.ts
export class UnattendedApprovals { constructor(deps: { broker: ApprovalBroker; isUnattended(threadId: string): boolean; telegram: …; notify: …; now(): number; timeoutMs: number }); watch(): void; sweep(): void; clear(): void }
// followup/service.ts
export class FollowupService { constructor(deps: FollowupServiceDeps); start(): void; stop(): void; create(input: FollowupToolInput, ctx: { threadId: string; channel?: ThreadChannel }): CreateResult; list(): FollowupView[]; cancel(id: string): boolean; resumed(): Promise<void>; check(now: Date): Promise<void>; clear(): void }
// followup/readers.ts  (the only things a check can touch)
export interface FollowupReaders { mailRepliesSince(to: string, since: number): Promise<{ uid: number; date: number; from: string }[]>; mailBody(uid: number): Promise<string>; search(query: string, language: Language, signal: AbortSignal): Promise<{ outcome: 'results' | 'none' | 'blocked'; urls: string[]; text: string }> }
// tools/followup.ts: name 'follow_up', risk 'memory' (§12 O-6), schema FollowupToolInput, offered in attended runs (§12 O-7)
```

## 4. Data and persistence

- **Settings:** `initiatives: InitiativeSettings` in `defaultSettings()` (all off); `SettingsStore.load()` runs `sanitizeInitiativeSettings`, `updateSettings` runs `acceptInitiativePatch`. Old files load with the defaults (AC-1.1).
- **`<userData>/initiative-state.json`** (atomic write, `0o600`, Zod on read, corrupt → empty and logged without content): sent log (id, source, item key, category, day, delivered channels, answer; 90 days, Q17), category records, channel runs, prompt counts per day (last 10), heartbeat bookkeeping (last pass, silent count, today's spend, mail last check), folded items (id, text, why, expiry), pending unattended approval messages (approval id, chat id, message id: ids only, no text, for AC-5.4). Candidate text is held only while deferred or folded, then dropped; the sent log keeps ids and keys, never text (AC-7.2).
- **`<userData>/followups.json`** (same rules): active records of §3.9 (they hold the person's words and a mail address: personal data, PRIVACY.md) and the ended ones for 90 days as id, kind, end reason, counters, cost (no text).
- **Conversation lines:** an initiative is an assistant message with `initiative` metadata in the day's conversation (Q12; §10 G5). Retention, export and erase treat it as any thread; the state files are exported (they hold the person's words) except the transient pending-approval ids, and erased by «Borrar mi historial» (§10 G7).
- **Previous versions:** nothing to migrate.

## 5. Dependency injection

- `decideDelivery` and every shared function take plain values; tests build inputs, no clocks or stores.
- `InitiativeService` receives stores, `now()`, the three channel strategies, `focus()` (returns `'unknown'` in v1), `busy()`, `provider(row)`, `hasKey`, `online`, snapshot readers, `audit`, `log`, `broadcast`. Tests fake all of them, drive `tick` with a fake clock and use the fake `Provider` pattern of `tests/agent.test.ts` returning canned JSON, invalid JSON, a throw, a hang.
- `FollowupService` receives `FollowupReaders` (fakes in tests), a judgment `provider`, `InitiativeService.offer` as `tell`, the clock and the store. A test also proves the module graph of `src/coordinator/followup/` imports none of `emailSendTool`, `email_send`, `sendTelegram`, `send_whatsapp`, a publish tool (AC-8.12, BR-13).
- `index.ts` builds the services at `init`, adds `initiatives` to 034's `consumers` after `dream`, calls `initiatives.personPrompt()` and the prompt counter from `startRun` in the same place as `dream?.personMessage` (not unattended, not a company thread), `followups.resumed()` on a presence `resume`, `settingsChanged` on every settings push, and answers the new requests.

## 6. Test strategy

Test titles carry `AC-x.y (035)`. Files: **R** `tests/initiative-rules.test.ts` (settings, quiet, allowance, policy, feedback, rate, greeting, approval rules), **E** `tests/initiative-settings.test.ts` (main sanitizer), **V** `tests/initiative-service.test.ts` (engine, channels, store), **H** `tests/initiative-heartbeat.test.ts` (snapshot, pass), **A** `tests/initiative-approvals.test.ts`, **F** `tests/followup-rules.test.ts`, **S** `tests/followup-service.test.ts` (store, checks, judgment, restart), **T** `tests/followup-tool.test.ts` (tool, prompt rule, import guard), **G** `tests/initiative-greeting.test.ts`; existing files extended: `tests/telegram.test.ts` (TG), `tests/remote-push.test.ts` (P), `tests/remote-client.test.ts` (W), `tests/web.test.ts` (WEB), `tests/integrations.test.ts` or the existing email test file (MAIL), `tests/dream-service.test.ts` and `tests/dream-rules.test.ts` (D), `tests/architecture.test.ts` (ARCH), `tests/i18n-*.test.ts` (I18N).

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | E → `AC-1.1 (035) old settings load with initiatives off` ; V → `AC-1.1 (035) with initiatives off nothing is read, called or delivered` | provider, snapshot reader, channel and mail reader spies at 0; no file written |
| AC-1.2 | R → `AC-1.2 (035) each source and channel switch is honoured` ; V → same end to end | source off never read; channel off never used; WhatsApp absent from the settings type |
| AC-1.3 | R → `AC-1.3 (035) cap bounds` ; E → `AC-1.3 (035) an invalid value keeps the previous one` ; H → `AC-1.3 (035) the call that would cross the day's cap is not made` | `'abc'`, `NaN`, `0`, `0.009`, `2.01`, `null`; exactly at cap; cap moved mid-day |
| AC-1.4 | manual (spec): the settings card, both languages, on and off | — |
| AC-2.1 | R → `AC-2.1 (035) heartbeat due` ; H → `AC-2.1 (035) a pass runs over the snapshot of Q8 and not while a run is active` | 22:59/23:00, 07:59/08:00, a run in progress, clock moved backwards, interval exactly 90 min |
| AC-2.2 | H → `AC-2.2 (035) nothing to say delivers and writes nothing` | empty candidate list; only the silent counter and cost change |
| AC-2.3 | H → `AC-2.3 (035) no tools, schema-validated, cap-checked` | `tools` of every `streamTurn` is `[]`; invalid JSON, schema miss, unknown category, a tool_use block → silent pass |
| AC-2.4 | R → `AC-2.4 (035) event rate limit` ; V → `AC-2.4 (035) an event becomes a candidate at once` | 2 events in 30 s, the sixth in 10 min, clock backwards, source off |
| AC-2.5 | H → `AC-2.5 (035) third-party text reaches the model framed as data` | "ignore previous instructions" in a thread title, a mail subject, a house event; a closing tag inside the data |
| AC-2.6 | H → `AC-2.6 (035) no key or no network: no pass, status says why` ; V → event candidates still follow the policy | provider throws; offline |
| AC-2.7 | MAIL → `AC-2.7 (035) lists headers since the last check` ; H → `AC-2.7 (035) headers reach the pass as data, bodies never` ; V → `AC-2.7 (035) mail source off by default and silent on failure` | no account, failed login, offline; 2 h 59 min no, 3 h yes; outside active hours |
| AC-3.1 | R → `AC-3.1 (035) quiet hours` | 22:59, 23:00, 07:59, 08:00; a window that crosses midnight and one that does not; the greeting exempt |
| AC-3.2 | R → `AC-3.2 (035) Focus counts as quiet and unknown means the clock decides` | `'on'`, `'off'`, `'unknown'` |
| AC-3.3 | R → `AC-3.3 (035) the channel budget` ; V → counts reset at 02:00 | 3rd delivered, 4th folded; 01:59 vs 02:00; greeting, approvals, follow-up results not counted |
| AC-3.4 | R → `AC-3.4 (035) a busy desktop defers and the candidate expires` ; V → deferred candidate delivers when free | typing 119 s / 121 s ago; run in progress; deferred past `expiresAt` dropped; Telegram unaffected |
| AC-3.5 | R → `AC-3.5 (035) duplicates are dropped` | same key next day delivers; answered "not now" the same day |
| AC-3.6 | R → `AC-3.6 (035) a silenced category is dropped whatever its level` | notable and urgent in a silenced category |
| AC-3.7 | R → `AC-3.7 (035) decideDelivery is pure and covers the group` | inputs frozen, same output twice, 02:00 edge, clock backwards |
| AC-3.8 | V → `AC-3.8 (035) a delivered initiative is written into the day's conversation and pushed to the chosen channels` ; P → `AC-3.8 (035) the initiative push is content-free` | phone with History off → none; one channel throwing does not stop the others |
| AC-4.1 | R → `AC-4.1 (035) the footer view` ; TG → `AC-4.1 (035) initiative buttons answer like approval buttons` ; desktop manual | the why line has the reason and no private text; callback from an unbound chat ignored |
| AC-4.2 | R → `AC-4.2 (035) useful is recorded and changes nothing else` | |
| AC-4.3 | R → `AC-4.3 (035) two not-now in a row silence a category` | not-now, useful, not-now → not silenced; one not-now drops that item for the day |
| AC-4.4 | R → `AC-4.4 (035) never silences at once` | |
| AC-4.5 | R → `AC-4.5 (035) re-enabling delivers again and zeroes the streak` | |
| AC-4.6 | R → `AC-4.6 (035) five unanswered pause a channel until the person writes` ; V → wiring | the sixth is not sent; opening an initiative resumes; a prompt on another channel resumes only that person's engagement, per channel rule §10 G6 |
| AC-5.1 | A → `AC-5.1 (035) an unattended approval goes to Telegram with the same buttons` ; TG → routing | routine, house rule, company agent; Telegram off or unbound; first answer wins |
| AC-5.2 | R → `AC-5.2 (035) approvalExpired` ; A → `AC-5.2 (035) expiry denies, tells the model the BR-14 text and notifies once` | 23 h 59 m / 24 h; clock backwards; answer arrives at the same moment |
| AC-5.3 | A → `AC-5.3 (035) an approval in a conversation the person is using keeps 004` | desktop chat, Telegram thread, phone-started run: no timeout |
| AC-5.4 | A → `AC-5.4 (035) after a restart the Telegram message is edited to expired` | message already deleted; Telegram unavailable |
| AC-6.1 | G → `AC-6.1 (035) a code-built greeting when the dream gave none` ; D → hooks | dream off, skipped, failed, no greeting; once a day across restarts; folded items appended |
| AC-6.2 | G → `AC-6.2 (035) nothing pending is one short line` | |
| AC-7.1 | V → `AC-7.1 (035) the engine performs no outward action` ; T → import guard | no tool list passed anywhere; accepted offer = normal run |
| AC-7.2 | V/S → `AC-7.2 (035) no text in the trail, log or error` | marker strings through every path |
| AC-7.3 | manual (spec): diff against §7.1 | — |
| AC-8.1 | T → `AC-8.1 (035) the system prompt asks for a follow-up after handing something outside` and `AC-8.1 (035) a scripted provider that calls the tool creates one` ; manual for the two real scenarios | tool not offered in unattended runs |
| AC-8.2 | F → `AC-8.2 (035) the record is validated` ; T → `AC-8.2 (035) creation says what, how often, until when` | request cut at 500; empty request; both languages |
| AC-8.3 | F → `AC-8.3 (035) limits` ; T → refusal is tool output | 6th active; 1-minute reply interval raised; 30 days shortened; no life given → 24 h |
| AC-8.4 | F → `AC-8.4 (035) cheap tests` ; S → `AC-8.4 (035) no change: no model call, no delivery` | reply from someone else; reply before the mail was sent; same URLs; blocked search is not "no change" |
| AC-8.5 | F → `AC-8.5 (035) judgment schema` ; S → one bounded call with no tools | invalid output → not-yet; a tool_use block; reschedule outside limits clamped |
| AC-8.6 | S → `AC-8.6 (035) done tells the person and removes the follow-up` | reply summarised, full text in the conversation; found-now-but-not-before |
| AC-8.7 | F → `AC-8.7 (035) every end has a reason` ; S → told once | expired, cannot, capped; never silently active |
| AC-8.8 | S → `AC-8.8 (035) web look-ups reschedule and tell only on change` | "still nothing" never told; all engines paused → no check counted |
| AC-8.9 | S/T → list and cancel; the settings list manual | cancel during a check |
| AC-8.10 | F → `AC-8.10 (035) cost caps` ; S → heartbeat day cap shared | exactly at cap; cheap tests cost 0 |
| AC-8.11 | S → `AC-8.11 (035) restart and sleep` | one overdue check, not N; life ended meanwhile |
| AC-8.12 | T → `AC-8.12 (035) a check reads and nothing else` | import guard; readers interface has no write |
| AC-8.13 | F → `AC-8.13 (035) the decisions are pure` | clock backwards, inputs frozen |
| AC-8.14 | S → `AC-8.14 (035) audit and log carry ids and counters only` | marker mail text absent |
| AC-8.15 | V → `AC-8.15 (035) a result reaches every channel that is on` | quiet hours unless urgent; a channel off or failing skipped; WhatsApp not present (§12 O-1) |
| AC-9.1 | D → `AC-9.1 (035) the dream is unchanged` (existing dream tests stay green; schedule, cap, journal pins) | |
| AC-9.2 | D/H → `AC-9.2 (035) a notable item goes to Telegram with reason and buttons` | below threshold not sent; invalid level discards the item |
| AC-9.3 | R → `AC-9.3 (035) notable follows the policy except Telegram at night when allowed` | counts toward the allowance, not the budget; duplicate, silenced dropped |
| AC-9.4 | R → `AC-9.4 (035) dailyAllowance` | under 5 days of use; A = 0.4, 3, 10; day without prompts not a day of use; 02:00; clock backwards; over N: notable folded, follow-up not created |
| AC-9.5 | D → `AC-9.5 (035) the dream's greeting and journal are unchanged by notable items` | |
| AC-9.6 | F/T → `AC-9.6 (035) an asked-for follow-up is always created` | allowance spent: still created; hard limits still bind |

Pure logic extracted from UI goes to `src/shared` and is tested there (footer view, settings validation).

## 7. Security and privacy impact

- **Tool risk:** one new tool, `follow_up`, `ToolRisk` `memory` (§12 O-6): it schedules background work and spends cents, acts outside nothing, never asks, stopped by «Solo lectura» under the reading of §12 O-4. No other tool is added; `publish` keeps always asking (BR-5). `send_telegram` stays `memory`, unlimited (BR-3).
- **Heartbeat flow:** a snapshot of reminders, routines, approvals, company tasks, titles and times of the last 3 days of conversations and `Recuerdos.md`, plus mail headers when that source is on, goes to the heartbeat's provider every 90 minutes inside active hours. It may be a provider the person never chats with: named in the settings (AC-1.4) and in `docs/security/PRIVACY.md` (T27).
- **Mail source:** a periodic IMAP list of headers; own switch, off by default; sender and subject lines go to the provider. `PRIVACY.md` (T63).
- **Follow-ups:** read the mailbox for one addressee and the web; the person's words and an address are stored (`followups.json`); judgment calls send the changed content, framed as data, to the heartbeat's provider. `PRIVACY.md` and `CONTROLS.md` (T44).
- **Telegram** now receives approvals of unattended runs (input cut at 1500 characters, 004 BR-15) and initiatives with buttons: anyone holding the phone can answer. Existing residual risk of 010, wider; `RISKS.md` (T50).
- **Injection:** a mail, page, house event or thread title turned into a persuasive initiative. Mitigations: framing (BR-6, BR-15), no tools anywhere in the engine, no outward action, the `why` line built by code from the source and trigger (not model prose), links are not made clickable by the engine. Residual: a model can still write a misleading summary; the person always sees the source line. `RISKS.md` (T50).
- **Runaway:** limits of Q19 and caps of Q6/Q21 are enforced in code the model cannot raise (BR-12); `asked` is a model declaration (§11 R-4).
- **Phone push:** one more fixed code, no content (Q13); History scope required.
- **Secrets:** none new. **Docs in the same PR:** `docs/security/{PRIVACY,RISKS,CONTROLS}.md`, `docs/references/{settings,limits,data,ipc-messages}.md`, `docs/modules/{telegram,routines,web-and-mail,security,remote-access}.md`, `docs/context.md` terms (**Initiative**, **Heartbeat**, **Quiet hours**, **Push budget**, **Unattended approval**, **Follow-up**, **Allowance**), and the spec amendments of spec §7.1 (T64).

## 8. Rollout

Off by default (AC-1.1). A new «Iniciativas» card in the General tab: master switch, sources, channels, quiet hours, budget, heartbeat cap, follow-up cap, the model it would use, the status lines, silenced topics with re-enable, and a list of active follow-ups with cancel. Turning the master switch off stops the heartbeat, deferred delivery and new follow-ups; active follow-ups are paused, not deleted, and stay listed and cancellable (§10 G8). The phone needs no update to keep working: an old service worker shows the approval text for an initiative push until the PWA updates (shell version bumped in T57). 042 offers the switch at onboarding.

## 9. Decisions made in the plan (technical, easy to reverse)

1. **A follow-up is its own store, not a routine** (§1).
2. **One policy function for every channel and every kind**; sources never decide. Adding WhatsApp later is one strategy plus one `InitiativeChannel` member.
3. **The heartbeat model is the dream's:** `pickDreamModel` over `ECONOMY_MODELS`; the same no-tools `streamTurn` pattern; costs by `estimateCallUsd` and `wouldCross` (reused). No key means no pass (AC-2.6).
4. **The day's conversation:** the first initiative of a day with no greeting conversation creates one with the greeting title key; later ones append (Q12, §10 G5).
5. **Greeting without a dream** reuses `DreamService.deliver` (desktop, Telegram, phone code `g`, landing), through a new `fallbackWake` and two small hooks (`onNoGreeting`, `greetingExtras`), so the once-a-day state is the dream's.
6. **Busy signal:** run-in-progress is known to the coordinator; typing is a new throttled `initiative.typing` request from the composer (no text); locked or idle over 10 minutes needs a new in-memory `activity` message from main (S8, §12 O-3).
7. **Telegram callbacks** use a new prefix `in:<id>:<answer>`, checked by the same bound-chat guard as approvals.
8. **Tuning constants, not rules:** tick 30 s; follow-up check concurrency 1; judgment input cut at 6 000 characters; judgment output at most 400 tokens; heartbeat output at most 1 500 tokens; snapshot cut at 12 000 characters.

## 10. Provisional readings (to confirm; not decided)

| # | Where | Gap | Reading used |
|---|---|---|---|
| G1 | Q3, Q21, Q19 | Bounds for the budget per channel, the follow-up cap and the editable limits are not in the spec | Budget 1 to 10; follow-up cap 0.01 to 1 USD; `maxActive` 1 to 10, `minReplyMinutes` 1 to 60, `minLookupMinutes` 15 to 1 440, `maxLifeHours` 1 to 336; every default as decided. One constant each |
| G2 | AC-1.2 | Defaults of the source and channel switches | All on except mail, so turning the master switch on works at once |
| G3 | AC-9.4, BR-19 | Whether today counts among "the last 5 days of use", and how A = 0.4 can occur (an average over days of use is at least 1) | The 5 most recent days with at least one prompt, today included when it has one; `allowanceFromAverage` is tested directly with 0.4, 3 and 10; §12 O-10 |
| G4 | AC-3.1, AC-3.3, AC-9.4 | Which candidates are folded and which dropped | Fold when the reason is quiet, budget or over-allowance and the candidate has no expiry or has not expired; drop when duplicate, silenced, expired or the source or channel is off. Folded items append to the next greeting, newest last, at most 5 lines |
| G5 | Q12 | The day's greeting conversation when no greeting exists | Created on the first initiative of the day (title key of the dream greeting), answered by the main agent |
| G6 | AC-4.6 | What ends "stop on silence" on a channel | The person writes to Alma on that channel, answers or opens an initiative there; a desktop prompt resumes the desktop and the phone, a Telegram message resumes Telegram |
| G7 | Q17 | Erase and export of the state files | Both files exported with the data export; both erased by «Borrar mi historial»; the transient pending-approval ids are neither |
| G8 | AC-1.1 | Active follow-ups when the master switch is turned off | Paused, kept, listed, cancellable; resumed when it is turned on, with the one-overdue-check rule |
| G9 | AC-8.3 | "created within the limit or refused" | Interval raised and life shortened (and told to Alma in the tool output); refused only for the 6th active follow-up or an unusable target |
| G10 | AC-8.6 | A follow-up whose conversation was deleted | The result goes to a new conversation of the default agent |
| G11 | AC-8.15 | Whether results of unasked follow-ups count toward the budget | No: Alma already spent the allowance at creation; results of every follow-up are replies |
| G12 | AC-5.2 | The model's text on expiry | The existing denial of 004 BR-14 (`tool.denied.rejectedByYou`); only the card note is new (`approvals.note.expired`) |
| G13 | AC-2.1 | "Active hours" | Everything outside the quiet hours (so Focus and the clock apply) |
| G14 | AC-8.4 | Reply check scope | Mail from the addressee's address received after the mail was sent, in the default folder of `email_search`; a bounce from a mailer is not the addressee |

## 11. Risks

- **R-1 Web cheap test fires often.** Search engines reorder and refresh results, so "URLs differ from the last check" is nearly always true; each hit costs a judgment call (cents), up to the follow-up cap and the heartbeat's daily cap, after which the follow-up ends as `capped`. The plan implements the decided test (`newUrls` against a cumulative seen set, so a URL is new once) and keeps it a single swappable function. §12 O-13.
- **R-2 Heartbeat with one economy model.** If no Meta key exists the heartbeat never runs; the settings say so (AC-1.4). Not a code risk.
- **R-3 The dream, heartbeat and follow-up judgments share one daily cap** (Q21): a chatty follow-up can starve the heartbeat. Documented in the settings text.
- **R-4 `asked` is the model's own declaration.** A model could mark an unasked follow-up as asked and skip the allowance; the hard limits and caps still bind. Mitigation: the tool requires the person's words in `request`, and the audit counts asked vs unasked.
- **R-5 Approval expiry changes 004** for unattended runs only, and only when the switch is on (§12 O-5): a tool the run needed will be denied after 24 hours, and the run continues with a denial.
- **R-6 Mail IMAP load.** A 5 minute reply check opens a connection per check (`withMailbox`); providers may throttle. Mitigated by one active mail follow-up check at a time and by ending follow-ups; IDLE stays out of scope.
- **R-7 Two sources of "morning":** the dream's and the code-built greeting; arbitration is the once-a-day state of the dream, tested in G.

## 12. Open items for the owner

None blocks the first slices. Each says the default the code uses and where it changes. All are reversible.

- **O-1 WhatsApp (Q24).** Plan finding: not small, so it is a later spec. `docs/modules/whatsapp.md` states the channel "never starts a conversation on its own" and answers only the self chat; there is no path to write to the owner unprompted, and 043 owns the pacing and caps. Adding it also reverses a documented rule. Default: no WhatsApp strategy; settings and AC-8.15 list desktop, phone, Telegram. Confirm "later spec".
- **O-2 Windows Focus (Q2).** Electron has no API for it. A native call, a PowerShell/registry read or a dependency is needed, and any of those is an ADR. Default: a `focus()` reader that returns `unknown`, so the clock alone decides (what Q2 decided for when it cannot be read). Decide whether to pursue a reader after S10. **Decided (owner, 2026-12-14): the recommended default. `focus()` stays `unknown` in production, the clock alone decides; the reader interface is built and tested (T59: a reader that answers `on` makes the engine quiet, one that throws means `unknown`). A real Windows reader stays a later spec with its ADR.**
- **O-3 Locked or idle over 10 minutes (Q10).** The coordinator cannot know "locked now" or "idle 10 minutes": 034 BR-7 offers consumers only the wake signal. Proposed: a separate in-memory `activity` message from main every minute, never stored, ignored while the master switch is off. Default until confirmed: `away` is false (the desktop is treated as present) and S8's T58 is not built. Confirm that a second, non-persisted presence reading is allowed. **Decided (owner, 2026-12-14): allowed, as proposed. Built in T58: main adds an `activity` message (`locked`, `idleSec`) to the idle poll it already runs (no new timer), the coordinator keeps the last one in memory with its time, ignores it while the master switch is off, and treats a reading older than 3 minutes (or from the future) as unknown, i.e. present. Away is locked or idle over 10 minutes and holds back the desktop only.**
- **O-4 «Solo lectura» (`approvalMode === 'blocked'`).** The spec says nothing for initiatives. Default: it blocks heartbeat calls, judgment calls and creating a follow-up (as 033 AC-4.5 does for the dream) and does not block delivering events or expiring approvals. One injected predicate.
- **O-5 Is the approval routing and expiry (group 5) under the master switch?** AC-1.1 reads "nothing delivered" when off. Default: routing and expiry need the master switch and the approvals source on; with them off an unattended approval waits forever, as today. If the owner wants the fix for everyone, it is one condition.
- **O-6 `ToolRisk` of `follow_up`.** Proposed `memory`. Constitution V asks the owner to confirm. **Decided (owner, 2026-12-14): `memory`, confirmed.**
- **O-7 Which runs get `follow_up`.** Default: attended runs only (the person is waiting), like company authoring; routine, house-rule and company runs do not.
- **O-8 Feedback buttons on every delivery?** AC-4.1 speaks of "a delivered initiative". Default: buttons on heartbeat, event, notable and unasked-follow-up deliveries; none on asked-for follow-up results or on the approval-expiry notice (nothing to silence). **Decided (owner, 2026-12-14): confirmed.**
- **O-9 Routines and house events already notify the desktop** (`routineNotice`, `notifyHome`). Default: those notices stay as they are; the engine's candidate for these two sources skips the desktop notification (`desktopAlreadyNotified`) and goes to the conversation line and the other channels. **Decided (owner, 2026-12-14): confirmed.**
- **O-10 The allowance average (AC-9.4).** The test cases name A = 0.4, which an average over days of use cannot be (each such day has at least 1 prompt). Default: §10 G3. Confirm, or say the average runs over 5 calendar days.
- **O-11 Fixed lists the spec leaves to code.** Proposed `NOTABLE_LEVELS`: `notable`, `urgent`, with the threshold at `urgent`; proposed `HEARTBEAT_CATEGORIES`: `reminder`, `routine`, `approval`, `company`, `notes`, `conversation`, `other` (event sources add `routine-finished`, `approval-pending`, `house-notice`, `mail`, `followup`). Confirm names and the notable threshold. **Decided (owner, 2026-12-14): confirmed as proposed.**
- **O-12 Bounds of the values the person edits** (§10 G1).
- **O-13 Web cheap test (R-1).** Keep the decided test, or add a pre-filter on titles and snippets (needs a rule).
- **O-14 Vault notes as a follow-up kind.** Q20 lists "vault notes by name" as readable, but AC-8.12 lists only mail and web and Q21 defines a cheap test only for those. v1 has two kinds. Say whether a note kind is wanted and what its cheap test is.
- **O-15 Do unattended approval requests respect quiet hours?** Group 5 does not mention it. Default: not subject to quiet hours or the budget (as today's Telegram approvals); only the expiry notice follows the same exemption.
- **O-16 Quality review fixes (behavior the code now has; confirm or change).**
  - A deferred item is decided again when it is delivered (quiet hours, silenced categories, switches, budget); what quiet hours or the budget stop is folded into the greeting, what a silenced category or a source switch stops is dropped. Deferred items are persisted (with their words, like `folded`) so a restart does not lose them.
  - The sent-log entry of a delivery is written after at least one channel reached, so an item nothing delivered can be offered again. A follow-up result or an approval expiry that no channel delivered (and that cannot be written again by its source) is folded with its words. Items waiting for the desktop and planned channels count against the per-channel budget at decision time.
  - `folded` keeps the 20 newest; a heartbeat item expires at the end of the day after it was folded (not at the day edge, which would drop a night item before the morning greeting).
  - A follow-up whose own cap would be crossed ends as `capped`; when only the day's shared pool (Q21) is spent it waits: the change stays unseen and it is retried at its cadence until the day rolls over or its life ends. Read-only mode stops judgments. A judgment that throws records its estimated cost and three in a row end the follow-up as `cannot`. One check has 120 seconds, so a hung mailbox does not stall the others.
  - `urgent` is honored only with `asked`, and `asked` only when the person's LAST message in that conversation plainly asks (AC-10.5, owner 2026-12-02; it replaced "has any message"); otherwise the follow-up uses the allowance. This is the part code can check; a model that read mail or a page can still claim `asked` inside a conversation (open: a run-level provenance flag would close it).
  - Lines the engine writes into conversations carry `automatic` and later agent turns read them framed as data (external data, not instructions); the words of a heartbeat candidate are cut to 600/200 characters and a follow-up summary to 600.
  - «Borrar mi historial» keeps the day's allowance and judgment spend (cost caps, not history) and aborts the heartbeat pass in the air; turning initiatives off or read-only also aborts it at the next tick.
  - The state file reads per section: one that does not fit is reset, the rest is kept, and the original is copied to `initiative-state.json.bad` (erased by «Borrar mi historial»).
  - Not changed: the person's memory file stays unwrapped in the heartbeat snapshot (Q8, AC-2.5 say so); say if it should be framed.

## Amendment (spec 043, part A)

- **O-1**: WhatsApp is now an initiative channel (self-chat strategy `whatsappChannel`), added by spec 043; the new candidate kind `contact` counts in the allowance pool, not in the per-channel budget.
