# 037 — Plan

> Amendment, 2026-12-03: «the bar» and «the window» below (Take control, Give back, the reason strip, the keep-login card, Watch Mode's window facts) now live in the docked browser panel of [055](../055-alma-browser-docked-panel/plan.md) ([ADR 0027](../../../docs/adr/0027-alma-browser-docked-in-the-main-window.md)); Watch Mode's «visible» means the page view is shown (055 AC-3.4). Nothing else of this plan changes.

<!-- Written 2026-12-03, after the owner answered every question and the status line was set to `ready` on his word. Contracts and signatures only. Skills loaded for the renderer parts: `console-ui` and `umbra-ui`. Follows ADR 0026 (accepted). Built after 054 (channel input prompts) and 036 (the engine and the read tools). Nothing here edits the protected remote layer. -->

## 1. Approach
The acting half reuses 036's engine and manager and adds to them. Decisions are pure functions in `shared/browser/`: what counts as a submission, which text and fields Alma may never type, the submission card, when a standing «Always allow» applies, the hand-over state machine, what is kept after a run, and who is offered the action tools. `main` carries out an action only after the same checks again (the engine is told which reference to click, never script), types a secret that the person gave through 054's input without the model ever seeing it, and cleans storage at the end of every run and at app start. The coordinator gets eight thin tools. A submission is a separate tool with a static `publish` risk and a card built from a snapshot taken by `main` at that moment; clicking and typing get a new `browse` class that never asks. The one exception to "the person approves every `publish` call" is the per-site «Always allow» of BR-15, decided by a pure function over the live settings and the card's facts, and visible in the code next to the tool.

Rejected: one click tool whose risk changes by target through `alwaysAsk` (the declared risk would no longer say what the tool does; spec §7); a net for data the page's own script sends (the owner decided against it, AC-2.5); storing a password anywhere (Out of scope); keeping the persistent session unencrypted (the owner decided on 2026-12-03, AC-4.10).

## 2. Layers touched
**P** = in `tests/support/remote-protected.json`: nothing here is P. If typecheck shows that a protected file must change, that task stops and goes to the owner.

| Layer | Files (new **N** / changed **C**) | Why it lives there |
|---|---|---|
| shared | `src/shared/browser/submit.ts` **N**: `isSubmission`, `COMMIT_WORDS`, `MONEY_WORDS`, `submissionCard`, `standingAllowed` | BR-3, BR-15, AC-2.x |
| shared | `src/shared/browser/typing.ts` **N**: `ALLOWED_KEYS`, `refusesText`, `fieldRefusal`, `lastResortAllowed` | BR-4, AC-1.4, AC-3.x |
| shared | `src/shared/browser/handoff.ts` **N**: the hand-over state machine | AC-3.4 to AC-3.7, BR-7 |
| shared | `src/shared/browser/logins.ts` **N**: `SSO_PROVIDERS`, `siteKey`, `cleaningPlan`, `keepQuestions`, `canKeepLogins` | AC-4.x, BR-5, BR-6 |
| shared | `src/shared/browser/files.ts` **N**: `decideDownload`, `decideUpload` | AC-5.x, BR-8 (reuses `shared/attach` rules, `isSecretLikeName`) |
| shared | `src/shared/browser/watch.ts` **N**: `actionsAllowed` | AC-1.11, BR-16 |
| shared | `src/shared/browser/limits.ts` **C**: `ACTIONS_PER_RUN`, `HANDOFF_WAIT_MS`, `BROWSER_MAX_TURNS`; `offers.ts` **C**: `offersBrowserActions`; `frame.ts` **C**: the prompt sentences of AC-3.9, AC-7.3; `reply.ts` **C**: new codes | |
| shared | `src/shared/browser/chrome-preset.ts` **N**: `chromePresetServer()` (moved out of `SettingsDialog.tsx`) | AC-7.2: logic leaves the renderer |
| shared | `src/shared/types.ts` **C**: `ToolRisk` stays in the coordinator; `Settings.browser` gains `actions`, `keepLogins`, `alwaysAllow`, `saved`; `PendingApproval.preview.browserSubmit` and `siteAllow`; `HostRequest` variants; `CoordinatorToParent` `browser.siteAllow`; `src/shared/defaults.ts`, `migrate.ts`, `settings-registry.ts`, `settings-policy.ts` **C** | |
| shared | `src/shared/i18n/{es,en}/browser.ts` **C**; `approvals` keys (`approval.note.browse`, `approval.note.siteAllowed`) in `coordinator.ts` of both | BR-14 |
| coordinator | `src/coordinator/tools/types.ts` **C**: `ToolRisk` gains `'browse'`; `ToolDefinition.standingAllow?` | Constitution V: the risk is declared |
| coordinator | `src/coordinator/approval.ts` **C**: `authorize` handles `browse` and the standing allow; `ApprovalBroker.respond` ignores «always» from Telegram for an approval with `siteAllow`; `askUser` remembers a site; `src/coordinator/tool-trail.ts` **C** if it lists risks | the approval policy |
| coordinator | `src/coordinator/tools/browser-actions.ts` **N**: eight tools; `agent.ts` **C**: `offersBrowserActions`, the turn limit, prompt sentences; `index.ts` **C**: passes `maxIterations`, forwards `browser.siteAllow`; `channels/texts.ts` **C**: the Telegram text of a submission card | |
| main | `src/main/browser/manager.ts` **C**: action methods, the action counter, hand-over, secret sink, downloads, uploads, saved logins, cleaning; `engine.ts`, `window.ts`, `session.ts` **C**: persistent partition, real input, file chooser, visibility; `src/main/index.ts` **C**: host cases, `browser.siteAllow`, `browserbar:*` for Take control, Give back and the cards, `browser.session.erase` case (the `privacy.erase` handler lives in `coordinator/index.ts` and sends it; it also clears `alwaysAllow` and `saved`), cleaning at start | `main` owns the browser and the session |
| renderer | `src/renderer/src/browser-bar/BrowserBar.tsx` **C**: Take control, Give back, the reason, the keep-login card; `components/BrowserSettings.tsx` **C**: the new rows; `components/SettingsDialog.tsx` **C**: the Chrome card text, uses `chromePresetServer()`; the approval card component **C**: the submission card and «Always allow on <site>» | |

No new arrow. The renderer imports only `shared` and `window.desktop`; `electron` stays in `main/browser/engine.ts`, `window.ts` and the Electron parts of `main/index.ts`.

**UI (console-ui and umbra-ui).** No new component, color, spacing or token; the same vocabulary as 036's plan. The submission card extends the approval card: site and page title (`.badge`), the control name, the destination host (a `.badge warn` line when it is another site), the fields as `mcp-entry` rows with label and value (`.code` for the value, masked values as «••••» with `.muted`), «+N more» in `.small.muted`, and the extra line of 036 AC-5.6; buttons: Allow (`.primary`), Deny, and «Always allow on <site>» (secondary button, shown only when `siteAllow` is set and the answer comes from the desktop). The bar gains: a «Take control» button, and during a hand-over a glass strip with the reason, a «Give back» button (`.primary`) and `aria-live` status; during it the page view is the person's and the status says that Alma sees nothing. The keep-login card is the strip expanded (like 036's entry card, focus trapped): «Keep your login on <site> for next time?» with Keep (`.primary`) and Not now, and, for a sign-in provider, a `.badge danger` warning line with `Icon` `TriangleAlert` sm 20. The secret input is 054's `InputRequestCard`. The Settings rows reuse the switch markup, `.small.muted` hints, a list with a remove `Icon` `X` and a «Forget all» secondary button; the notice of AC-4.10 is a `.badge warn row` with `Icon` `ShieldAlert`. States: default, hover = focus, disabled, loading (`aria-busy`); Enter confirms, Esc is Deny or Not now through `useBack`; sounds `open-modal`, `select`, `back`, `error`. Checked by hand in both languages and both themes (AC-8.1, AC-8.2 are `[manual]`).

## 3. Contracts
Signatures only.

```ts
// coordinator/tools/types.ts
export type ToolRisk = 'read' | 'write' | 'exec' | 'memory' | 'publish' | 'home' | 'browse'
// ToolDefinition gains (spec-granted exception of BR-15; decided from the input, the card's facts and the live settings, never from the model's words):
//   standingAllow?(input: I, ctx: ToolContext, preview?: PendingApproval['preview']): boolean

// shared/browser/limits.ts (additions)
export const ACTIONS_PER_RUN = 150
export const HANDOFF_WAIT_MS = 600_000
export const BROWSER_MAX_TURNS = 300      // proposed here (spec 037 BR-10): 150 actions with a read after each; the owner confirms in the plan review. Every other run keeps 80 (004 BR-12).

// shared/browser/submit.ts
export interface ControlFacts { role: string; name: string; type?: string; insideForm: boolean; formDestinationHost?: string; pageHost: string }
export function isSubmission(control: ControlFacts, via: 'click' | 'enter'): boolean
export const COMMIT_WORDS: readonly string[]            // BR-3, English and Spanish, one file
export const MONEY_WORDS: readonly string[]             // pay, buy, purchase, order, transfer, delete, remove, subscribe and their Spanish forms (AC-2.9 a)
export interface FilledField { label: string; value: string; secretLike: boolean }
export interface SubmissionCardView { origin: string; pageTitle: string; control: string; destinationHost: string; otherSite: boolean; fields: { label: string; value: string }[]; moreFields: number }
export function submissionCard(facts: { origin: string; pageTitle: string; control: ControlFacts; filled: FilledField[] }): SubmissionCardView   // masks secret-like values, cuts each value at 200 characters, at most 20 fields
export interface AlwaysAllowEntry { host: string; kind: 'submit' | 'upload' }
export function standingAllowed(entries: AlwaysAllowEntry[], card: { kind: 'submit' | 'upload'; pageHost: string; control: string; otherSite: boolean; enteredBlocked: boolean }): boolean   // AC-2.9 a to c

// shared/browser/typing.ts
export const ALLOWED_KEYS: readonly string[]           // Tab, Shift+Tab, Escape, arrows, Home, End, PageUp, PageDown, Backspace, Delete, Space
export function refusesText(text: string, held: string[]): boolean            // matches maskSecrets patterns or contains a held secret
export type FieldClass = 'password' | 'card-number' | 'card-expiry' | 'card-code' | 'one-time-code' | null
export function fieldRefusal(field: { type?: string; autocomplete?: string; name?: string }): FieldClass
export function lastResortAllowed(f: { text: string; personTexts: string[]; fieldRefusedBefore: boolean; handoffOffered: boolean; enteredBlocked: boolean }): boolean   // AC-3.13

// shared/browser/handoff.ts
export type HandoffState = { kind: 'idle' } | { kind: 'agent' } | { kind: 'person'; reason?: string; since: number }
export type HandoffEvent = { type: 'agent-asks'; reason: string; now: number } | { type: 'person-takes'; now: number } | { type: 'give-back' } | { type: 'tick'; now: number } | { type: 'stop' }
export function nextHandoff(state: HandoffState, event: HandoffEvent): { state: HandoffState; outcome?: 'given-back' | 'timeout' | 'cancelled' }
export const modelMayObserve: (state: HandoffState) => boolean      // false while the person has it (BR-7)

// shared/browser/logins.ts
export const SSO_PROVIDERS: readonly { provider: string; hosts: string[] }[]
export function canKeepLogins(build: { cookieEncryption: boolean }): boolean
export type KeepQuestion = { kind: 'site'; host: string } | { kind: 'provider'; provider: string }
export function keepQuestions(run: { loggedInDuringHandoff: string[] }, saved: SavedEntry[]): KeepQuestion[]
export function cleaningPlan(storage: { hosts: string[] }, saved: SavedEntry[], run: { keepProviders: string[] }): { keep: string[]; delete: string[] }   // everything not saved goes, SSO cookies unless «Save»
export interface SavedEntry { host: string; provider?: string }

// shared/browser/files.ts
export function decideDownload(file: { name: string; bytes: Uint8Array }, allow: AttachmentRules): { save: true } | { save: false; why: 'type' | 'size' | 'executable' | 'secret-name' }
export function decideUpload(source: { attachmentId?: string; path?: string }, ctx: { workspace: string; attachmentIds: string[] }): { ok: true } | { ok: false; why: 'outside' | 'secret-name' | 'executable' | 'missing' }

// shared/browser/watch.ts
export function actionsAllowed(window: { visible: boolean; minimized: boolean }): boolean

// shared/browser/offers.ts (addition)
export function offersBrowserActions(run: BrowserRunFacts & { actionsOn: boolean; windowOpen: boolean }): boolean   // desktop attended, or the owner's Telegram turn with the window open and visible

// shared/types.ts — new
export interface BrowserSubmitView extends SubmissionCardView { kind: 'submit' | 'upload'; fileName?: string; fileSize?: number }
// PendingApproval.preview.browserSubmit?: BrowserSubmitView ;  PendingApproval.siteAllow?: { host: string; kind: 'submit' | 'upload' }
// CoordinatorToParent: { type: 'browser.siteAllow'; host: string; kind: 'submit' | 'upload' }
// Settings.browser (additions): { actions: boolean /* default false */; keepLogins: boolean /* default false */; alwaysAllow: AlwaysAllowEntry[]; saved: SavedEntry[] }
// HostRequest (new variants; `run: BrowserRun` as in 036):
//   { action: 'browser.click'; run; ref: string }
//   { action: 'browser.type'; run; ref: string; text: string; replace?: boolean }
//   { action: 'browser.press'; run; key: string }
//   { action: 'browser.select'; run; ref: string; label: string }
//   { action: 'browser.handoff'; run; reason: string }                 // returns when the person gives back, or on timeout
//   { action: 'browser.secret.begin'; run; ref: string; label: string } // reply: { requestId, origin }; registers a sink in main (054)
//   { action: 'browser.submit.snapshot'; run; ref: string }            // reply: snapshotId and the card facts
//   { action: 'browser.submit'; run; ref: string; snapshotId: string }
//   { action: 'browser.upload.snapshot'; run; ref: string; file: { attachmentId?: string; path?: string } }
//   { action: 'browser.upload'; run; ref: string; snapshotId: string }
//   { action: 'browser.session.erase' }   // sent by the coordinator's `privacy.erase` case (coordinator/index.ts); main clears the persistent session and the saved list (AC-4.8)

// coordinator/tools/browser-actions.ts — inputs (Zod) and risks
// browser_click        browse   { ref: string }
// browser_type         browse   { ref: string; text: string; replace?: boolean }
// browser_press        browse   { key: string }
// browser_select       browse   { ref: string; option: string }
// browser_handoff      browse   { reason: string }
// browser_type_secret  browse   { ref: string; label: string }        // never a value
// browser_submit       publish  { ref: string }                        // standingAllow, previewRequired
// browser_upload       publish  { ref: string; attachment_id?: string; path?: string }   // standingAllow, previewRequired
```

Audit actions (scalars only): `browser.act` `{ tool, host, role, outcome }`, `browser.submit` `{ host, role, fields, outcome }` (outcome includes `allowed-no-card`), `browser.session.use` `{ host }`, download and upload lines `{ host, kind, size }`.

## 4. Data and persistence
`Settings.browser` gains `actions`, `keepLogins`, `alwaysAllow` and `saved` (the Zod schema and `migrate.ts` fill defaults for older files). The persistent browser session lives in `<userData>` under its own partition name (separate from the default session, Instagram's and the in-memory ones), created only when «Keep logins» is on and the build can encrypt cookies. At the end of every run and at app start `cleaningPlan` decides what is deleted. «Borrar mi historial» (022) erases the persistent session and the saved list. Downloads go to the attachment store of 030 (id, name, size). Nothing a page said is stored. Files written by the previous version: none; an Instagram session is untouched.

## 5. Dependency injection
`BrowserManager` gets the same deps as in 036 plus: the attachment store, the secret-sink registry of 054 (`registerSink`), `buildFacts()` (`{ cookieEncryption }`), the settings writer, and the persistent-session factory on the `Engine`. The tools get `ctx.inputs` (054), `ctx.personTexts`, `ctx.runKind`, `ctx.host`, the settings and the attachment reader. `authorize` gets `standing` and `rememberSiteAllow` as new fields of `AuthorizationRequest`. Tests pass fakes for all of them; the fake engine records every input event so a test can assert that nothing reached the page after a Stop.

## 6. Test strategy
Every test title starts with its AC id. Files (all new): A `tests/browser-actions.test.ts` (pure), B `tests/browser-secrets.test.ts`, L `tests/browser-logins.test.ts`, N `tests/browser-act-manager.test.ts`, K `tests/browser-act-tools.test.ts`, P `tests/browser-approval.test.ts`, D `tests/browser-files.test.ts`, G `tests/browser-act-settings.test.ts`, H `tests/browser-handoff.test.ts`, Y `tests/browser-telegram.test.ts`; existing: `tests/settings-policy.test.ts`, `tests/agent.test.ts`, `tests/telegram.test.ts`, `tests/mcp-connect.test.ts`.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | N → `AC-1.1 click scrolls into view, clicks once at the center with real events and returns address, title and changed flag`; K → framed result | a page that moves the control while scrolling |
| AC-1.2 | N → `AC-1.2 a gone, hidden, covered or disabled control fails with what was found and nothing is clicked or typed`; `AC-1.2 an expired ref says stale reference` | the 036 generation check |
| AC-1.3 | N → `AC-1.3 type focuses the field and inserts; replace selects the old value first; the result never repeats another field's value` | |
| AC-1.4 | A → `AC-1.4 ALLOWED_KEYS`; N → `AC-1.4 any Ctrl, Alt or Meta combination, function key or other key is refused` | `Ctrl+L`, `F5`, `Alt+Tab`, `Enter` in a form (AC-2.1) |
| AC-1.5 | N → `AC-1.5 select chooses by visible label; a label not in the list fails with the labels that exist` | |
| AC-1.6 | N → `AC-1.6 each result carries address, title and changed flag`; `tests/agent.test.ts` → `AC-1.6 a run with the actions on gets BROWSER_MAX_TURNS, every other run 80` | |
| AC-1.7 | P → `AC-1.7 browse runs without a question in every mode and is denied in Solo lectura with the blocked note`; no reviewer call | `autoApprove` and `alwaysAllowTools` do not matter |
| AC-1.8 | N → `AC-1.8 after Stop nothing is sent to the page: the signal is checked before every click, key and insertion` | abort between two keys of one text |
| AC-1.9 | A → `AC-1.9 offersBrowserActions`; `agent.test.ts` → eight tools with the switch on, only 036's with it off | |
| AC-1.10 | A → `AC-1.10 offers: the owner's Telegram turn with the window open and visible, never a contact, WhatsApp, voice, phone, company, sub-agent or unattended run`; Y → `AC-1.10 a Telegram run is offered the tools only with the window visible` | the window hidden |
| AC-1.11 | A → `AC-1.11 actionsAllowed`; N → `AC-1.11 a hidden or minimized window sends nothing and the call fails; read tools still work; visible again works` | |
| AC-2.1 | A → `AC-2.1 isSubmission` table (submit button, image submit, a button inside a form, Enter in a form field; a plain button outside any form is not); N → `AC-2.1 click and Enter on a submission send nothing and say to use browser_submit` | |
| AC-2.2 | A → `AC-2.2 submissionCard masks secret-like values, cuts at 200 characters, at most 20 fields and counts the rest, warns when the destination is another host`; K → `AC-2.2 browser_submit asks in every mode`; Y → the Telegram text of the card | 21 fields; a value that is a held secret |
| AC-2.3 | N → `AC-2.3 allowed: clicked exactly once and never retried`; K → `AC-2.3 denied or cancelled: nothing is done and the model gets the 004 BR-14 text` | a page that errors on click |
| AC-2.4 | N → `AC-2.4 a page that changed between the card and the allow (address, control, form, values) clicks nothing and says to start again` | each of the four changes |
| AC-2.5 | N → `AC-2.5 a top-level data navigation not started by submit is cancelled; the page's own requests are unaffected` | |
| AC-2.6 | A → `AC-2.6 company and unattended runs get no action tool` | |
| AC-2.7 | N → `AC-2.7 browser.submit audit with host, role, field count and outcome including allowed-no-card, never a name or a value` | sentinel value |
| AC-2.8 | A → `AC-2.8 a control whose name has a commit word is a submission` (one test per word of `COMMIT_WORDS`, English and Spanish) | `Reservar`, `BUY`, `pay-now` |
| AC-2.9 | A → `AC-2.9 standingAllowed` table (per site and kind; a money or deletion word always asks; another destination host always asks; an entered blocked site never; never global); P → `AC-2.9 the card's Always allow adds the entry; Telegram's «always» is ignored`; K → `AC-2.9 with an entry the submission runs with no card and still audits` | `pay` in Spanish; a subdomain; the entry of another kind |
| AC-2.10 | G → `AC-2.10 removing an entry and Remove all through the settings store`; L → `AC-2.10 «Borrar mi historial» clears the list` | |
| AC-3.1 | B → `AC-3.1 refusesText` (each `maskSecrets` pattern, a held key, a substring of a held secret); K → `AC-3.1 browser_type refuses and the error does not repeat the text` | the secret split across two calls |
| AC-3.2 | B → `AC-3.2 fieldRefusal` (password, cc-number, cc-exp, cc-csc, one-time-code, new-password, current-password); K → the error says to use the hand-over or the secret input | a field named «pin» with a text type |
| AC-3.3 | N → `AC-3.3 the outline shows no value except what Alma typed (masked if secret-like); password and card fields read (hidden)` | |
| AC-3.4 | H → `AC-3.4 handoff pauses the model's tools and nothing of the page reaches it`; N → no outline, screenshot or event while the person has it; Stop works | |
| AC-3.5 | H → `AC-3.5 Take control at any moment pauses until Give back` | during a click |
| AC-3.6 | N → `AC-3.6 after Give back the typed values are not shown and the first thing is a fresh outline` | |
| AC-3.7 | H → `AC-3.7 ten minutes without an answer fails with timeout and the browser stays` (manual clock, 599 999 and 600 000) | |
| AC-3.8 | K → `AC-3.8 look, click, type and handoff are all permitted for an anti-robot check; no tool solves it by itself` | |
| AC-3.9 | K → `AC-3.9 the system prompt and the tool description say the first step is the hand-over and not to ask for the secret in chat` | |
| AC-3.10 | N → `AC-3.10 browser_type_secret: the sink types the value with real keys; the call returns typed; the value appears in no input, result, thread, approval, audit, log, error, prompt or outline`; B → fields it may be used on | the sentinel through every path |
| AC-3.11 | N → `AC-3.11 cancel, close or Stop types nothing and discards the value` | |
| AC-3.12 | Y → `AC-3.12 a Telegram run asks through 054's request: the desktop card and the Telegram message at once; the first answer wins` | |
| AC-3.13 | B → `AC-3.13 lastResortAllowed` table (all four conditions; each one missing refuses); K → `AC-3.13 the notice says the value passed through the model` | the text only in a page; an entered blocked site |
| AC-4.1 | L → `AC-4.1 with Keep logins off the browser is the in-memory one and nothing is kept` | |
| AC-4.2 | L → `AC-4.2 cleaningPlan deletes every site not on the saved list at run end and at app start`; N → the persistent partition is separate from the default and Instagram ones | a crash: cleaning runs at start |
| AC-4.3 | L → `AC-4.3 keepQuestions asks once per site that was logged in during a hand-over; Keep saves; anything else deletes` | closing the card |
| AC-4.4 | L → `AC-4.4 Forget and Forget all delete the cookies and storage at once and update the list` | |
| AC-4.5 | N → `AC-4.5 using a saved login shows the line and audits browser.session.use` | |
| AC-4.6 | L → `AC-4.6 an unattended run never gets the persistent session` | a routine created from a chat that used one |
| AC-4.7 | L → `AC-4.7 an SSO sign-in works for the run; the provider's cookies are deleted at the end unless Save; with Keep logins off no card` | each provider host of `SSO_PROVIDERS` |
| AC-4.8 | L → `AC-4.8 «Borrar mi historial» erases the persistent session and the saved list` | |
| AC-4.9 | L → `AC-4.9 a site opened under 036's exception is never on the saved list` | |
| AC-4.10 | L → `AC-4.10 canKeepLogins is false without cookie encryption; the switch stays off and nothing persistent is created`; G → the notice text exists in both languages | |
| AC-5.1 | D → `AC-5.1 decideDownload` (type on the 030 list checked on the bytes, at most 2 MiB, no executable name); N → saved as id, name and size, the window says so | a PDF renamed `.txt`; 2 MiB + 1 |
| AC-5.2 | D → `AC-5.2 decideUpload` (attachment id or a path inside the working folder only; secret-looking and executable refused before any card); K → the card names file, size and site | `..\` paths; a junction |
| AC-5.3 | N → `AC-5.3 a chooser opened without browser_upload is cancelled` | |
| AC-5.4 | N → `AC-5.4 download and upload audit lines carry host, kind and size, never the name` | |
| AC-6.1 | A → `AC-6.1 the 151st action fails with the limit`; N → counts clicks, typing, keys, selections, submissions, uploads and secret inputs | |
| AC-6.2 | N → `AC-6.2 a click that leads to a blocked site is stopped as browser_open would be` | |
| AC-6.3 | K → `AC-6.3 a submission card of a run that read pages carries the line` | |
| AC-6.4 | K → `AC-6.4 page text cannot cause an action` (a page that says to click a button; the tool list and calls are only the model's) | |
| AC-6.5 | N → `AC-6.5 browser.act audit with tool, host, role and outcome, never a name or a value` | |
| AC-6.6 | `settings-policy.test.ts` → `AC-6.6 switching actions on, Keep logins on and adding an Always allow entry are sensitive; the opposite are ordinary` | |
| AC-6.7 | A → one negative fixture per refusal of groups 1 to 3 | |
| AC-6.8 | K → `AC-6.8 the action prompt says to browse only when needed and asked` | |
| AC-7.1 | [manual]; `tests/i18n.test.ts` parity for the card text | |
| AC-7.2 | `tests/mcp-connect.test.ts` or A → `AC-7.2 chromePresetServer includes --no-usage-statistics (V-6); an existing entry is not changed` | |
| AC-7.3 | K → `AC-7.3 with both toolsets the prompt prefers browser_* and the Chrome add-on only when named` | |
| AC-8.1 | [manual] Settings → Browser, both languages and themes | |
| AC-8.2 | [manual] a real task | |

## 7. Security and privacy impact
A new risk class, `browse` (never asks; denied in «Solo lectura»; not offered unattended): clicking and typing change a page but not the world until a submission, which is a separate `publish` tool. `browser_submit` and `browser_upload` are `publish`: they ask, show every value (masked when secret-like), and cannot be remembered by the ordinary «always allow»; the only way not to ask is the per-site «Always allow» of BR-15, an owner-confirmed exception to Constitution V's "the user approves every call" (same kind as 043 BR-11), bounded by AC-2.9. `browser_type_secret` is `browse` because the person's own typing in the card is the consent for that value; the value goes window or Telegram → `main` → the page and never to the model; the last resort (AC-3.13) does pass through the model and says so. A persistent third-party session store appears only with «Keep logins», only after cookies are encrypted, and is cleaned at run end and app start. Docs updated in the same PR (tasks): `docs/security/CONTROLS.md`, `RISKS.md` (R-21 extended; saved logins and sign-in providers; the «Always allow» exception), `PRIVACY.md`, `docs/modules/browser.md`, `docs/modules/approvals.md`, `docs/references/tools.md`, `docs/context.md` (Tool risk: `browse` and the exception).

## 8. Rollout
Two switches, both off by default: «Let Alma click and type» (`actions`) and «Keep logins» (`keepLogins`, unavailable until the build encrypts cookies). With both off nothing of this spec is reachable. Turning either on from the chat is a sensitive change with the native dialog. The turn limit rises only for a run that has the action tools. Findings of the spikes (V-6 the preset flag, V-7 the cookie-encryption fuse, V-8 the file chooser, V-9 trusted events, V-10 the cards raised from `main`, V-11 typing a staged value, V-12 «visible»): _pending_ (tasks T2 to T4). The cookie-encryption build option is task T66 [owner] and depends on spec 001.
