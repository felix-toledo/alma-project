# 054 — Plan

<!-- Written 2026-12-03, after the owner answered all ten questions and the status line was set to `ready` on his word. Contracts and signatures only. Skills loaded for the renderer part: `console-ui` and `umbra-ui`. -->

## 1. Approach
One mechanism, three surfaces. A consumer (the first is 037's `browser_type_secret`) asks for input through a port that takes only a kind, a label and a destination, and gets back `given`, `cancelled` or `expired`. A small `InputBroker` in the coordinator holds the open request, its 10-minute clock and its attempt count, and decides with pure functions of `shared` who may answer what. The same request is shown as a card in the desktop window and, when the run was started by the owner on Telegram, as a Telegram message; the first answer wins. The value never goes to the consumer through the model: a desktop answer goes window → `main`; a Telegram answer is a text the channel layer intercepts before it becomes a turn, deletes from the chat, and hands to `main` over a host request. In both cases it lands in a sink that the consumer registered in `main` (for 037, the code that types it into the page). The coordinator process holds the Telegram value only for the moment between the intercept and the host request, never in a thread, a model call, a log or an audit line.

Rejected: (1) letting the secret travel as a normal turn and scrubbing it afterwards (it would already be in the model call and the thread file); (2) a sink in the coordinator (037 types in `main`, so the value would have to travel twice); (3) a new `LiveEvent` variant for the desktop card (the phone app and the protected remote layer read `LiveEvent`; a new variant risks a compile break in a protected file), so the card travels as a `CoordinatorToParent` message and the answer as an IPC call, neither of which the protected layer sees; (4) a model-facing tool in this spec (BR-10: consumers define their own tool and `ToolRisk`).

## 2. Layers touched
**P** = in `tests/support/remote-protected.json`. Nothing below is P; any task that would change a P file stops and goes to the owner (task T40).

| Layer | Files (new **N** / changed **C**) | Why it lives there |
|---|---|---|
| shared | `src/shared/input/request.ts` **N**: kinds, limits, `decideReply`, `canRaise`, `channelAllowsSecret`, `inputOutcomeText` | rules with no I/O, used by the coordinator and tested alone (US-5) |
| shared | `src/shared/i18n/es/channels.ts`, `src/shared/i18n/en/channels.ts` **C**: `input.*` keys | user-facing text through the dictionaries (BR-10) |
| shared | `src/shared/types.ts` **C**: `InputRequestView`, new `CoordinatorToParent` variants `input.request` and `input.closed`, new `ParentToCoordinator` variant `input.answered`, new `HostRequest` variant `input.supply` | the typed messages between layers |
| shared | `src/shared/desktop-api.ts` **C**: `onInputRequest`, `onInputClosed`, `answerInput` | the window's narrow API |
| coordinator | `src/coordinator/input/broker.ts` **N**: `InputBroker` | holds open requests, expiry, attempts, first answer wins, audit |
| coordinator | `src/coordinator/channels/telegram.ts` **C**: the owner's text goes to the broker before `onText`; request message, Cancel button, deletion, keep-or-cancel buttons; implements `TelegramPromptPort` | Telegram runs in the coordinator |
| coordinator | `src/coordinator/channels/texts.ts` **C** only if the request text builder lives there | texts of the channel |
| coordinator | `src/coordinator/tools/types.ts` **C**: `ToolContext.inputs?: InputPromptPort` | injected, faked by tests (Constitution IV) |
| coordinator | `src/coordinator/agent.ts` **C**: `RunContext.inputs`, passed to `ToolContext`; no tool is added | |
| coordinator | `src/coordinator/index.ts` **C**: builds the broker, wires Telegram, `ParentToCoordinator` `input.answered`, closes everything when Telegram stops | the process entry point |
| main | `src/main/input-sinks.ts` **N**: `registerSink`, `deliver`, `discard` (in memory, one sink per request id) | where the consumers' sinks live |
| main | `src/main/index.ts`, `src/preload/index.ts` **C**: forwards `input.request` and `input.closed` to the window, handles `input:answer`, handles the host request `input.supply`, audits nothing itself | |
| renderer | `src/renderer/src/components/InputRequestCard.tsx` **N**: the desktop card | see §3 UI |
| renderer | `src/renderer/src/App.tsx` (or the component that hosts the approval cards) **C**: mounts the card | |

No new arrow: `shared` stays a leaf; the coordinator never imports `main`; `electron` stays in `main/`. The renderer imports only `shared` types and `window.desktop`.

**UI (console-ui and umbra-ui).** One card, no new component, color, spacing or token. It reuses what `SettingsChangeCard.tsx` already uses: the `mcp-connect` and `mcp-entry` containers (glass surface with `--surface-glass` and `--border-glass`, and the card radius those classes already use), a `type="password"` input styled by `plain-app.css`, `.small.muted` for the explanation, `.badge` for the destination, `Icon` (Lucide, md 24, stroke 1.75: `KeyRound` for a secret), and the app's existing Allow/Deny button pair for "Send" and "Cancel" (`.primary` for Send). States: default, hover = focus (halo), disabled while the field is empty, loading (`aria-busy`) while the answer is sent. Keyboard: Enter sends, Esc is Cancel through `useBack`; the card sits in a `FocusScope` with focus trap off (it is a card in the chat, not a modal). Sounds: `open-modal` when it appears, `select` on Send, `back` on Cancel, `error` if refused. Reduced motion and mute are inherited from the app. All text from `input.*` keys.

## 3. Contracts
Signatures only.

```ts
// shared/input/request.ts
export type InputKind = 'secret' | 'choice' | 'value'
export type InputOutcome = 'given' | 'cancelled' | 'expired'
export type InputOrigin = 'desktop' | 'telegram' | 'whatsapp' | 'voice' | 'remote' | 'company' | 'subagent' | 'unattended'
export const INPUT_LIMITS = { waitMs: 600_000, perDestination: 3 } as const

export interface InputRequestSpec {
  kind: InputKind
  requestId: string                 // created by the consumer's own host (main), never by the model
  label: ToolText                   // what it is for; a dictionary key, never the model's text
  destination: { host: string; slot?: string }   // shown to the person; built by the code that owns the destination
  options?: string[]                // kind 'choice' only
}

export interface OpenRequest { requestId: string; kind: InputKind; surfaces: ('desktop' | 'telegram' | 'whatsapp')[]; openedAt: number }
export interface IncomingMessage { fromOwner: boolean; text: string | null; viaVoice?: boolean; cancelPressed?: boolean }
export type ReplyVerdict = 'secret-reply' | 'cancel' | 'ordinary'
export function decideReply(open: OpenRequest | null, incoming: IncomingMessage): ReplyVerdict
export function canRaise(state: { openInChat: boolean; attemptsForDestination: number }): { ok: true } | { ok: false; reason: 'busy' | 'limit' }
export function channelAllowsSecret(origin: InputOrigin): boolean
export const inputOutcomeText: (outcome: InputOutcome) => ToolText    // the line the thread keeps

// coordinator/tools/types.ts
export interface InputPromptPort {
  /** Resolves when the request is answered, cancelled or expired. Never carries the value. */
  raise(spec: InputRequestSpec, origin: InputOrigin, signal: AbortSignal): Promise<InputOutcome>
}

// coordinator/input/broker.ts
export interface TelegramPromptPort {
  send(spec: InputRequestSpec): Promise<MessageRef | null>          // null: no bound chat or bot stopped
  edit(ref: MessageRef, status: 'answeredElsewhere' | 'expired' | 'cancelled'): Promise<void>
  deleteReply(ref: MessageRef): Promise<boolean>                     // false when Telegram refused
  askKeep(ref: MessageRef): Promise<'keep' | 'cancel' | 'none'>      // after a failed deletion
}
export class InputBroker implements InputPromptPort {
  constructor(deps: { now(): number; after(ms: number, fn: () => void): () => void; emit(message: CoordinatorToParent): void; hostSupply(requestId: string, value: string): Promise<'ok' | 'rejected'>; audit(entry: AuditInput): void; telegram: TelegramPromptPort | null })
  answerFromDesktop(requestId: string, outcome: 'cancelled'): void           // the value never comes here: it went window -> main
  offerTelegramText(chatId: number, messageRef: MessageRef, text: string): Promise<'consumed' | 'ordinary'>
  cancelFromTelegram(requestId: string): void
  closeAll(reason: 'cancelled'): void
}

// shared/types.ts (new variants only)
export interface InputRequestView { requestId: string; kind: InputKind; label: ToolText; destination: { host: string; slot?: string }; options?: string[]; telegramToo: boolean }
// CoordinatorToParent:  { type: 'input.request'; request: InputRequestView } | { type: 'input.closed'; requestId: string; why: InputOutcome | 'answeredElsewhere' }
// ParentToCoordinator:  { type: 'input.answered'; requestId: string; outcome: 'given' | 'cancelled' }   // no value, ever
// HostRequest:          { action: 'input.supply'; requestId: string; value: string }  // reply: ok true = accepted by the sink
// window.desktop:       answerInput(requestId: string, answer: { value: string } | { cancel: true }): Promise<void>  // value goes to main only

// main/input-sinks.ts
export interface InputSink { accept(value: string): Promise<'ok' | 'rejected'>; discard(): void }
export function registerSink(requestId: string, sink: InputSink): void
```

Audit: `input.secret` with `{ channel, outcome, host, slot }` (scalars only).

## 4. Data and persistence
Nothing is persisted: open requests, attempt counters and staged values live in memory and are dropped on close, on Stop, on app exit. No setting is added. No dictionary key holds a value. The thread keeps one line from `inputOutcomeText`.

## 5. Dependency injection
The broker receives the clock, the timer, the emitter, the host-supply function, the audit writer and the Telegram port through its constructor; tests pass fakes (a manual clock, a recording emitter, a fake Telegram port, a spy for every sink the sentinel can reach). `ToolContext.inputs` is optional: a tool that needs it fails with a plain error when it is absent (tests, unattended runs). The Telegram channel receives the broker through `TelegramDeps.inputs`. Main's sink registry is a module with an explicit `reset()` for tests.

## 6. Test strategy
Every test title starts with its AC id. Files: A `tests/input-request.test.ts` (new), B `tests/input-broker.test.ts` (new), C `tests/telegram-input.test.ts` (new, reuses the grammY test bot of `tests/telegram.test.ts`), D `tests/input-secret-adversarial.test.ts` (new), E `tests/whatsapp-input.test.ts` (new, deferred slice), F `tests/settings-tools.test.ts` (existing).

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | A → `AC-1.1 a message from a non-owner is ordinary and the request stays`; C → `AC-1.1 a message from another chat never answers` | a username that was taken by someone else; a group chat |
| AC-1.2 | D → `AC-1.2 a sentinel secret appears in no model call, thread, tool input or result, approval record, audit line, log or error` for each outcome (given, cancelled, expired, refused, deletion failed, sink rejected) | the sentinel inside an error thrown by the sink; the Telegram message edited; the audit `detail` |
| AC-1.3 | A → `AC-1.3 kinds`: only `secret` returns `secret-reply`; a `value` request and a `choice` request return `ordinary` | |
| AC-1.4 | B → `AC-1.4 raise takes no value and resolves given, cancelled or expired`; a spec built with a value property fails the type test and the runtime schema | a label that is raw model text |
| AC-1.5 | B → `AC-1.5 a desktop run shows the desktop card only; a Telegram run shows both and the first answer closes the other` (both orders) | both answers at the same tick |
| AC-2.1 | C → `AC-2.1 the next text from the owner is consumed: no turn, no thread entry, no log line, handed to main` | the text starts with `/`; very long text; text equal to a command word |
| AC-2.2 | A → `AC-2.2 canRaise refuses a second open request in a chat`; B → `AC-2.2 the second raise rejects with busy` | |
| AC-2.3 | C → `AC-2.3 Cancel closes the request, the consumer gets cancelled, the next text is ordinary` | a late Cancel after an answer |
| AC-2.4 | A → `AC-2.4 a null text is ordinary`; C → `AC-2.4 a photo, a voice note (also after transcription), a file and a sticker are not replies and the request stays` | a voice note that transcribes to a password: the transcribed text must NOT be consumed (the voice handler calls `onText`) |
| AC-2.5 | C → `AC-2.5 the request message names the destination and the purpose from the spec and offers the desktop` in both languages | the label key missing in one dictionary fails the parity test |
| AC-2.6 | C → `AC-2.6 every secret request carries the not-encrypted line and the deletion line` in both languages | |
| AC-2.7 | C → `AC-2.7 the reply is deleted before the value is handed over`, `AC-2.7 a failed deletion asks Keep or Cancel and hands over only on Keep`, `AC-2.7 no answer within 10 minutes discards the staged value` | the delete call rejects; Cancel; Keep after expiry |
| AC-3.1 | B → `AC-3.1 a request expires after 10 minutes, the message is edited and the next text is ordinary` (manual clock) | expiry at exactly 600 000 ms and 1 ms before |
| AC-3.2 | A → `AC-3.2 canRaise allows three per destination and refuses the fourth`; B → `AC-3.2 nothing is retried silently` | another run's attempts do not count |
| AC-3.3 | B → `AC-3.3 Stop closes the request, discards the staged value and edits the message` | abort before and after the intercept |
| AC-3.4 | B → `AC-3.4 stopping or unbinding Telegram closes open requests as cancelled`; C → `AC-3.4 a token change` | |
| AC-4.1 | B → `AC-4.1 one input.secret line per outcome with channel, outcome and host; never the value, its length or the text` | the line is scanned for the sentinel and its length |
| AC-4.2 | A → `AC-4.2 inputOutcomeText for each outcome is a dictionary key`; D → thread scan | |
| AC-5.1 | C → `AC-5.1 a choice is inline buttons and only the bound chat answers; the consumer gets the option` | a button press from another chat; a stale button |
| AC-5.2 | E → `AC-5.2 numbers in the self chat answer a choice, other text is ordinary` (deferred slice) | `"1 "`, `"01"`, `"one"` |
| AC-5.3 | B → `AC-5.3 a value request is answered by an ordinary turn` | |
| AC-6.1 | A → `AC-6.1 channelAllowsSecret` table (desktop and telegram true; whatsapp, voice, remote, company, subagent, unattended false); B → `AC-6.1 a refused origin shows nothing and says the person is needed at the desktop` | |
| AC-6.2 | A → `AC-6.2 remote is refused`; the existing `tests/remote-relay-contract.test.ts` stays byte-identical (no protected file changed) | |
| AC-6.3 | F → `AC-6.3 the settings card still stages its secret through settings.apply and no input message is involved`; the existing 041 and 052 tests stay green | |

Pure logic stays in `shared`; the renderer card has no component test (typecheck, lint and a manual run).

## 7. Security and privacy impact
No new tool, so no new `ToolRisk`. A new category of channel-borne secret: on Telegram the value is a message on a third party's servers for a moment (deleted afterwards; if the deletion fails, the person is told and must confirm), and it crosses the coordinator process's memory on its way to `main` (never a model call, a thread, a file, a log or an audit line: adversarial test D). Voice and WhatsApp never take a secret; the phone app does not until the owner approves the protected-layer slice. `docs/security/CONTROLS.md` (a row: a secret reply on a channel), `RISKS.md` (a secret in a third-party chat; a failed deletion), `PRIVACY.md` (what Telegram sees) and `docs/references/ipc-messages.md` are updated in the same PR (tasks T36 to T39).

## 8. Rollout
No setting and no flag: the mechanism is inert until a consumer raises a request (037). Telegram needs the bot on and bound. First run: nothing visible. V-1 (task T0) is a manual check with the owner's real bot and decides the wording of the failed-deletion message; the finding is recorded here when done: _pending_.

Owner-gated: the phone app's secret path would change protected files (at least `src/coordinator/channels/remote/approvals.ts`, `chat.ts` and `src/shared/remote/api.ts`, `wire.ts`) and needs a new frame kind on the encrypted channel; it is task T40, built only if the owner approves it and recomputes the hashes in `tests/support/remote-protected.json`.
