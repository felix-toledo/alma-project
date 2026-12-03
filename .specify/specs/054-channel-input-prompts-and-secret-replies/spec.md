---
status: draft
---

# 054 — Channel input prompts and secret replies

<!-- Written by `planner` on 2026-12-03 after the owner's answer on spec 037 (typed secrets): «contraseña e inputs en telegram» must be solved properly, not inside the browser specs. This spec is a draft with open questions only: the owner has not described the behavior yet, and no business rule here is decided. Everything marked (Qn) is the planner's RECOMMENDED answer. 037 depends on this spec being decided before 037 can be `ready`. There is no plan.md or tasks.md while this is `draft` (`tests/specs.test.ts`; Constitution I). -->

**Depends on:** [043](../043-channel-contacts-and-trust/spec.md) (who the owner is on each channel), [010](../010-telegram/spec.md), [011](../011-whatsapp/spec.md), [019](../019-voice/spec.md), [026](../026-remote-access/spec.md) and [027](../027-alma-e2e-relay/spec.md) (the phone app), [041](../041-alma-edits-settings/spec.md) (the secret field on the desktop card), [004](../004-approvals/spec.md) (approvals), [022](../022-security-and-privacy/spec.md). **Needed by:** [037](../037-alma-browser-session-and-actions/spec.md) (a secret typed for a web page, and approvals of a browser task started from Telegram).

## 1. Summary
Some things Alma needs from the person cannot be a plain chat message: a password or a code (it must never reach a model or a log), a choice among options, a short value (a date, a number, a name) she must not guess. On the desktop Alma already shows a card with a field for these (041 AC-4.1: a password field whose value goes from the window to `main` and never to the model). On Telegram, WhatsApp, voice and the phone app there is no such card. This spec decides how a request for a value, a choice or a secret works on each channel, who may answer it, how long it waits, and how a secret is kept away from the model, the history, the logs and the chat itself.

## 2. Problem and goal
Facts (verified in the repository on 2026-12-03):
- The desktop card with a secret field exists (041 AC-4.1, AC-4.3, AC-4.4, AC-4.5; 052 AC-6.1): the value goes window → `main`, never to the coordinator's history, the model, the log or the audit trail.
- Tools that set secrets or take typed values are not offered on Telegram, WhatsApp, the phone app, voice, company agents or subagents (041 Q7; 052 AC-1.4): there is no secret path on those channels today.
- Telegram approvals exist: an approval message has "Permitir / Rechazar" buttons answered only by the bound chat (010 AC-6.2, AC-6.5); the same message is edited to say it was answered (010 AC-6.3).
- The owner on Telegram is the bound chat plus the numeric `from.id` (043 AC-1.2); on WhatsApp the linked account's own self chat (043 AC-1.1); contacts and unknown senders are never the owner and can answer nothing (043 BR-3).
- A message the owner writes on a channel is, today, a normal turn: it goes to the model and is stored in the thread.

Done means: wherever Alma asks the person for something that must not be guessed, there is a defined way to answer on that channel; a secret never reaches the model, the thread, the logs or the audit trail by that way; and a message from anyone but the owner can never answer it.

## 3. Scope
**In:**
- The shapes of a request for input: a value (free text), a choice (options), a secret (never seen by the model).
- How each is shown and answered on Telegram, WhatsApp, voice and the phone app, and what stays desktop-only.
- Who may answer (owner only, 043), timeouts, retries and cancellation, the answer's lifetime in the chat, and what is recorded.
- What the existing desktop secret field and approval buttons give and what is reused.

**Out (and why):**
- What the secret is used for (a web login in 037, a setting in 041, a connector in 052): each spec says where its value goes.
- Passwords managers, storing secrets for later use: not asked.
- Contacts' and unknown senders' input: they can answer nothing (043 BR-3).
- Company agents' and subagents' runs: not a channel with a person.

## 4. Users and stories
- **US-1** As the owner, I want Alma to ask me for a value or a choice on the channel I am using, so that a task does not stall until I am at the desktop.
- **US-2** As the owner, I want to give a password or a code without it ever reaching a model, the thread, a log or an audit line.
- **US-3** As the owner, I want nobody but me to be able to answer, and the request to expire.
- **US-4** As the owner, I want to be told plainly what each channel can and cannot protect (for example that Telegram is not end-to-end encrypted).
- **US-5** As the maintainer, I want the rule "this answer is a secret reply" in a pure, tested function, so that no channel can forward one to a model by mistake.

## 5. Acceptance criteria
Placeholders only; the criteria are written when the owner answers the questions. Each answered question becomes `AC-n.n` with failure paths (a wrong sender, a late answer, a deleted message, an aborted run, offline).

- **AC-1.1** (US-3) Given a request for input is open and a message arrives from a sender who is not the owner (043), when it arrives, then it is not an answer, the request stays open, and the message follows the rules of 043.
- **AC-1.2** (US-2) Given a secret reply is received on any channel, when it is processed, then its value appears nowhere in a model call, the thread file, a tool input or result, the approval record, the audit trail, the log or an error shown to the person. [shape only: the channels it covers depend on Q1 to Q8]

## 6. Business rules
- **BR-1** A secret never reaches a model, a thread, a log or an audit line (Constitution V; 006 BR-6; 041 BR-2). This is the rule the rest of the spec serves.
- **BR-2** Only the owner can answer a request for input (043 BR-3).
- **BR-3** Anything beyond these two is an open question below, not an `if`.

## 7. Constraints and risks
- **Layers touched** (see `docs/architecture.md`), to be confirmed in the plan: `shared` (the pure "is this a secret reply" decision, the request and answer types, dictionary keys), `main` (the channel layer of Telegram and WhatsApp holds a pending request and consumes the next owner message; the staged value; the host request that delivers it), `coordinator` (a way for a tool to ask for input without receiving the value), `renderer` (the desktop card already exists).
- **Security / privacy:** a new category of channel-borne secret; a message on a third-party service (Telegram, WhatsApp) may hold a secret for a moment. Updates in the same PR as the build: `docs/security/CONTROLS.md`, `RISKS.md` (a new row: a secret in a third-party chat), `PRIVACY.md` (what Telegram or WhatsApp see), the channel modules in `docs/modules/`.
- **Needs design care** («hay que ver que haga bien»): this is the point where a mistake leaks a password. The plan must be proven by adversarial tests (a secret reply that reaches the model is a failing test) before any channel offers it.
- **Platform:** Telegram bots and WhatsApp linked devices have different abilities to delete a message and to prove who sent it; these are facts to verify in the plan before the questions below are closed (V-1: can the bot delete the owner's message in a private chat and for how long; V-2: what WhatsApp's linked device can delete; V-3: what the phone app's relay already encrypts).

## 8. Open Questions
Unchecked items block `ready`. Plain question first, then the planner's recommended answer.

- [ ] Q1 **Which channels get a secret path at all?** Telegram, WhatsApp (your own chat), voice and the phone app. A password must never be spoken aloud to a voice assistant or typed where the model sees it. ➡️ **Telegram: yes (Q2 to Q6); phone app: yes, with its own encrypted field if the relay can carry it, otherwise desktop only; WhatsApp: no, until the delete question (V-2) is answered; voice: never**: a spoken secret is heard and transcribed by a model, so voice always says "I need you at the desktop".
- [ ] Q2 **How a secret is given on Telegram.** The owner has asked that this be solved properly. The options: (1) the channel layer treats your next Telegram message as a secret reply: it is never forwarded to the model, never logged, and the message is deleted from the chat afterwards, with a plain warning that Telegram is not end-to-end encrypted; (2) the card asks you to type it on the desktop; (3) as the last resort, you tell Alma the secret in the chat and she types it herself, which means it passes through the model. ➡️ **Prefer (2) when the desktop is there; (1) otherwise; (3) only if you are stuck and say so**: as you decided for 037 (2026-12-03). This spec still has to settle how (1) works exactly (Q3 to Q6).
- [ ] Q3 **How the channel layer knows the next message is the secret.** Alma sends a request message saying what is needed and for which site or setting, and the next message from you in that chat (from the bound chat and your numeric account, 043 AC-1.2) is the reply. What if you write something else first, two requests are open, or the reply is empty? ➡️ **One request open at a time per chat; the first message from you after the request is the reply, unless you press "Cancel"; a message that is not meant as the secret is your mistake to cancel, never forwarded.** The request message names the site (taken from `main`, not from the model).
- [ ] Q4 **Deleting the message.** The secret reply must disappear from the chat afterwards. If Telegram does not allow deleting it (too old, a limit), what then? ➡️ **Delete it right after Alma has staged it; if the deletion fails, Alma tells you plainly to delete it yourself and warns that the secret is still in the chat history; the task still goes on only if you confirm.** (Verify V-1 first.)
- [ ] Q5 **Timeouts, retries and who is told.** How long does a request wait, and what if the value is wrong (the site says "wrong password")? ➡️ **10 minutes like the browser's hand-over (037 AC-3.7); on expiry the request is closed and a later message is an ordinary message; a wrong secret is a new request, never retried silently; at most 3 requests for the same field per task.** (The numbers are a recommendation: they mirror 037's limits.)
- [ ] Q6 **What is recorded.** ➡️ **The audit line says that a secret reply was received on a channel and for which slot or site (host), never the value, the length or the message text; the thread keeps only "a secret was given".**
- [ ] Q7 **Values and choices (not secrets) on the channels.** A request for a date or a name is not secret: it can be an ordinary message the model sees. A choice can be buttons on Telegram. ➡️ **Choices as buttons on Telegram and as numbered replies on WhatsApp; free values as a normal reply that the model sees and the thread keeps; only the request type "secret" gets the special path**, so nothing secret is ever asked as a "value".
- [ ] Q8 **How a request is raised.** ➡️ **By a tool that takes only a label and the destination (never a value), builds the request in `main` and returns only "given", "cancelled" or "expired" to the model; the same request shows as the desktop card when the person is at the desktop (041 AC-4.1) and as the channel request otherwise; the first answer wins and the other is closed.**
- [ ] Q9 **Who explains the limits to the owner.** ➡️ **A plain line on the request: "Telegram is not end-to-end encrypted; the message will be deleted afterwards", shown on every secret request on Telegram, with dictionary keys in both languages.**
- [ ] Q10 **The existing desktop paths.** The desktop card of 041 and the connector headers of 052 keep working unchanged. ➡️ **Yes: this spec adds channels, it does not change the desktop field.**

## 9. Research notes
- 2026-12-03: the owner asked that «contraseña e inputs en telegram» be solved properly, in a spec of its own, and approved the direction for 037: the desktop when present, the channel layer's secret reply otherwise, and Alma typing it herself only as a last resort. Research of browser agents the same day (ADR 0026): xAI's Grok Bot uses a "Secure Form" that fills values without the model seeing them and may read one-time codes from a connected mailbox; OpenAI's agent stops capturing screenshots while the user types. These are the closest published patterns; neither describes a chat-channel variant.
