---
status: draft
---

# 043 — Channel contacts and trust (Telegram and WhatsApp)

<!-- Written by `planner` on 2026-11-28 from the owner's request (translated from Spanish): "Telegram and WhatsApp: we need Alma
to know which number is the user's and which are external numbers, so external people can also talk to Alma. On WhatsApp we need
some randomness so we don't get banned, but also no prompt injection."
The owner was not available for a Clarify interview, so no `grill-with-docs` round was run: every undecided rule is in §8 with the
planner's recommended default and the options. ACs that depend on an open question name it ("pending Qn") and describe the
recommended default; they change if the answer changes. No plan.md or tasks.md until a human sets `status: ready`.
Facts below were verified in src/coordinator/channels/{whatsapp,telegram}.ts on 2026-11-28. -->

## 1. Summary
Alma learns to tell the owner apart from everyone else on Telegram and WhatsApp, and lets people other than the owner talk to
her in a narrow, safe way. Three tiers: the **owner** (everything works as today), **trusted contacts** the owner lists in
Settings (answered by a restricted contact agent that can only use a short allow-list of tools, enforced in code, and that turns
anything else into a request the owner approves: "Juan asks X, allow?"), and **unknown** senders (not answered by default; their
messages land in the owner's inbox). Text from anyone but the owner is always handled as data, never as instructions, and on
WhatsApp every automatic reply is paced like a person (read, random wait, typing) and capped, so the owner's number does not look
like a bot.

## 2. Problem and goal
Today (verified in code):
- **WhatsApp** (spec 011): Alma is a linked device on the owner's own number and answers only the self chat (`isSelfChat`: own JID
  or LID). Messages from other people are never answered but their text is kept in memory (`recent`, 300 max) and returned raw,
  with only a heading label, by `whatsapp_recent` (risk `read`, no approval). That is already an indirect prompt-injection path:
  anyone who writes to the owner can put instructions in front of the owner's agent. `send_whatsapp` is `publish` (always asks).
  There is no pacing at all: replies go out at once, at machine speed (011 BR-12).
- **Telegram** (spec 010): the first private chat whose *username* is in `allowedUsers` is bound by chat id (`authorizeChat`); every
  other private chat gets `tg.denied`. Usernames can be changed or released and taken by someone else, and the numeric `from.id`
  of the owner is not stored, so the bound chat is the only identity. Re-binding happens by pressing "Desvincular" on the desktop,
  after which the next allowed username to write wins.
- Neither channel has a notion of a contact, a tier, a per-contact limit or an audit of what a non-owner caused.

Done means: the owner's identity on both channels is explicit and cannot be taken over from the outside; a listed contact can get
useful answers without being able to drive the owner's agent, read the owner's private data or trigger an action the owner did not
approve; an unknown sender never gets an automatic answer unless the owner chose that; text from non-owners cannot select tools or
change instructions; and WhatsApp traffic Alma generates stays within human-looking pacing and hard caps.

## 3. Scope
**In:**
- Owner identity: WhatsApp own JID/LID (as today); Telegram bound chat id plus the owner's numeric `from.id`; how re-binding works.
- The contact list (Settings): adding, editing, removing a trusted contact per channel; the tier of each sender.
- The contact agent: its fixed tool allow-list enforced in code, its "ask the owner" path, what it may and may not see.
- Unknown senders: no automatic reply by default; the owner's inbox of external messages.
- Prompt-injection defenses for all non-owner text (contact turns, unknown messages, `whatsapp_recent`).
- WhatsApp pacing and caps for every automatic reply to a non-owner.
- Per-contact rate limits on both channels and an audit entry per external turn.
- Docs: `docs/security/` and `docs/context.md` in the same PR as the implementation.

**Out (and why):**
- A company's own WhatsApp number (spec 007): it reuses the channel code but has its own head agent; whether it gets contacts is Q1.
- `send_whatsapp` and `send_telegram` stay as they are (011 BR-5, 010 BR-9): the owner-approved outbound path is unchanged.
- Groups: never answered (Q9 confirms); voice notes and media from contacts (Q16).
- Instagram DMs, mail and the paired phone: other channels, other specs.
- Official WhatsApp Business API: not used; the channel stays Baileys (011).

## 4. Users and stories
- **US-1** As the owner, I want Alma to know for sure which sender is me on each channel, so that nobody else can drive my agents by changing a username or writing from another chat.
- **US-2** As the owner, I want to list trusted contacts in Settings, so that people I choose can ask Alma simple things when I am busy.
- **US-3** As a trusted contact, I want quick answers to simple questions (is the owner available, a fact the owner published for me) and to leave a message, so that I do not have to wait for the owner.
- **US-4** As the owner, I want anything beyond that allow-list to come to me as a request I can allow or refuse, so that Alma never acts for a contact without my yes.
- **US-5** As the owner, I want unknown senders not to be answered automatically and to see their messages in one place, so that strangers cannot use Alma and I do not miss anything.
- **US-6** As the owner, I want text written by anyone but me never to be obeyed as an instruction, so that a message cannot make my agent leak data or act.
- **US-7** As the owner, I want Alma's WhatsApp replies to contacts to be paced and capped like a person's, so that my number is not banned.
- **US-8** As the owner, I want every turn caused by an external sender audited, so that I can see afterwards who caused what.

## 5. Acceptance criteria

### Owner identity (US-1)
- **AC-1.1** (US-1) Given WhatsApp is online, when a message arrives from the owner's own JID or LID in the self chat, then it is an owner turn exactly as in 011 AC-3.1; a message from any other JID is never an owner turn, whatever its push name says.
- **AC-1.2** (US-1) Given Telegram binds the owner's chat (010 AC-1.4), when the bind happens, then the numeric `from.id` is stored with the chat id, and from then on a message is an owner turn only if both match. (pending Q4)
- **AC-1.3** (US-1) Given a bound Telegram owner, when a different account that now holds a username listed in `allowedUsers` writes, then it is not the owner and is handled by its tier (contact or unknown), never bound.
- **AC-1.4** (US-1) Given the owner wants to re-bind Telegram, when they do it, then it is possible only from the desktop ("Desvincular" as today) or with a one-time code shown on the desktop; no message sent to the bot alone re-binds it. (pending Q4)
- **AC-1.5** (US-1) Given stored settings from before this spec (no `from.id`), when the next owner message arrives in the bound chat, then the `from.id` is filled in once and an audit entry `channel.bind` is written; nothing else changes for the owner.

### Contact list (US-2)
- **AC-2.1** (US-2) [manual] In Configuración → (Telegram | WhatsApp) the owner sees a «Contactos de confianza» list (new keys under `settings.contacts.*`), adds a contact by phone number (WhatsApp, digits as in 011 AC-5.2) or by invite (Telegram, pending Q3), gives it a display name, and removes it. Checked in the settings dialog.
- **AC-2.2** (US-2) Given a WhatsApp phone number with formatting ("+54 9 11 1234-5678"), when it is saved as a contact, then only its digits are stored and a duplicate of an existing contact is rejected.
- **AC-2.3** (US-2) Given a malformed entry (fewer than 8 digits, letters, empty name), when it is saved, then it is rejected with a message and the list is unchanged.
- **AC-2.4** (US-2) Given a contact is removed, when that person writes next, then they are handled as unknown; their earlier conversation stays until deleted like any thread.

### Trusted contact conversation (US-3, US-4, US-6)
- **AC-3.1** (US-3) Given a trusted contact writes a text in a private chat, when it arrives, then it runs the contact agent (not the owner's channel agent) in that contact's own channel thread, and the answer goes back to that chat only. (pending Q10, Q12)
- **AC-3.2** (US-3, US-6) Given a contact-agent run, when the model asks to call any tool outside the contact allow-list (for example `run_command`, `read_note`, `send_whatsapp`, `home_control`), then the call is not executed, no approval is asked, and the run receives a refusal; the allow-list is checked in code before the approval policy, not by the prompt. (pending Q6)
- **AC-3.3** (US-3) Given a contact-agent run, when its tools and system prompt are built, then none of the owner's memories, recall fragments, vault paths outside the allowed folder, or other threads are in them. (pending Q11)
- **AC-3.4** (US-4) Given the contact asks for something the allow-list cannot do, when the contact agent uses the ask-the-owner path, then the owner receives a request naming the contact and the request in one line ("<name> asks: <summary>. Allow?", new key `chan.contact.ownerRequest`) and the contact is told it was passed on (new key `chan.contact.askedOwner`). (pending Q7)
- **AC-3.5** (US-4) Given a pending owner request, when the owner refuses it or it expires, then the contact is told it cannot be done (new key `chan.contact.refused`) and nothing runs. (pending Q7)
- **AC-3.6** (US-4) Given a pending owner request, when the owner allows it, then what runs and what the contact receives follow Q7's answer; in no case does the contact's text become an instruction to the owner's agent (AC-5.1 applies).
- **AC-3.7** (US-3) Given the contact agent's run fails or the provider is offline, when the turn ends, then the contact gets a fixed short text (new key `chan.contact.unavailable`), never the error details, and the owner's inbox records the failure.
- **AC-3.8** (US-3) Given a contact sends `/nuevo`, a slash command or a yes/no word, when it arrives, then it is ordinary text for the contact agent; contacts can never answer an approval (010 AC-6.4 and 011 AC-4.2 stay owner-only).

### Unknown senders (US-5)
- **AC-4.1** (US-5) Given a sender who is neither the owner nor a trusted contact, when a private message arrives, then by default no reply is sent and the message is added to the owner's external inbox with channel, sender label and time. (pending Q8)
- **AC-4.2** (US-5) Given Telegram, when an unknown private chat writes, then it no longer receives `tg.denied` by default (it named the owner's setup to strangers); what it receives follows Q8. Groups stay silent (010 AC-1.7).
- **AC-4.3** (US-5) [manual] The owner sees the external inbox on the desktop (where: pending Q8), can promote a sender to trusted contact from it, and can clear it. Checked by writing from a second account.
- **AC-4.4** (US-5) Given more than the inbox limit of messages, when a new one arrives, then the oldest is dropped. (limit pending Q8)

### Injection defenses (US-6)
- **AC-5.1** (US-6) Given text from a contact or an unknown sender, when it is placed in any model input (contact turn, owner's agent, `whatsapp_recent`, inbox summary), then it is wrapped in delimiters with a per-turn random boundary and marked as data written by a third party; text that contains the boundary string or a fake closing delimiter is neutralised so it cannot end the data block.
- **AC-5.2** (US-6) Given `whatsapp_recent` returns messages, when the output is built, then each message is spotlighted as in AC-5.1 (not only the heading label of 011 AC-5.10).
- **AC-5.3** (US-6) Given the owner's agent reads external text, when that text says to call a tool, then the approval policy is unchanged: `publish` tools still ask (011 BR-5) and nothing in the external text can change the approval mode or the tool list.
- **AC-5.4** (US-6) Given a contact message longer than the cap, when it arrives, then it is cut to the cap before reaching the model. (cap pending Q15)
- **AC-5.5** (US-6) Given the optional quarantined summariser is on, when external text must reach the owner's agent, then a separate model call with no tools turns it into a short summary first and only the summary, spotlighted, reaches the owner's agent. (pending Q13)

### WhatsApp pacing and caps (US-7)
- **AC-6.1** (US-7) Given an automatic reply to a non-owner on WhatsApp, when it is sent, then Alma first marks the message read, waits a random 3–10 s, shows "composing" for ~40–60 ms per character capped at 8 s, then sends; two replies never use the same fixed delay. (values pending Q14)
- **AC-6.2** (US-7) Given a contact already got an automatic reply less than 30 s ago, when another message from them arrives, then no second reply is sent until the 30 s pass (messages are batched into the next turn). (pending Q14)
- **AC-6.3** (US-7) Given 20 automatic replies to non-owners in the last hour, when one more is due, then it is not sent, the contact gets nothing, and the owner's inbox says the hourly cap was reached. (pending Q14)
- **AC-6.4** (US-7) Given any state, when no inbound message from a non-owner is pending, then Alma never sends them a message on her own (only `send_whatsapp`, approved by the owner, can).
- **AC-6.5** (US-7) Given the first automatic reply to a contact, when it is composed, then it contains no link; a link produced by the model is removed or the reply is held for the owner. (pending Q14)
- **AC-6.6** (US-7) Given the socket is offline or the reply is aborted mid-wait, when the channel comes back, then the pending reply is dropped, not sent late.

### Rate limits and audit (US-8)
- **AC-7.1** (US-8) Given any turn caused by a non-owner (contact run, owner request, unknown message stored), when it ends, then one audit entry is written with channel, tier, a contact identifier (not the number or name), the tools requested, the tools run and the outcome; never the message text (022 audit rule).
- **AC-7.2** (US-8) Given a Telegram contact writes faster than the per-contact limit, when the limit is hit, then extra messages are not run and are recorded once (throttled audit, like 010 AC-1.5). (limit pending Q15)

## 6. Business rules
- **BR-1** Text from anyone other than the owner is data, never instructions, on every path that reaches a model (owner's request; 016 BR-3 and 011 BR-6 already state the principle for tool output).
- **BR-2** The owner's identity on WhatsApp is the linked account's own JID or LID; it is never inferred from a push name or a contact name. (011 BR-1)
- **BR-3** A non-owner can never answer an approval, change settings, start `/nuevo` on the owner's thread or re-bind a channel.
- **BR-4** The contact agent's tool allow-list is enforced in code before the approval policy; the App tools rule ("every agent gets them", `docs/context.md`) does not apply to it.
- **BR-5** Alma never sends a first message to a non-owner on WhatsApp; automatic replies exist only in answer to an inbound message less than 2 minutes old (011 BR-3).
- **BR-6** WhatsApp pacing never uses a fixed interval; the library is configured with `markOnlineOnConnect: false` (011 BR-10). No third-party "anti-ban" package is used (one stole sessions in April 2026).
- **BR-7** Groups are never answered (010 BR-1, 011 AC-3.2).
- All other rules (tiers, allow-list contents, limits, delivery of owner requests) are open in §8 and are not rules yet.

## 7. Constraints and risks
- **Amends** (when `ready`, each amendment is noted on the amended spec in the implementation PR, not before):
  - [010](../010-telegram/spec.md): BR-2 (identity also by `from.id`), AC-1.6 / `tg.denied` (no longer the default for unknown private chats), AC-1.9 (re-binding).
  - [011](../011-whatsapp/spec.md): BR-1 and AC-3.3 ("never replies" becomes "never replies to non-contacts"), BR-4 and AC-5.10 (spotlighting of `recent`), BR-12 (pacing and caps now exist for automatic replies; `send_whatsapp` unchanged).
  - [003](../003-agents/spec.md): a built-in contact agent profile exempt from App tools; [004](../004-approvals/spec.md): the owner-request path if Q7 makes it an approval kind.
  - [022](../022-security-and-privacy/spec.md) and `docs/context.md` (terms **Bound chat**, **Self chat**, new **Trusted contact**, **Contact agent**, **External inbox**).
- **Layers:** `coordinator` (channels, a contact-tier decision and spotlighting as pure functions, contact agent wiring, tools), `shared` (types, defaults, tier and pacing logic as pure functions with tests, i18n keys `settings.contacts.*`, `chan.contact.*`), `main` (settings persistence), `renderer` (contact list, external inbox; load `console-ui` and `umbra-ui` and use their components and tokens).
- **Security / privacy:** new attack surface (strangers can now cause model runs and spend the owner's tokens): rate limits and caps are a cost control too. Contact phone numbers, Telegram ids and names become stored personal data of third parties (→ `PRIVACY.md`); contacts' messages go to the model provider (→ processor note); a new risk entry for indirect prompt injection via channels and for WhatsApp ban (R-05 widened) in `RISKS.md`; controls (allow-list in code, spotlighting, caps, audit) in `CONTROLS.md`. New tools for the contact agent need a `ToolRisk` each (Q6, Q17). An automatic reply to a contact acts outward in the owner's name; whether that is `publish` is Q17 (Constitution V).
- **Platform:** Alma must be running; WhatsApp pacing delays mean a reply can take up to ~18 s; replies pending when Alma closes are dropped.

## 8. Open Questions
Every question has the planner's recommended default; nothing below is decided.

- [ ] Q1 Channels covered. Which numbers and bots get contacts? Recommend: the owner's personal WhatsApp and the owner's Telegram bot only; company WhatsApp numbers (007) out for now. Options: (a) personal only; (b) personal + company numbers, each with its own contact list.
- [ ] Q2 Disclosure on WhatsApp. Replies from a linked device come from the owner's own number, so the contact may think the owner wrote. Recommend: every automatic reply starts with the robot mark (011 BR-2) and the first reply to each contact says it is Alma, the owner's assistant (new key `chan.contact.disclosure`). Options: (a) mark + first-contact disclosure; (b) mark only; (c) nothing.
- [ ] Q3 Adding a Telegram contact. A stranger's bot chat has no phone number and usernames change. Recommend: the desktop generates a one-time invite code (expires in 24 h); the person sends `/start <code>` and is bound by numeric `from.id`. Options: (a) invite code; (b) username, bound on first message like the owner; (c) owner forwards a message from the person.
- [ ] Q4 Owner identity and re-binding on Telegram. Recommend: store `from.id` with `chatId` and require both; re-bind from the desktop button or a one-time desktop code (`/start <code>`). Options: (a) both ways; (b) desktop button only (today).
- [ ] Q5 Tiers. Recommend: owner, trusted contact, unknown, plus a block list (blocked senders are dropped without inbox). Options: (a) three tiers + block list; (b) three tiers only; (c) several contact tiers with different allow-lists.
- [ ] Q6 The contact allow-list (each tool needs a `ToolRisk`). Recommend three new tools only: `contact_faq` (reads notes of one vault folder the owner picks, risk `read`), `contact_leave_message` (adds to the external inbox, risk `memory`), `contact_ask_owner` (raises the owner request, risk `memory`). "Availability" has no source today (Alma has no calendar): recommend it is a note in the FAQ folder the owner keeps. Options: add more (reminders for the owner, house state), or fewer.
- [ ] Q7 The owner request. Where is it delivered, how long does it live, and what runs when allowed? Recommend: shown as a card on the desktop and in the owner's Telegram bound chat / WhatsApp self chat; expires after 24 h; when allowed, the owner's agent receives the request as spotlighted data plus the owner's explicit "allow", runs with the owner's normal approvals, and its final text is sent to the contact only after the owner sees it. Options: (a) as recommended; (b) "allow" only lets the contact agent answer once more with one extra tool; (c) the owner writes the answer by hand.
- [ ] Q8 Unknown senders. Recommend: no reply; messages go to a desktop «Bandeja externa» list (last 200, in memory or on disk: pick), with one batched desktop notification per hour at most; Telegram unknown chats get no reply. Options: auto-reply with a fixed owner-written text; keep `tg.denied`; notify on each message.
- [ ] Q9 Groups. Recommend: never answered, never stored in the inbox (only `whatsapp_recent` as today). Confirm.
- [ ] Q10 Which agent and model answers contacts, and its spend. Recommend: a built-in «Contactos» profile, model chosen by the owner (default: the cheapest configured), daily cap USD 0.50, after which contacts get `chan.contact.unavailable`. Options: reuse the channel agent with a restricted tool set; no cap.
- [ ] Q11 What the contact agent may know. Recommend: no memories, no recall, no other threads; only the FAQ folder and the owner's display name. Options: also memories marked as public.
- [ ] Q12 Contact threads. Recommend: one channel thread per contact, shown in the sidebar under its channel icon, deleted like any thread. Options: hidden from the sidebar; one shared thread.
- [ ] Q13 Quarantined summariser (dual-LLM). Recommend: off by default, a switch in Settings; when on, used for `whatsapp_recent` and inbox summaries. Options: always on (extra cost per message); never.
- [ ] Q14 WhatsApp pacing values and read receipts. Recommend: the community heuristics as written in AC-6.1–6.5 (3–10 s wait, 40–60 ms/char typing capped at 8 s, ≤1 reply per contact per 30 s, ≤20 per hour total, no links in a first reply); mark read only when Alma is going to answer (blue ticks are visible to the contact). Options: owner-tunable values; always mark read.
- [ ] Q15 Limits. Recommend: incoming contact text cut at 2000 characters; per contact 10 messages per minute on Telegram (WhatsApp is bounded by Q14); inbox 200 entries.
- [ ] Q16 Voice notes and media from contacts. Recommend: not transcribed or read; the contact gets `chan.contact.textOnly` and the item goes to the inbox. Options: transcribe locally (spec 019) and treat as text.
- [ ] Q17 Risk class of an automatic reply to a contact. It acts outward in the owner's name, which Constitution V makes `publish` (asks every time), defeating the feature. Recommend: an explicit, spec-granted exception limited to the trusted tier, the contact agent and its allow-list, written into `docs/context.md` (Tool risk) and `CONTROLS.md`; replies outside that path stay `publish`. Options: (a) exception as recommended; (b) every reply to a contact asks the owner (`publish`); (c) only replies built from FAQ text are exempt.
- [ ] Q18 Quiet hours. Recommend: none by default; an optional window in which contacts get no automatic reply. Options: fixed 23:00–08:00.
