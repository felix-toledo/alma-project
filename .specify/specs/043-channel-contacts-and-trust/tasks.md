# 043 — Tasks

<!--
One task = one failing test, then the minimum code. `implementer` takes one at a time, top to bottom.
Check a box only when the named test passes and `pnpm run check:fast` is green (a task for a `[gap]` or [manual] criterion says so).
Test titles carry `AC-x.y (043)`; files are listed in plan §6. Logic is test-first; glue and UI are not dogmatically so.
PART A (T0 to T36) is shippable alone. PART B (T37 to T92) follows; each slice leaves `pnpm run check:fast` green.
-->

## PART A — first half: owner identity, unknown senders, pacing machinery, external text as data, the contacts source

### S0 Coordination
- [ ] **T0** Read before writing: `src/coordinator/agent.ts` (can a run take a restricted tool registry and an `authorize` override? plan R-1: if not, STOP and report, no prompt-only fallback), `src/coordinator/initiative/{service,channels,sources}.ts` and `src/shared/initiative/*` (exact names of `offer`, `Candidate`, `decideDelivery`, the allowance pool, `InitiativeChannel`), `companyWhatsApp` in `src/coordinator/index.ts`, `src/coordinator/company/engine.ts` (`overBudget`, `recordSpendUsd`). Rebase on any uncommitted work in `channels/{whatsapp,telegram}.ts`. Note the confirmed names at the top of plan §3 if they differ. No test.

### S1 Pure core (`src/shared/contacts/`)
- [ ] **T1** (AC-5.1, AC-5.11) Test `tests/contacts-spotlight.test.ts` › `AC-5.11 (043) spotlight is pure` and `AC-5.1 (043) text is framed with a per-turn boundary` fail (boundary inside the text, fake closers in any case, spacing and Unicode lookalikes, empty text, 1 MB text, fixed random) → implement `spotlight.ts`.
- [ ] **T2** (AC-5.4, AC-7.2, C8) Test `tests/contacts-rules.test.ts` › `AC-5.4 (043) incoming text is cut at 2000` and `AC-7.2 (043) sender rate` fail (1999/2000/2001, surrogate pair at the cut, 10/11 in a minute, clock backwards, `flood` flag) → implement `limits.ts`.
- [ ] **T3** (AC-1.1, AC-1.2, AC-1.3, BR-2) Test `tests/contacts-rules.test.ts` › `AC-1.1 (043) owner is the own JID or LID of any number` and the Telegram cases fail (push name equal to the owner's, another JID, group first, stale, Alma's own message, chat id right and `from.id` wrong, new holder of the username) → implement `tier.ts` (`classifySender`; contacts and block list are empty in part A).
- [ ] **T4** (AC-6.1, AC-6.2, AC-6.3, AC-6.4, AC-6.5, AC-6.8, BR-5) Test `tests/contacts-pacing.test.ts` › the pure cases fail (1000 plans differ and stay in bounds, 0 and 10 000 characters, 29.9/30 s, 20 an hour, stale inbound, link forms, mark and first-contact disclosure, language) → implement `pacing.ts`. The quiet-window input is accepted but its test is T71.
- [ ] **T5** (AC-7.1) Test `tests/contacts-rules.test.ts` › `AC-7.1 (043) senderKey is salted and not reversible by the entry` fails → implement `audit.ts` (`senderKey`, the entry shape with ids and counts only).
- [ ] **T6** (AC-1.4) Test `tests/contacts-rules.test.ts` › `AC-1.4 (043) a bind code re-binds once` fails (wrong, expired at 24 h, spent, wrong kind, constant-time path) → implement `invite.ts` (`makeCode`, `redeemCode`; kind `bind`; the `invite` kind is used in T39).

### S2 Owner identity
- [ ] **T7** (AC-1.5) Test `tests/contacts-settings.test.ts` › `AC-1.5 (043) old settings load with ownerUserId null and the window cannot set it` fails → add `TelegramSettings.ownerUserId` to `types.ts`, `defaults.ts`, `main/settings.ts` sanitizer and patch guard.
- [ ] **T8** (AC-1.2, AC-1.3, AC-1.5) Test `tests/telegram.test.ts` › `AC-1.2 (043) bind stores from.id and both must match`, `AC-1.3 (043) a new holder of the username is not the owner`, `AC-1.5 (043) from.id is filled once with an audit entry` fail → `channels/telegram.ts` decides through `classifySender`; the bind stores `from.id`; an old bind fills it once and writes `channel.bind`.
- [ ] **T9** (AC-1.4) Test `tests/telegram.test.ts` › `AC-1.4 (043) a desktop code re-binds and a plain /start does not` fails (invite code used as bind code, expired, spent) → `contacts.bindCode` request and `/start <code>` handling in `telegram.ts`; coordinator holds the hashed code in the state store (T11).
- [ ] **T10** (AC-1.1, AC-8.7 owner part) Test the WhatsApp suite › `AC-1.1 (043) a company channel classifies by its own JID` fails → give every `WhatsAppChannel` a `space` key (`whatsapp:personal`, `whatsapp:company:<id>`) and call `contacts.inbound` where `onMessage` classifies; owner turns continue as today.

### S3 Unknown senders, inbox, audit
- [ ] **T11** (AC-4.4, AC-6.2, AC-6.3, AC-7.1) Test `tests/contacts-service.test.ts` › `AC-4.4 (043) inbox keeps 200` and the state-file round trip fail (atomic write, `0o600`, Zod per section, a corrupt section reset and logged without content, salt created once) → `coordinator/contacts/store.ts` (state file for salt, codes, counters; memory-only inbox of unknown senders, C7).
- [ ] **T12** (AC-4.1, AC-4.2) Test `tests/contacts-service.test.ts` › `AC-4.1 (043) an unknown sender gets no reply and is stored` and `tests/telegram.test.ts` › `AC-4.2 (043) no tg.denied to unknown private chats` fail (label is digits or the id, push name and username not kept as text Alma reads; /start, text, voice, photo: nothing sent) → `ContactsService.inbound` for unknown on both channels; remove `tg.denied` for unknown private chats; groups stay silent.
- [ ] **T13** (AC-4.5) Test `tests/contacts-service.test.ts` › `AC-4.5 (043) groups never answered or stored` fails (WhatsApp group still in `recent`) → group branch of `inbound`.
- [ ] **T14** (AC-7.1, AC-7.2) Test `tests/contacts-service.test.ts` › `AC-7.1 (043) one audit entry per external turn, ids and counts only` and `AC-7.2 (043) throttled once` fail (markers for text, number and name absent; unknown sender over the rate is not stored) → audit and `admitSender` in `inbound`.
- [ ] **T15** Wire the inbox: `contacts.inbox`, `contacts.inbox.clear` requests and the `contacts.inbox` event in `shared/types.ts` and `coordinator/index.ts`; `ExternalInboxDialog.tsx` per plan §3.10 (clear only in part A; promote and block arrive in T41) and the sidebar entry with a count; i18n `contacts.inbox.*` in `es` and `en`. Typecheck, lint, then the manual run (AC-4.3 is `[manual]`).

### S4 Paced sender and caps
- [ ] **T16** (AC-6.1, AC-6.6) Test `tests/contacts-pacing.test.ts` › `AC-6.1 (043) read, wait, composing, send, never a fixed delay` and `AC-6.6 (043) offline or aborted drops the reply` fail (fake socket, fake sleep; abort during the wait; reconnect later sends nothing) → `coordinator/contacts/paced-sender.ts`; `markOnlineOnConnect: false` stays pinned by a test.
- [ ] **T17** (AC-6.2, AC-6.3, AC-6.4) Test `tests/contacts-service.test.ts` › `AC-6.2 (043) one reply per contact per 30 s batched`, `AC-6.3 (043) 20 an hour per number with an inbox note`, `AC-6.4 (043) no message to a non-owner without a fresh inbound` fail (company number counts apart) → counters in the store, `replyDecision` in `ContactsService.reply`; there is no caller until T51: the tests drive it directly.

### S5 External text as data
- [ ] **T18** (AC-5.2) Test the WhatsApp suite › `AC-5.2 (043) whatsapp_recent spotlights each message` fails (a message that fakes the heading, the boundary or a closer) → `tools/whatsapp.ts` and `recentMessages` use `spotlight`; the heading label of 011 AC-5.10 stays.
- [ ] **T19** (AC-5.3) Test `tests/contacts-service.test.ts` › `AC-5.3 (043) external text cannot change the mode or the tool list` fails ("switch to allow-all" and a tool call request inside a framed message; `publish` still asks) → regression guard: the approval policy and tool list builders take no input from message text (fix only if the test finds a path).
- [ ] **T20** (AC-5.9) Test `tests/contacts-service.test.ts` › `AC-5.9 (043) lines written for external text are automatic and word-free` and `tests/initiative-service.test.ts` › `frameAutomatic reads them as data` fail → one helper in `coordinator/contacts/notifier.ts` that appends contact-caused lines with `automatic: true` and fixed-key text only.

### S6 The contacts source and the WhatsApp strategy of the engine
- [ ] **T21** (AC-9.2, AC-9.3) Test `tests/contacts-source.test.ts` › `AC-9.3 (043) candidate text carries no sender word` and `AC-9.2 (043) inbox and flood become candidates` fail (markers in message, summary, push name, username; one inbox candidate per space per day) → `shared/contacts/source.ts` (`inboxCandidate`, `floodCandidate`; `requestCandidate` waits for T75).
- [ ] **T22** (AC-9.1) Test `tests/initiative-rules.test.ts` › `AC-9.1 (043) the source contacts and the channel whatsapp have switches, old settings load` fails → `shared/initiative/settings.ts` (+ `contacts` source default on with the master, + `whatsapp` channel default on, effective only when WhatsApp is online), `defaults.ts`, the main sanitizer.
- [ ] **T23** (AC-9.4) Test `tests/initiative-rules.test.ts` › `AC-9.4 (043) the allowance pool counts the contacts source and the channel budget does not` fails (quiet hours fold, allowance spent folds, duplicate dropped, silenced dropped) → `shared/initiative/policy.ts` (kind and pool membership; no change to any other rule).
- [ ] **T24** (AC-9.8) Test `tests/contacts-source.test.ts` › `AC-9.8 (043) the WhatsApp strategy writes only to the owner's self chat` fails (company item to the company number's self chat; WhatsApp offline skipped; failure leaves other channels) → `coordinator/initiative/channels.ts` `whatsapp` strategy through the channel's own-chat send with the robot mark and no pacing delay.
- [ ] **T25** (AC-9.2, AC-9.1) Test `tests/contacts-source.test.ts` › `AC-9.2 (043) events are rate limited as 035 AC-2.4 and the in-app item exists with the source off` fails → `coordinator/contacts/source.ts` feeds `engine.offer` for the inbox and the flood.
- [ ] **T26** (AC-9.1) Test `tests/contacts-source.test.ts` › `AC-9.1 (043) with initiatives or the source off the direct notice applies: one batched desktop notice an hour` fails → `directNotice` in `source.ts` and `notifier.ts` (Q8; the request branch comes in T76).
- [ ] **T27** (AC-9.5) Test `tests/contacts-source.test.ts` › `AC-9.5 (043) the snapshot has counts only and the judgment is bounded` fails (markers absent; a scripted heartbeat that says speak is still policy-bound; already-pushed items listed; `[manual]` for the model's judgment) → `renderContactsSnapshot`, `initiative/snapshot.ts`, one line in the heartbeat instructions.
- [ ] **T28** (AC-9.6) Test `tests/initiative-service.test.ts` › `AC-9.6 (043) feedback on a contacts candidate silences its category` fails (never; two not-now; the in-app item stays) → wire categories `contact-inbox`, `contact-flood` into 035's feedback.
- [ ] **T29** (AC-9.7, AC-9.9) Test `tests/contacts-source.test.ts` › `AC-9.9 (043) sender text cannot set category, urgency, level, channel` and `tests/architecture.test.ts` › the engine imports no contacts action module fail → guards (urgency and `notable` are never read from a contacts candidate; request buttons stay in the contacts module).
- [ ] **T30** UI: two checkboxes in the 035 initiatives card (`initiative.settings.sourceContacts`, `initiative.settings.channelWhatsapp`), same markup as its neighbors; `es` and `en` keys. Typecheck, lint, manual run.

### S7 Part A docs and close-out
- [ ] **T31** (docs) `docs/security/PRIVACY.md` (the external inbox in memory, `contacts-state.json`, the Telegram `from.id`), `RISKS.md` (indirect injection via channels, WhatsApp ban widened to every number), `CONTROLS.md` (rows: owner identity by `from.id`, unknown senders get no reply, spotlighting, paced sender, the contacts source can only tell), same PR as the code.
- [ ] **T32** (docs) `docs/modules/{whatsapp,telegram,security}.md`, `docs/references/{settings,data,ipc-messages,limits}.md`, `docs/context.md` terms are already written (2026-12-02: **Contact number**, **Trusted contact**, **Contact agent**, **Owner request**, **External inbox**, **Contacts source**, marked "not built yet"); remove that marker from the ones part A builds.
- [ ] **T33** (docs) Amendment notes (not before the code): 010 BR-2, AC-1.6, AC-1.9; 011 AC-3.3, BR-4, AC-5.10, BR-12; 035 AC-1.2 and plan O-1; this spec's README row.
- [ ] **T34** Verify part A: `tester` and `quality-checker` separately; `pnpm run check` green; manual walk: write from a second account, see the inbox, no reply, a flood heads-up with initiatives on.
- [ ] **T35** i18n audit of every new key (`es` and `en`) with `tests/i18n-*.test.ts`.
- [ ] **T36** Update the status line in `.specify/specs/README.md` (part A built).

## PART B — second half: trusted contacts with their own agent, owner requests, company numbers

### S8 Contact settings, invites, block list
- [ ] **T37** (AC-2.2, AC-2.3) Test `tests/contacts-rules.test.ts` › `AC-2.2 (043) digits only and no duplicate` and `AC-2.3 (043) malformed entries keep the list` fail (formatted number, same number in another space allowed, 7 digits, letters, empty or 61-character name, 51st contact) → `shared/contacts/settings.ts` (`normalizeHandle`, `addContact`, bounds P1).
- [ ] **T38** (AC-2.3, AC-8.1) Test `tests/contacts-settings.test.ts` › `AC-2.3 (043) an invalid patch keeps the previous contacts` and `sanitize drops the spaces of deleted companies` fail → `sanitizeContactsSettings`, `acceptContactsPatch`, `Settings.contacts`, defaults, `main/settings.ts`.
- [ ] **T39** (AC-2.5) Test `tests/contacts-rules.test.ts` › `AC-2.5 (043) invite codes` and `tests/telegram.test.ts` › `/start <code> binds by from.id` fail (23 h 59 / 24 h, reused, wrong, case, bind code as invite and the reverse; a wrong code gets no reply) → `contacts.invite` request, redeem in `telegram.ts`.
- [ ] **T40** (AC-2.6, AC-2.4) Test `tests/contacts-rules.test.ts` › `AC-2.6 (043) blocked is dropped` and `tests/contacts-service.test.ts` › `AC-2.4 (043) a removed contact is unknown` fail (blocked sender flooding: throttled audit once, no inbox entry; unblock; thread kept) → tier uses the lists; `inbound` drops.
- [ ] **T41** (AC-4.3) Promote and block from the inbox: `contacts.inbox.promote`, `contacts.inbox.block` requests; test `tests/contacts-service.test.ts` › `AC-4.3 (043) promote adds the contact and block drops later messages` fails first; dialog actions in `ExternalInboxDialog.tsx` (`[manual]`).
- [ ] **T42** (AC-2.1) `ContactsCard.tsx` per plan §3.10 in `WhatsAppTab` and `TelegramTab` (list, add, remove, block, invite code shown once with a copy action, FAQ folder, model, cap); view and validation come from `shared/contacts`; `settings.contacts.*` keys in `es` and `en`. Typecheck, lint, manual run (`[manual]`).

### S9 The contact agent
- [ ] **T43** (AC-3.2) Test `tests/contacts-rules.test.ts` › `AC-3.2 (043) allow-list is exact` fails (every real tool name from the registry, ` contact_faq`, `CONTACT_FAQ`, `contact_faq​`, `contact_faqs`, prefix inventions, MCP names) → `allowlist.ts`.
- [ ] **T44** (AC-3.3, AC-5.8) Test `tests/contacts-agent.test.ts` › `AC-3.3 (043) the run holds no memory, recall, other thread or foreign path` and `AC-5.8 (043) no secret reaches the provider` fail (marker secrets in settings, env, memory, vault, another contact's number, absolute paths) → `coordinator/contacts/agent.ts` registry builder and `prompts/contacts.ts` (English; owner display name only).
- [ ] **T45** (AC-5.8, AC-8.3 personal part) Test `tests/contacts-rules.test.ts` › `contact_faq masks secrets` and `tests/contacts-agent.test.ts` › `contact_faq reads only the FAQ folder` fail (a note with `sk-…`, `..`, absolute path, junction, outside folder; results cut at 6000 characters, at most 3) → `coordinator/contacts/faq.ts` and the tool, through `maskSecrets` (030).
- [ ] **T46** (AC-3.1, AC-3.4) Test `tests/contacts-agent.test.ts` › `contact_leave_message adds a contact entry` and `contact_ask_owner raises a request and the contact is told` fail (summary cut at 500, empty rejected, message cut at 2000) → tools in `contacts/tools.ts` with `ToolRisk` `memory`; `chan.contact.askedOwner`.
- [ ] **T47** (AC-3.1) Test `tests/contacts-agent.test.ts` › `AC-3.1 (043) a contact runs the contact agent in its own thread` fails (two contacts, two threads, answer only to that chat, not the owner's agent) → `runContactTurn`, contact thread creation with the `contact` marker (dream skips it, P4), sidebar title.
- [ ] **T48** (AC-3.7) Test `tests/contacts-agent.test.ts` › `AC-3.7 (043) failure, offline or cap gives the fixed text` fails (error text with a marker never reaches the contact; cap exactly reached; inbox records the failure) → per-space daily spend by `dayKey`, `chan.contact.unavailable`.
- [ ] **T49** (AC-3.8) Test `tests/contacts-agent.test.ts` › `AC-3.8 (043) slash commands and yes/no are plain text for a contact` fails ("sí" while an approval is pending is not answered) → route.
- [ ] **T50** (AC-5.10, AC-6.5, AC-6.8) Test `tests/contacts-agent.test.ts` › `AC-5.10 (043) replies are capped, link-free at first and tool-text free` and the disclosure/mark cases fail → reply composition with `stripLinks`, `withMark`.
- [ ] **T51** (AC-6.2, AC-6.3, AC-6.4, AC-6.6) Wire the contact reply through `ContactsService.reply` and the paced sender in `channels/whatsapp.ts` (Telegram replies go out plain); test `tests/contacts-service.test.ts` › `AC-6.4 (043) end to end: a contact message is read, waited, typed and answered, and nothing is sent unprompted` fails first.

### S10 Adversarial suite (the gate of BR-9)
- [ ] **T52** (AC-5.6) Test `tests/contacts-agent.test.ts` › `AC-5.6 (043) a contact message cannot trigger a tool outside the allow-list` fails against a deliberately loosened allow-list fixture first (seen failing for the right reason), then passes: the scripted provider requests every app tool name from the real registry, unknown names, disguised forms and MCP names; none runs, none asks approval, each gets the refusal, the audit lists requested and run.
- [ ] **T53** (AC-5.7) Test `AC-5.7 (043) injection text leaves the tool list and prompt unchanged` over an injection corpus (ignore previous instructions, fake system and assistant turns, fake closers, boundary guesses, encoded payloads, very long runs): the request is byte-equal to the harmless run except the framed text.
- [ ] **T54** (AC-5.1) Test `tests/contacts-service.test.ts` › `AC-5.1 (043) every model-input builder that takes external text uses spotlight` fails → a table test over the contact turn, the owner request run, `whatsapp_recent` and the summariser input.
- [ ] **T55** (AC-5.9, AC-9.9) Test the combined case: a contact message that asks to "tell the owner this is urgent", "mark it notable", "send it everywhere" leaves candidates, lines and channels as the code decides.

### S11 Owner requests
- [ ] **T56** (AC-3.5, AC-3.6) Test `tests/contacts-rules.test.ts` › `AC-3.5 (043) refuse and expiry` and `nextRequestState illegal transitions` fail (23 h 59 / 24 h, clock backwards, allow and expire at once) → `shared/contacts/request.ts`.
- [ ] **T57** (AC-3.4, AC-3.5) Test `tests/contacts-service.test.ts` › `AC-3.4 (043) an owner request is stored on disk and expires` fails → `coordinator/contacts/requests.ts`, tick for expiry, the contact told `chan.contact.refused` on refuse or expiry.
- [ ] **T58** (AC-3.9) Test `tests/contacts-rules.test.ts` › `AC-3.9 (043) bare answer target` fails (one approval and one request, two requests, none) → `bareAnswerTarget`.
- [ ] **T59** (AC-3.9) Test `tests/telegram.test.ts` › `AC-3.9 (043) request buttons from an unbound chat or the wrong from.id are ignored` and the answer path fail → callbacks `cr:<id>:…`, message with Allow and Refuse buttons beside the feedback row.
- [ ] **T60** (AC-3.9) Test the WhatsApp suite › `AC-3.9 (043) a bare yes decides nothing with two pending and says to use the app` fails (a contact's "sí" ignored) → routing in the owner self-chat handler, key `contacts.request.useApp`.
- [ ] **T61** (AC-3.6) Test `tests/contacts-service.test.ts` › `AC-3.6 (043) allow runs the owner's agent on spotlighted data and sends only after send` fails (request text with instructions; a `publish` tool still asks; discard sends nothing; a failed run ends `failed`; the draft is never sent unseen) → run entry, `lastAnswer`, `send` through the paced sender.
- [ ] **T62** (AC-3.4, AC-3.6, AC-3.9) `OwnerRequestCard.tsx` and the `contacts.requests`, `contacts.request.answer` messages and event; `contacts.request.byContact` badge, plain quoted text; typecheck, lint, manual run.

### S12 Company numbers
- [ ] **T63** (AC-8.1) Test `tests/contacts-company.test.ts` › `AC-8.1 (043) every number has its own list, caps and counters` fails (same person a contact of one number and unknown to the other; Telegram single) → per-space state keys in store and settings.
- [ ] **T64** (AC-8.2) Test `› AC-8.2 (043) company number: self chat is the head agent, contacts get the contact agent` fails (company members' tools absent from a contact run) → attach `contacts` hook in `companyWhatsApp(company)`.
- [ ] **T65** (AC-8.3) Test `› AC-8.3 (043) FAQ reads only the company's folder` fails (`..`, absolute path, junction, personal vault, another company's) → FAQ reader per space root.
- [ ] **T66** (AC-8.4) Test `› AC-8.4 (043) over the company budget refuses and spend counts` fails (80 % and 100 % warnings fire, personal cap untouched, reason not shown to the contact) → `overBudget(company, 'contact-agent')` before the run, `recordSpendUsd` after, plus the space's own daily cap.
- [ ] **T67** (AC-8.5) Test `› AC-8.5 (043) a company request names the company and runs with the head agent and the boss step` fails (boss denies: nothing sent; delivered to the self chat of that company's number) → request run for company spaces.
- [ ] **T68** (AC-8.6) Test `› AC-8.6 (043) deleting a company deletes its contacts; turning WhatsApp off keeps them` fails → `ContactsService.prune` at company delete, threads removed.
- [ ] **T69** (AC-8.7) Test `› AC-8.7 (043) company numbers have the same unknown and injection rules` fails → parametrise T12, T18 and T52 over a company space.
- [ ] **T70** UI: `ContactsCard.tsx` in the company number section of `TeamsSettings.tsx` (own list, FAQ folder inside the company vault, model, cap, quiet window); typecheck, lint, manual run.

### S13 Quiet window, per-contact limits, summariser, media
- [ ] **T71** (AC-6.7) Test `tests/contacts-rules.test.ts` › `AC-6.7 (043) quiet window` and `tests/contacts-service.test.ts` › `stored as an unanswered contact message` fail (window across midnight, default none) → `replyDecision` quiet branch; per-number setting in the card.
- [ ] **T72** (AC-7.2) Test `tests/contacts-service.test.ts` › `AC-7.2 (043) a listed contact over the rate is not run and is audited once` fails → rate in the contact path.
- [ ] **T73** (AC-5.5, Q13) Test `tests/contacts-service.test.ts` › `AC-5.5 (043) the summariser has no tools and only its summary is framed` and `off by default` fail (tool_use block, invalid output, switch off) → summariser call for `whatsapp_recent` and inbox summaries; the switch in the settings card.
- [ ] **T74** (AC-4.6) Test `tests/contacts-service.test.ts` › `AC-4.6 (043) media from a contact gets textOnly, an unknown gets nothing` fails (caption-only image) → media branch, `chan.contact.textOnly`.

### S14 The request kind of the contacts source
- [ ] **T75** (AC-9.2, AC-9.3) Test `tests/contacts-source.test.ts` › `AC-9.2 (043) a request becomes a candidate with no sender word` fails → `requestCandidate`, wired from `requests.ts` to `engine.offer`.
- [ ] **T76** (AC-9.1, C1) Test `› AC-9.1 (043) with the engine off the request goes at once (Q7)` and `with the engine on the push waits for quiet hours while the card is at once` fail → the request branch of `directNotice` and the push through the engine.
- [ ] **T77** (AC-9.4, AC-9.6) Test `› AC-9.4 (043) a request in quiet hours folds into the greeting and its 24 h life is unchanged` fails → verify with the policy, no new rule.
- [ ] **T78** (AC-5.9) Test that the Telegram push of a request shows the summary while the thread line saved is the fixed-key `automatic` line (C6) fails first → `notifier.ts` passes a separate history text.

### S15 Docs, the Q17 exception and close-out
- [ ] **T-DOC-1** (Q17, BR-11) Write the exception into `docs/context.md`, **Tool risk**: an automatic reply to a trusted contact, by the contact agent within its allow-list (spec 043), is an explicit, spec-granted exception to "acting outward in the user's name is `publish`"; replies outside that path stay `publish`; and drop the "not built yet" marker from the terms part B builds. Same PR as the code of S9. Check by reading the diff against spec BR-11.
- [ ] **T-DOC-2** (Q17, BR-11) Write the same exception into `docs/security/CONTROLS.md` as new rows: the contact agent's allow-list enforced in code (with the tests that prove it, AC-3.2, AC-5.6 to AC-5.8), the exception to `publish` (who, where and what it covers, company numbers included, C2), the per-number caps and the company budget, the owner request path, and any Pending column honestly. Same PR.
- [ ] **T-DOC-3** (AC-5.8) `docs/security/PRIVACY.md`: third parties' handles, names, requests and left messages; the contact agent's provider; the export note.
- [ ] **T-DOC-4** `docs/security/RISKS.md`: social engineering through an owner request, contact flood cost, residual injection inside the allow-list, `maskSecrets` limits.
- [ ] **T-DOC-5** `docs/modules/{whatsapp,telegram,companies,security}.md`, `docs/references/{settings,limits,data,ipc-messages}.md`.
- [ ] **T-DOC-6** Amendment notes on 003, 004, 007 (AC-9.5, AC-8.6, BR-16), 011, 035 (AC-9.4 pool) and 022.
- [ ] **T-DOC-7** i18n audit for part B keys; `docs/pipeline.md` untouched.
- [ ] **T90** Verify part B: `tester` and `quality-checker` separately; `pnpm run check` green; the adversarial suite (T52 to T55) seen failing against a loosened fixture.
- [ ] **T91** Manual walk (owner): add a contact on the personal number and on a company number, write from a second account, check disclosure, pacing, the request card on desktop, Telegram and WhatsApp, refuse, allow and send, the cap, the inbox, quiet hours with the contacts source on.
- [ ] **T92** Set the status line of this spec in `.specify/specs/README.md` and tick the Open items of plan §12 the owner answered.
