---
status: ready
---

# 054 — Channel input prompts and secret replies

<!-- Written by `planner` on 2026-12-03 after the owner's answer on spec 037 (typed secrets): «contraseña e inputs en telegram» must be solved properly, not inside the browser specs. First a draft with open questions only; then the owner answered «ok a todas las 54» (all ten questions, taking the planner's recommended answers) and «pasa todo a ready y metele»; the status line was flipped to `ready` on his word. Every question of section 8 is ticked and its answer is written into sections 5 and 6. Two small details are the planner's fail-safes, not the owner's words, and are marked "planner's fail-safe" in the criteria: a non-text message is not a secret reply (AC-2.4), and a second request while one is open is refused (AC-2.2). 037 depends on this spec. -->

**Depends on:** [043](../043-channel-contacts-and-trust/spec.md) (who the owner is on each channel), [010](../010-telegram/spec.md), [011](../011-whatsapp/spec.md), [019](../019-voice/spec.md), [026](../026-remote-access/spec.md) and [027](../027-alma-e2e-relay/spec.md) (the phone app), [041](../041-alma-edits-settings/spec.md) (the secret field on the desktop card), [004](../004-approvals/spec.md) (approvals), [022](../022-security-and-privacy/spec.md). **Needed by:** [037](../037-alma-browser-session-and-actions/spec.md) (a secret typed for a web page, and approvals of a browser task started from Telegram).

## 1. Summary
Some things Alma needs from the person cannot be a plain chat message: a password or a code (it must never reach a model or a log), a choice among options, a short value (a date, a number, a name) she must not guess. On the desktop Alma already shows a card with a field for these (041 AC-4.1: a password field whose value goes from the window to `main` and never to the model). This spec decides how a request for a secret, a choice or a value works when the run was started from Telegram (secrets and choices), WhatsApp (choices only), and why voice and, for now, the phone app say "I need you at the desktop": who may answer, how long a request waits, how a secret reply is kept away from the model, the history, the logs and, afterwards, the chat itself.

## 2. Problem and goal
Facts (verified in the repository on 2026-12-03):
- The desktop card with a secret field exists (041 AC-4.1, AC-4.3, AC-4.4, AC-4.5; 052 AC-6.1): the value goes window → `main`, never to the coordinator's history, the model, the log or the audit trail.
- Tools that set secrets or take typed values are not offered on Telegram, WhatsApp, the phone app, voice, company agents or subagents (041 Q7; 052 AC-1.4): there is no secret path on those channels today.
- Telegram approvals exist: an approval message has "Permitir / Rechazar" buttons answered only by the bound chat (010 AC-6.2, AC-6.5); the same message is edited to say it was answered (010 AC-6.3). The Telegram channel runs in the coordinator (`src/coordinator/channels/telegram.ts`), which also holds the bot token.
- Who the owner is on Telegram today: only a private chat that is the bound chat is accepted (`authorizeChat`); 043 will add the numeric `from.id` (043 AC-1.2, not built yet). On WhatsApp the linked account's own self chat (043 AC-1.1); contacts and unknown senders are never the owner and can answer nothing (043 BR-3).
- A message the owner writes on a channel is, today, a normal turn: it goes to the model and is stored in the thread.
- The phone app's server side is a protected layer (`src/coordinator/channels/remote/*`, `src/shared/remote/*`, listed in `tests/support/remote-protected.json`): it cannot be edited without the owner.

Done means: wherever Alma asks the person for a secret on a channel that has a secret path, there is a defined way to answer; a secret never reaches the model, the thread, the logs or the audit trail by that way; the message that carried it is deleted afterwards or the person is told it could not be; and a message from anyone but the owner can never answer it.

## 3. Scope
**In:**
- The kinds of request for input: a secret (never seen by the model), a choice (options), a value (free text).
- How each is shown and answered on Telegram (secret, choice, value), WhatsApp (choice, value) and what stays desktop-only (secrets on WhatsApp, voice and, until the owner approves the protected layer, the phone app).
- Who may answer (owner only, 043), timeouts, retries, cancellation, deleting the reply, what is recorded.
- What the existing desktop secret field gives and what is reused (nothing of it changes).

**Out (and why):**
- What the secret is used for (a web login in 037, a setting in 041, a connector in 052): each spec says where its value goes and which tool asks for it. This spec adds no tool that a model can call by itself; a consumer's tool declares its own `ToolRisk`.
- Password managers, storing secrets for later use: not asked.
- Contacts' and unknown senders' input: they can answer nothing (043 BR-3).
- Company agents' and subagents' runs: not a channel with a person.
- A secret on WhatsApp or by voice, and on the phone app until the owner approves editing the protected remote layer.

## 4. Users and stories
- **US-1** As the owner, I want Alma to ask me for a choice or a value on the channel I am using, so that a task does not stall until I am at the desktop.
- **US-2** As the owner, I want to give a password or a code without it ever reaching a model, the thread, a log or an audit line.
- **US-3** As the owner, I want nobody but me to be able to answer, and the request to expire.
- **US-4** As the owner, I want to be told plainly what each channel can and cannot protect (for example that Telegram is not end-to-end encrypted).
- **US-5** As the maintainer, I want the rule "this message is a secret reply" in a pure, tested function, so that no channel can forward one to a model by mistake.

## 5. Acceptance criteria
Test citations or tags are added when the spec becomes `implemented`; the plan maps every id to a test. `tester` reads only this section and section 6.

### Who answers, and what the model sees (US-2, US-3, US-5)
- **AC-1.1** (US-3) Given a request for input is open and a message arrives from a sender who is not the owner (043), when it arrives, then it is not an answer, the request stays open, and the message follows the rules of 043.
- **AC-1.2** (US-2) Given a secret reply is received on any channel, when it is processed, then its value appears nowhere in a model call, the thread file, a tool input or result, the approval record, the audit trail, the log or an error shown to the person, including when the request is cancelled, expires, fails or is refused.
- **AC-1.3** (US-5) Given a request, then its kind is `secret`, `choice` or `value`; only a `secret` takes the path of group 2; a `value` is an ordinary reply and a `choice` is answered by a button or a number (group 5).
- **AC-1.4** (US-2) Given a consumer (a tool of another spec) raises a request, when it does, then it gives only a label and the destination, never a value; the destination shown to the person (for example a site's origin) is built by the code that owns the destination, never taken from the model; and the consumer gets back only `given`, `cancelled` or `expired` (Q8).
- **AC-1.5** (US-1) Given a request is raised, when the run was started on the desktop, then the card is shown on the desktop only; when the run was started by the owner on Telegram, then the card is shown on the desktop and the request is sent to Telegram at once, the first answer wins and the other is closed (the Telegram message is edited to say it was answered elsewhere, or the desktop card is removed) (Q2, Q8).

### The secret reply on Telegram (US-2, US-3)
- **AC-2.1** (US-2) Given a Telegram secret request is open, when the owner's next text message arrives in the bound chat, then it is the secret reply: it is not forwarded to the model, not stored in the thread and not logged, it is handed to the consumer as the value, and the request closes (Q2, Q3).
- **AC-2.2** (US-3) Given a secret request is open in a chat, when a second request is raised for that chat, then it is refused with an error saying that another request is waiting; one request is open at a time per chat (Q3; the refusal is the planner's fail-safe).
- **AC-2.3** (US-3) Given a request is open, when the owner presses "Cancel" on the request message, then the request closes, nothing is handed to the consumer, the consumer gets `cancelled`, and the owner's next message is ordinary (Q3).
- **AC-2.4** (US-3) Given a request is open, when the owner sends something that is not text (a photo, a voice note, a file, a sticker), then it is not a secret reply: it follows the ordinary route and the request stays open (planner's fail-safe). A command that begins with `/` is not special: the first text message is the reply unless the owner pressed "Cancel".
- **AC-2.5** (US-4) Given the request message is built, then it names what the secret is for and the destination (for example the site), both from the consumer and not from the model, says that the owner can also type it on the desktop, and says what to do (reply with the secret, or press "Cancel"); every string is a dictionary key in `es` and `en` (Q3, Q9).
- **AC-2.6** (US-4) Given any Telegram secret request, then it carries the line that Telegram is not end-to-end encrypted and that the reply message will be deleted afterwards (Q9).
- **AC-2.7** (US-2) Given a secret reply was received, when it has been staged, then the message is deleted from the chat at once; the value is handed to the consumer only after the deletion succeeded; if the deletion fails, Alma tells the owner plainly to delete it themself and that the secret is still in the chat history, and asks for a confirmation with two buttons; "Continue" hands the value over, "Cancel" or no answer within the request's 10 minutes discards it (Q4). While a reply is staged (after the first text and until the request closes), any further text from that chat is consumed and dropped, never forwarded to the model (owner's rule, 2026-12-03: a secret never reaches the model).

### Timeouts and retries (US-3)
- **AC-3.1** (US-3) Given a request waits 10 minutes without an answer, when the time passes, then it closes, the consumer gets `expired`, the request message is edited to say it expired, and the owner's next message is ordinary (Q5).
- **AC-3.2** (US-3) Given a consumer's secret turned out wrong (the site says so), when the consumer needs another, then it raises a new request: nothing is retried silently; at most 3 requests for the same destination per run, and the fourth is refused with an error naming the limit (Q5).
- **AC-3.3** (US-3) Given the run is cancelled (Stop, an abort) while a request is open, when it happens, then the request closes, anything staged is discarded, the consumer gets `cancelled` and the Telegram message is edited to say it was cancelled.
- **AC-3.4** (US-3) Given Telegram stops, is unbound or its token changes while a request is open, when it happens, then the request closes with `cancelled` and anything staged is discarded.

### What is recorded (US-2)
- **AC-4.1** (US-2) Given any secret request outcome (given, cancelled, expired, refused), when it ends, then an audit line `input.secret` is written with the channel, the outcome and the destination's host or slot, and never the value, its length or the message text (Q6).
- **AC-4.2** (US-2) Given the conversation after a secret reply, then the thread keeps only a line that says that a secret was given (or cancelled or expired), written from a dictionary key (Q6).

### Choices and values (US-1)
- **AC-5.1** (US-1) Given a `choice` request on Telegram, when it is shown, then the options are inline buttons answered only by the owner's bound chat; the consumer gets the chosen option and nothing else (Q7).
- **AC-5.2** (US-1) Given a `choice` request in a run the owner started on WhatsApp, when it is shown, then the options are numbered in the owner's self chat and a reply that is exactly one of the numbers is the answer; any other message is ordinary (Q7).
- **AC-5.3** (US-1) Given a `value` request on any channel, when the owner answers, then the answer is an ordinary message that the model sees and the thread keeps; nothing secret is ever asked as a `value`, because the kind `secret` exists (Q7).

### Channels and the desktop (US-1, US-4)
- **AC-6.1** (US-1) Given a `secret` request raised in a run started on WhatsApp, by voice, on the phone app, by a company agent, a subagent or an unattended run, when it is raised, then it is refused before anything is shown, and the result says that the person is needed at the desktop; for a run started on the desktop the card is shown (Q1).
- **AC-6.2** (US-1) Given the phone app, then its secret path is not part of the first build: it needs changes in the protected remote layer, which only the owner approves; until then AC-6.1 applies to it (Q1).
- **AC-6.3** (US-5) Given the desktop secret field of 041 and the connector headers of 052, when this spec is built, then they work exactly as before: their tests keep passing and their IPC does not change (Q10).

## 6. Business rules
- **BR-1** A secret never reaches a model, a thread, a log or an audit line (Constitution V; 006 BR-6; 041 BR-2). This is the rule the rest of the spec serves.
- **BR-2** Only the owner can answer a request for input (043 BR-3). On Telegram today that is the bound private chat; when 043 adds the numeric account id it is both.
- **BR-3** The first answer wins: a request answered on one surface is closed on the other (AC-1.5).
- **BR-4** (Q5) A request waits 10 minutes; at most 3 requests for the same destination per run; a wrong secret is a new request.
- **BR-5** (Q3) One request open at a time per chat; the first text message from the owner after it is the reply unless "Cancel" was pressed; texts that arrive while that reply is staged are dropped, not turns.
- **BR-6** (Q4) A secret reply is deleted from the chat before the value is used; if it cannot be deleted, the owner is told and must confirm.
- **BR-7** (Q6) The audit holds the channel, the outcome and the destination's host or slot, never the value, its length or the text; the thread keeps only that a secret was given.
- **BR-8** (Q1) Channels: Telegram has the secret path and the choice buttons; WhatsApp has numbered choices and no secret path, until a question about what a linked device can delete is answered; voice never takes a secret (a spoken secret is heard and transcribed by a model); the phone app takes a secret only through a field of its own carried on its encrypted channel, and until the owner approves that build it says the person is needed at the desktop.
- **BR-9** (Q9) Every secret request on Telegram says that Telegram is not end-to-end encrypted and that the reply will be deleted.
- **BR-10** (Q8) This spec adds no tool that a model calls on its own. A consumer's tool raises a request with a label and a destination; it declares its own `ToolRisk` in its own spec. Texts are dictionary keys in `es` and `en`; tool results and errors are English (025 BR-17, BR-18).
- **BR-11** (Q10) The desktop paths of 041 and 052 are unchanged; this spec adds channels.

## 7. Constraints and risks
- **Layers touched** (see `docs/architecture.md`): `shared` (the pure decision "is this message the reply of the open request", the request and answer types, the limits, dictionary keys); `coordinator` (the broker that holds the open requests, expiry and first-answer-wins; the Telegram channel intercepts the owner's message before it reaches the agent, sends the request, deletes the reply; a port in `ToolContext` for consumers); `main` (forwards a request to the window and the window's answer to the broker; the consumer's own staging, for 037 the typing into the page); `renderer` (the desktop card already exists; it gains a request that comes from the broker). No new arrow; `electron` stays in `main/`.
- **Protected layer:** `src/coordinator/channels/remote/*` and `src/shared/remote/*` are not edited by this spec. A new variant of a live event or of a host message must be checked against the protected files: if typecheck shows that one of them would have to change, that task stops and goes to the owner. The phone app's secret path (AC-6.2) is such a task.
- **Security / privacy:** a new category of channel-borne secret; a message on a third-party service (Telegram) holds a secret for a moment, and the secret passes through the coordinator process's memory on its way to `main` (never to a model, a log or a file). Updates in the same PR as the build: `docs/security/CONTROLS.md` (a row: a secret reply on a channel), `RISKS.md` (a new row: a secret in a third-party chat, and a failed deletion), `PRIVACY.md` (what Telegram sees), `docs/modules/telegram.md` if it exists or the nearest channel module, `docs/references/ipc-messages.md`.
- **Needs design care** («hay que ver que haga bien»): this is the point where a mistake leaks a password. The adversarial tests of the plan (a sentinel secret that must not appear in any model call, thread, log, audit or error, in every outcome) come before the channel offers the path.
- **To verify before the closing of the Telegram slice:** V-1 the bot can delete the owner's message in a private chat and for how long (a real bot, by hand); V-2 what a WhatsApp linked device can delete (only to decide whether WhatsApp may ever get a secret path; not built here); V-3 what the phone app's relay already encrypts (only to size the owner-gated slice).
- **Platform:** Windows desktop; Telegram needs the network; offline the request closes as `cancelled` (AC-3.4).

## 8. Open Questions
Unchecked items block `ready`. All ten are ticked: the owner said «ok a todas las 54» on 2026-12-03, taking the planner's recommended answers.

- [x] Q1 **Which channels get a secret path at all?** DECIDED (owner, 2026-12-03, recommended): Telegram yes; the phone app yes, with its own encrypted field if the relay can carry it, otherwise desktop only; WhatsApp no, until the delete question is answered; voice never (AC-6.1, AC-6.2, BR-8). The phone app needs edits in the protected remote layer, so it is an owner-gated slice and, until then, desktop only.
- [x] Q2 **How a secret is given on Telegram.** DECIDED (owner, 2026-12-03, recommended): prefer the desktop card when the person is at the desktop; otherwise the channel layer treats the next Telegram message as a secret reply that is never forwarded to the model or logged and is deleted afterwards, with a plain warning; the last resort, Alma typing it herself, is in 037 (AC-1.5, AC-2.1).
- [x] Q3 **How the channel layer knows the next message is the secret.** DECIDED (owner, 2026-12-03, recommended): one request open at a time per chat; the first message from the owner after it is the reply unless "Cancel" is pressed; the request message names the destination from the code, not from the model (AC-2.1 to AC-2.5, BR-5).
- [x] Q4 **Deleting the message.** DECIDED (owner, 2026-12-03, recommended): delete it right after staging; if the deletion fails, Alma says so plainly and the task goes on only if the owner confirms (AC-2.7, BR-6).
- [x] Q5 **Timeouts, retries and who is told.** DECIDED (owner, 2026-12-03, recommended): 10 minutes; a wrong secret is a new request, never retried silently; at most 3 requests for the same field per task (AC-3.1, AC-3.2, BR-4).
- [x] Q6 **What is recorded.** DECIDED (owner, 2026-12-03, recommended): the audit says a secret reply was received on a channel and for which slot or host, never the value, length or text; the thread keeps only "a secret was given" (AC-4.1, AC-4.2, BR-7).
- [x] Q7 **Values and choices (not secrets) on the channels.** DECIDED (owner, 2026-12-03, recommended): choices as buttons on Telegram and numbered replies on WhatsApp; free values as a normal reply the model sees; only the kind `secret` gets the special path (AC-5.1 to AC-5.3).
- [x] Q8 **How a request is raised.** DECIDED (owner, 2026-12-03, recommended): by a consumer's tool that gives only a label and the destination and gets back only given, cancelled or expired; the same request is a desktop card when the person is at the desktop and a channel request otherwise; the first answer wins (AC-1.4, AC-1.5, BR-3, BR-10).
- [x] Q9 **Who explains the limits to the owner.** DECIDED (owner, 2026-12-03, recommended): a plain line on every secret request on Telegram that Telegram is not end-to-end encrypted and that the message will be deleted, in both languages (AC-2.5, AC-2.6, BR-9).
- [x] Q10 **The existing desktop paths.** DECIDED (owner, 2026-12-03, recommended): the desktop card of 041 and the connector headers of 052 keep working unchanged (AC-6.3, BR-11).

## 9. Research notes
- 2026-12-03: the owner asked that «contraseña e inputs en telegram» be solved properly, in a spec of its own, and approved the direction for 037: the desktop when present, the channel layer's secret reply otherwise, and Alma typing it herself only as a last resort. Research of browser agents the same day (ADR 0026): xAI's Grok Bot uses a "Secure Form" that fills values without the model seeing them and may read one-time codes from a connected mailbox; OpenAI's agent stops capturing screenshots while the user types. These are the closest published patterns; neither describes a chat-channel variant.
