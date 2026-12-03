# 054 — Tasks

<!--
One task = one failing test, then the minimum code. `implementer` takes one at a time, top to bottom.
Check a box only when the named test passes and `pnpm run check:fast` is green (a task for a `[gap]` criterion says so and has no test yet).
Test titles carry the AC id: `AC-1.1 …`. Files: A=tests/input-request.test.ts, B=tests/input-broker.test.ts, C=tests/telegram-input.test.ts, D=tests/input-secret-adversarial.test.ts, E=tests/whatsapp-input.test.ts, F=tests/settings-tools.test.ts, S=tests/input-sinks.test.ts (A to E and S are new).
[manual] = a person is needed (the owner's real bot or a real window). [owner] = the task edits a protected file or needs an owner decision: nobody starts it without the owner.
Protected layer: `src/coordinator/channels/remote/*` and `src/shared/remote/*` (the list in `tests/support/remote-protected.json`). No task below edits it except T40, which is [owner]. After every task run `tests/remote-relay-contract.test.ts`: if it turns red, a protected file changed by accident: undo that and stop.
Before every task: `git status`; never overwrite a hunk you did not write. Another spec's files in the working tree are not yours.
-->

Order: Phase 0, then pure rules (T1 to T5), the broker (T6 to T14), Telegram (T15 to T24), the desktop path (T25 to T28), the adversarial proof (T29, T30), the deferred slice (T31), then docs and the owner-gated task.

## Phase 0 — Verify a fact
- [ ] **T0** [manual] (spec §7 V-1, AC-2.7) With the owner's real bot, in a private chat: send a message and delete it from the bot with `deleteMessage`; note whether it works, and how old a message can be. Record the finding in plan §8. If it does not work, stop and tell the owner: AC-2.7 would always take the failed-deletion path.

## Phase 1 — Pure rules (`src/shared/input/request.ts`)
- [x] **T1** (AC-1.1, AC-1.3, AC-2.4, BR-5) Test A › `AC-1.1 decideReply` table fails (non-owner → `ordinary`; owner text with a `secret` request open → `secret-reply`; owner text starting with `/` → `secret-reply`; `text: null` → `ordinary`; a voice-transcribed text (`viaVoice`) → `ordinary`; `cancelPressed` → `cancel`; no open request → `ordinary`; `value` and `choice` kinds → `ordinary`) → implement `decideReply`.
- [x] **T2** (AC-2.2, AC-3.2, BR-4, BR-5) Test A › `AC-2.2 canRaise` and `AC-3.2 canRaise` fail (open in chat → `busy`; 0, 1, 2 attempts → ok; 3 → `limit`) → implement `canRaise` and `INPUT_LIMITS`.
- [x] **T3** (AC-6.1, AC-6.2, BR-8) Test A › `AC-6.1 channelAllowsSecret` table fails (desktop and telegram true; whatsapp, voice, remote, company, subagent, unattended false) → implement `channelAllowsSecret`.
- [x] **T4** (AC-4.2, BR-10) Test `tests/i18n.test.ts` parity (existing) is red for the new keys, and A › `AC-4.2 inputOutcomeText is a dictionary key for each outcome` fails → add `input.*` keys to `src/shared/i18n/es/channels.ts` and `en/channels.ts` (request message, destination line, "or type it on your PC", Cancel, Keep, Not encrypted line, Will be deleted line, expired, answered elsewhere, cancelled, the three outcome lines for the thread, "needs the desktop", "another request is waiting", "limit reached", "deletion failed" with the two buttons) and `inputOutcomeText` in `request.ts`.
- [x] **T5** (glue, BR-10) Add the types of plan §3: `InputRequestView`, the `CoordinatorToParent`, `ParentToCoordinator` and `HostRequest` variants in `src/shared/types.ts`, `answerInput` and the two listeners in `src/shared/desktop-api.ts`, `ToolContext.inputs` in `tools/types.ts`, `RunContext.inputs` in `agent.ts`. Typecheck and the existing tests only; if typecheck shows a protected file must change, stop (T40).

## Phase 2 — The broker (`src/coordinator/input/broker.ts`)
- [x] **T6** (AC-1.4) Test B › `AC-1.4 raise takes no value and resolves given, cancelled or expired` fails (a spec with a stray `value` property is rejected by the runtime schema; the result is only the outcome) → `InputBroker.raise` with a Zod-validated spec.
- [x] **T7** (AC-1.5, BR-3) Test B › `AC-1.5 a desktop run shows the desktop card only; a Telegram run shows both and the first answer closes the other` fails (both orders; answers at the same tick: one wins) → `raise` emits `input.request` (with `telegramToo`), `answerFromDesktop`, `offerTelegramText`, and closes the other surface (`input.closed`, Telegram `edit('answeredElsewhere')`).
- [x] **T8** (AC-3.1, BR-4) Test B › `AC-3.1 a request expires after 10 minutes` fails (manual clock; 599 999 ms still open; 600 000 expires; the Telegram message is edited; the next text is `ordinary`) → timer through the injected `after`.
- [x] **T9** (AC-3.3) Test B › `AC-3.3 Stop closes the request, discards the staged value and edits the message` fails (abort before and after the intercept) → `raise` listens to the signal.
- [x] **T10** (AC-2.2, AC-3.2, BR-4, BR-5) Test B › `AC-2.2 the second raise rejects with busy` and `AC-3.2 nothing is retried silently; the fourth for a destination rejects with the limit` fail (another run's attempts do not count; the counter lives for the run) → use `canRaise` in `raise`.
- [x] **T11** (AC-5.3) Test B › `AC-5.3 a value request is answered by an ordinary turn` fails (the broker does not consume; the consumer gets the outcome when the turn answers it through the consumer's own path) → kind routing in `offerTelegramText`.
- [x] **T12** (AC-6.1) Test B › `AC-6.1 a refused origin shows nothing and says the person is needed at the desktop` fails (whatsapp, voice, remote, unattended, company; nothing emitted, nothing sent) → `channelAllowsSecret` in `raise`.
- [x] **T13** (AC-4.1, BR-7) Test B › `AC-4.1 one input.secret line per outcome` fails (channel, outcome, host or slot; the sentinel value, its length and the text are absent from the entry) → audit in the broker.
- [x] **T14** (AC-3.4) Test B › `AC-3.4 closeAll(cancelled) closes every open request and discards what is staged` fails → `closeAll`.

## Phase 3 — Telegram (`src/coordinator/channels/telegram.ts`)
- [x] **T15** (AC-2.1) Test C › `AC-2.1 the next text from the owner is consumed` fails (no `deps.ask`, no thread entry, no log line, the value reaches `hostSupply` once; the request closes) → in the `message:text` handler call `deps.inputs.offerTelegramText` before `onText`; `onText` itself stays untouched (the voice and photo handlers reuse it).
- [x] **T16** (AC-1.1) Test C › `AC-1.1 a message from another chat never answers` fails (a group chat; a different private chat; a user who now holds an allowed username) → the intercept sits after `check(ctx)`.
- [x] **T17** (AC-2.4) Test C › `AC-2.4 a photo, a voice note (also after transcription), a file and a sticker are not replies and the request stays` fails (a voice note that transcribes to a password reaches the model as today and is NOT consumed) → mark the voice path with `viaVoice` and keep the intercept out of `onVoice` and `onPhoto`.
- [x] **T18** (AC-2.5, AC-2.6) Test C › `AC-2.5 the request message names the destination and purpose and offers the desktop` and `AC-2.6 every secret request carries the not-encrypted and deletion lines` fail in `es` and `en` → `TelegramPromptPort.send` builds the text from the `input.*` keys and the spec; a Cancel inline button with its own callback prefix `ip:`.
- [x] **T19** (AC-2.3) Test C › `AC-2.3 Cancel closes the request and the next text is ordinary` fails (a late Cancel after an answer does nothing) → callback handler for `ip:<id>:cancel`, bound-chat check.
- [x] **T20** (AC-2.7) Test C › `AC-2.7 the reply is deleted before the value is handed over` fails (order asserted on the fake bot and on `hostSupply`) → `deleteReply` then `hostSupply`.
- [x] **T21** (AC-2.7) Test C › `AC-2.7 a failed deletion asks Keep or Cancel and hands over only on Keep` and `AC-2.7 no answer within 10 minutes discards the staged value` fail (delete rejects; Cancel; Keep after expiry does nothing) → `askKeep` with `ip:<id>:keep` and `ip:<id>:drop` buttons, wording from the keys of T4, using what T0 found.
- [x] **T22** (AC-5.1) Test C › `AC-5.1 a choice is inline buttons and only the bound chat answers` fails (a press from another chat; a stale button; the consumer gets the option text only) → choice buttons `ip:<id>:c<n>`.
- [x] **T23** (AC-3.4) Test C › `AC-3.4 a token change, unbinding or stopping Telegram closes open requests` fails → `stop()` and the settings-applied path call `closeAll`.
- [x] **T24** (glue, BR-10) Wire in `src/coordinator/index.ts`: build the broker, pass it in `TelegramDeps.inputs`, handle `input.answered`, pass `inputs` to the run context (with the origin of the run: `telegram` when `thread.channel === 'telegram'`, `desktop` when it is undefined, the others as they come), close everything when Telegram stops. Typecheck, lint, the existing `tests/telegram.test.ts` and `tests/agent.test.ts` stay green.

## Phase 4 — The desktop path
- [x] **T25** (AC-1.4, BR-1) Test S › `AC-1.4 a sink gets the value once and a second delivery is refused; discard drops it` fails (the sink rejecting returns `rejected`; the sentinel is not in the error) → `src/main/input-sinks.ts` (`registerSink`, `deliver`, `discard`, `reset`).
- [x] **T26** (glue) In `src/main/index.ts` and the preload: forward `input.request` and `input.closed` to the window, handle `input:answer` (value → `deliver`; then send `input.answered` without the value), handle the host request `input.supply` through `deliver`. No new logic; typecheck and lint.
- [ ] **T27** [manual] (code written in `src/renderer/src/components/InputRequestCard.tsx` and mounted in `App.tsx`; typecheck and lint green; the manual run in both languages and themes is still to do) (AC-1.5, AC-2.1) `InputRequestCard.tsx` per plan §2 UI, mounted next to the approval cards. Needs a way to see it: add a dev-only trigger in a test harness (not shipped) or wait for 037's tool. Checked in both languages and both themes, keyboard only (Enter sends, Esc cancels), with Stop pressed during it.
- [x] **T28** (AC-1.5) Test B › `AC-1.5 a desktop answer closes the Telegram message and a Telegram answer removes the desktop card` fails if T7 did not cover the cross-closing through the real message types → make it green through `input.closed`.

## Phase 5 — The adversarial proof
- [x] **T29** (AC-1.2, AC-4.2, BR-1) Test D › `AC-1.2 a sentinel secret appears in no model call, thread, tool input or result, approval record, audit line, log or error` fails or passes only because a leak is found and fixed: run one request to every outcome (given, cancelled, expired, refused, deletion failed, sink rejected, Stop) with a recording provider, a thread store, an audit sink and a console spy, and scan all of it for the sentinel and for its length as a number → fix any leak at its cause.
- [x] **T30** (AC-6.3, BR-11) Test F › `AC-6.3 the settings card still stages its secret through settings.apply and no input message is involved` fails → none expected; the existing 041 and 052 tests must stay green. If red, a change in T5 to T26 touched the desktop path: fix the cause.

## Phase 6 — Deferred (no consumer yet: build only when the coordinator says so)
- [ ] **T31** (AC-5.2) Test E › `AC-5.2 numbers in the self chat answer a choice, other text is ordinary` fails (`"1 "`, `"01"`, `"one"`, a message from another JID) → numbered options in `src/coordinator/channels/whatsapp.ts` for a run the owner started there. Secrets on WhatsApp stay refused (AC-6.1).

## Phase 7 — Documents and the owner
- [x] **T32** (AC-2.5, BR-10) Run the i18n ratchets (`tests/i18n-ratchet.test.ts`, `tests/i18n.test.ts`) and fix any hardcoded text the new files introduced.
- [x] **T33** Run `pnpm run check` (the full gate) and `tests/architecture.test.ts`; fix only what this spec caused.
- [x] **T34** Amend the specs that this one touches, each with a note that names 054: 010 (a secret reply and choice buttons on Telegram), 011 (numbered choices, no secret path), 041 (Q7: the secret path now exists on Telegram for tools that take it; the tools of 041 are still not offered there), 022 (controls), 026 (the phone app's secret path is not built).
- [x] **T35** Update the index in `.specify/specs/README.md` (the 054 row) and set the status text there.
- [x] **T36** `docs/security/CONTROLS.md`: a row «a secret reply on a channel» (what protects it: the pure decision, never a turn, deleted, audited without the value).
- [x] **T37** `docs/security/RISKS.md`: a new row for a secret in a third-party chat and for a failed deletion, with the residual said plainly.
- [x] **T38** `docs/security/PRIVACY.md`: what Telegram sees (the message for a moment) and that the audit holds no value.
- [x] **T39** `docs/references/ipc-messages.md` (the new messages) and the nearest channel module in `docs/modules/` (how a request flows).
- [ ] **T40** [owner] The phone app's secret path (AC-6.2, BR-8). Ask the owner: do they approve editing protected files (at least `channels/remote/approvals.ts`, `chat.ts`, `shared/remote/api.ts`, `wire.ts`) and a new frame kind on the encrypted channel? If yes, write a sub-plan first. If no, nothing changes: the phone app says the person is needed at the desktop.
