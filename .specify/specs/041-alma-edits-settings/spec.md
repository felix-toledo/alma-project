---
status: draft
---

# 041 — Alma reads and changes settings from the chat

<!-- Written by `planner` on 2026-11-28 from the owner's request (translated): "Alma must be able to touch absolutely every setting from the chat. E.g. if we tell it to turn on Alma's sound it must turn it on; if we tell it to connect a new MCP it must connect. Basically everything in Settings Alma must be able to modify."
The owner was not available for a grill-with-docs round; every undecided rule is an Open Question with a recommended default. Where an existing rule forbids part of the request (026 BR-11, Constitution V), the spec keeps the rule and asks whether to amend it, never assumes. Amends 006 (a second way to change settings), 004 (new tools in the approval matrix) and possibly 026 BR-11 (Q3).
Amended by `planner` on 2026-11-30 from a second request by the owner (translated): "If I ask Alma to connect to an MCP, I'd like it to do it by itself." The owner was not available for a grill-with-docs round. This makes the MCP part the first slice to deliver (§7.2, group 6 of §5, Q10 to Q13) and depends on spec 051 (OAuth login for remote MCP servers and encrypting MCP headers and env values), which supplies the browser login for servers that need an account and the mask used here. Nothing above was removed. -->

**Depends on:** `../051-mcp-auth-and-secrets/spec.md` (MCP headers and env values sealed and masked; OAuth login that this spec's connect path triggers).

## 1. Summary
The person can ask Alma, in the chat, to change any setting the Settings dialog changes: "turn on the voice", "connect this MCP server", "switch to English", "make the Programmer agent use DeepSeek". Alma reads the current settings (never a secret), proposes the exact change as an approval card that shows each setting's old and new value, and applies it only after the person allows it. A change that gives agents more power (running a new local program, stopping approvals, and others in Q5) also needs the same native Windows confirmation the dialog asks for today, which the page and the model cannot click. API keys and passwords can be set this way without ever passing through the conversation, the model, the logs or the audit trail.

## 2. Problem and goal
Today every setting is changed only by hand in the dialog. Facts (verified in code and specs on 2026-11-28):
- No agent tool reads or changes settings. The coordinator holds the full decrypted `Settings` in memory (006 §7) and can send main a `settings.patch` message, used today by routines and Telegram binding (006 AC-3.3).
- `settings.patch` from the coordinator is applied in `src/main/index.ts` (line 360) with **no native confirmation**: only `stripRemotePatch` removes the `remote` section (026 BR-11). The native confirmations (new, changed or re-enabled stdio MCP command; moving to `always-allow`; every remote widening) run only in `updateSettings`, behind the window's `settings:update` (006 AC-3.5, AC-3.6, BR-7; 017 AC-6.x). A tool that reused `settings.patch` as is would bypass Constitution V.
- `SettingsStore.update` (`src/main/settings.ts` line 216) validates only `language`, `dream`, `images` and `home`; every other top-level key is merged whole with no schema. Top-level keys are replaced whole (006 AC-3.1), so a patch of one field of `voice` must carry the whole section.
- Secrets change only through `settings:setApiKey` / `settings:setCompanySecret` (006 AC-2.8 to AC-2.10) and the window never receives them (006 BR-6). MCP `env` values and `headers` are plain settings and often hold tokens.
- 026 BR-11: "no agent tool touches remote access, pairing or devices".
- The interface sounds, music, volume, motion and theme are per-window `localStorage` preferences, not `settings.json` (006 AC-9.4, `src/renderer/src/lib/ambience.ts`, `umbra/useUISound.ts`); the coordinator cannot reach them. "Alma's sound" may also mean the voice assistant (`voice.enabled`, in `settings.json`).
- Routines (018), companies (029 `create_company` / `edit_company`, risk `publish`) and memories (009) already have their own tools.

Done means: anything the dialog can change, except what Q2 and Q3 exclude, can be changed by asking Alma, each change visible before it applies, confirmed natively when it widens agents' power exactly as in the dialog, validated as strictly as the dialog, audited, and never exposing a secret.

## 3. Scope
**In:**
- A read tool returning the settings as the model may see them, and a change tool taking a list of field changes (names pending plan; proposed `get_settings`, `update_settings`).
- A secure path for setting secrets that never puts the value in the transcript (Q6).
- Validation of every change with a Zod schema at the coordinator boundary plus main's existing acceptors; an invalid change applies nothing.
- A new host request so a model-originated change runs through the same guard as `settings:update` (native confirmations, audit), not through `settings.patch`.
- The approval card's preview of the change (old → new, by dictionary label), the tool result, and undo (Q8).
- Reaching the per-window interface preferences, pending Q4.

**Out (and why):**
- Remote access, pairing, devices, scopes and the exclusion list: forbidden by 026 BR-11 unless Q3 amends it.
- Exporting or erasing data, linking WhatsApp (QR), training the voice print, picking folders in a native dialog: actions that need the person at the PC, not settings values.
- Routines, companies and memories: their own tools already exist (018, 029, 009).
- Reading back any secret: Constitution V.

## 4. Users and stories
- **US-1** As the person, I want to tell Alma to change a setting in plain words, so that I do not have to find it in a dialog with fifteen tabs.
- **US-2** As the person, I want to see exactly what will change before it changes and to allow or refuse it, so that Alma never reconfigures itself behind my back.
- **US-3** As the person, I want changes that give agents more power to need the same native confirmation as in the dialog, so that a prompt injection cannot unlock Alma through the chat.
- **US-4** As the person, I want to give Alma an API key or password without it ending up in the conversation, the provider's logs or Alma's logs.
- **US-5** As the person, I want to undo a change Alma made, so that a misunderstanding is cheap.
- **US-6** As the maintainer, I want the change validated by the same rules as the dialog and the policy in pure tested functions, so that the chat is not a weaker door than the dialog.

## 5. Acceptance criteria
Draft criteria; those marked (pending Qn) use the recommended default. Test citations or `[gap]` tags are added at plan time.

### Reading (US-1, US-4)
- **AC-1.1** (US-1) Given an agent offered the read tool, when it reads the settings, then it gets the public view (006 BR-6: per provider `hasKey` and `fromEnv`, never a key), with every MCP `env` value, every MCP header value, company mailbox passwords and anything matching the key pattern of 006 AC-2.12 replaced by a fixed mask, and without the sections of Q2.
- **AC-1.2** (US-4) Given a known secret value planted in settings in a test, when the read tool runs, then the value appears nowhere in the tool result, the thread file, the audit trail or the log.

### Changing (US-1, US-2, US-6)
- **AC-2.1** (US-2) Given an agent proposes a change, then an approval card is shown before anything changes, listing each changed setting by its dictionary label with the old and new value (secrets shown only as "will be replaced"), whatever the approval mode except read-only (pending Q1: risk `publish`, so it always asks and offers no "Always allow").
- **AC-2.2** (US-2) Given the person allows, then the change is saved, pushed to the coordinator and applied live as a dialog change is (006 AC-3.1, BR-13), the window refreshes, and the tool result lists the changed settings by name.
- **AC-2.3** (US-2) Given the person refuses, or the run is cancelled, then nothing changes and the model gets the denial text of 004 BR-14.
- **AC-2.4** (US-6) Given a change to one field of a section (for example `voice.enabled`), then every other field of that section keeps its value.
- **AC-2.5** (US-6) Given a change with an unknown setting, a value of the wrong type or out of its bounds (the dream cap, a port, a language other than `es`/`en`), or a setting excluded by Q2, then nothing of the whole change is applied (all or nothing), no card is shown, and the model gets an error naming the offending setting.
- **AC-2.6** (US-2) Given read-only mode (`blocked`), then the change tool is denied without asking (004 BR-1); the read tool still works.
- **AC-2.7** (US-6) Given an accepted change, then the audit trail records `settings.update` with the changed key names, the actor as the agent, and `approvalMode`'s new value when it changed (006 AC-3.7); never a value of a secret.

### Native confirmation (US-3) — Constitution V
- **AC-3.1** (US-3) Given a change that adds, changes or re-enables a stdio MCP server, or moves the approval mode to `always-allow`, then after the card is allowed, main shows the same native dialog as the window path (006 AC-3.5, AC-3.6; 017 AC-6.3) before saving; "Cancel" saves nothing and the model is told the person cancelled.
- **AC-3.2** (US-3) Given a change in the list of Q5 (recommended: adding a tool to `alwaysAllowTools` or an agent's `autoApproveTools`, giving an agent `run_command` or MCP access, editing the auto-review instructions, leaving read-only mode), then it also needs a native confirmation naming the change (pending Q5).
- **AC-3.3** (US-3) Given a model-originated change, then it never reaches main through the coordinator's `settings.patch`; it goes through a host request that runs the same guard as `settings:update`, so no path skips the native confirmation (a test sends a stdio server through the tool and checks the dialog was requested).
- **AC-3.4** (US-3) Given the change touches remote access, pairing or devices, then it is refused with an error and nothing is shown (026 BR-11), unless Q3 amends that rule.

### Secrets (US-4)
- **AC-4.1** (US-4) Given the person asks Alma to set an API key or password, then the tool takes no secret value as input; it shows on the desktop card a password field for the named secret slot (pending Q6), whose value goes from the window to main's `settings:setApiKey` / `settings:setCompanySecret` and never to the coordinator's history, the model, the log or the audit trail (`secret.set` with the slot only, 006 AC-2.9).
- **AC-4.2** (US-4) Given the person pastes a key into the chat text instead, then Alma does not store it from the message, and its answer says how to set it safely (pending Q6); the plan states that the message itself already went to the provider.

### Undo and channels (US-5, US-1)
- **AC-5.1** (US-5) Given a change applied by Alma, when the person asks to undo it, then Alma proposes the inverse change (the stored old values) with the same card and confirmations (pending Q8).
- **AC-5.2** (US-1) Given a run outside the desktop (Telegram, WhatsApp, phone, voice), then the change tool is not offered (pending Q7); the read tool is offered.
- **AC-5.3** (US-1) Given a company agent or a subagent, then neither tool is offered (pending Q7).
- **AC-5.4** (US-1) Given the person asks to change an interface preference (sounds, music, volume, motion, theme), then it is applied in every open window after the card is allowed (pending Q4).
- **AC-5.5** (US-6) Given the policy (which settings are excluded, which changes need a native confirmation, how a change maps to the stored shape), then it is pure exported functions in `shared`, tested for each section of `Settings`.
- **AC-5.6** [manual] (US-2) The card's preview reads clearly in both languages for a boolean, a number, a list (MCP servers) and an agent profile; checked by asking Alma for one change of each kind.

### Slice 1 — connect an MCP server from the chat (US-1, US-2, US-3, US-4) — proposed first delivery, see §7.2
These add only what groups 2 to 4 do not already say for MCP. A change of an MCP server through the generic change tool (pending Q10) is covered by AC-2.x and AC-3.x; the criteria below are the ones specific to adding a server by name and to the hand-off to spec 051.
- **AC-6.1** (US-1) Given the person asks Alma to connect an MCP server (for example "connect the monday board MCP") and Alma does not know its configuration, when it looks for it, then it uses the web tools that already exist (each with its own approval, 004), and what it read on a page is untrusted text: nothing is saved from it until the person allows the card of AC-6.2.
- **AC-6.2** (US-2) Given Alma proposes a server, then the approval card (risk `publish`, pending Q1 and Q10) shows its name, type, the exact command line and arguments (stdio) or URL (remote), the header names and environment keys (never values, 051 BR-1), and the allowed tools; it always asks in every mode but read-only and offers no "Always allow".
- **AC-6.3** (US-2) Given the proposed server is stdio, when the card is allowed, then main shows the same native confirmation as the settings tab (AC-3.1; 017 AC-6.3) naming the command, and "Cancel" saves nothing and tells the model the person cancelled.
- **AC-6.4** (US-2) Given the proposed name is already a configured server, then Alma does not overwrite it silently: the card shows the old and new entry side by side (pending Q11).
- **AC-6.5** (US-4) Given the server needs a token in a header or an environment variable, then the token is never a tool input and never appears in the chat: the card carries a password field per secret slot that goes from the window to main (AC-4.1, 051 AC-1.1), and Alma prefers the server's OAuth login when it has one (AC-6.6).
- **AC-6.6** (US-3) Given the card was allowed for a remote server that answers 401 asking for OAuth, then the server is saved, it becomes `needs-login`, and Alma asks main to start 051's browser login (the allowed card is the person's action, 051 Q2); Alma tells the person in the chat that a browser window is waiting for them, and never asks for a password, token or client secret in the chat.
- **AC-6.7** (US-3) Given the connect attempt ends, then the tool result tells the model the resulting state of the server: `connected` with its tool names, `needs-login`, or `error` with its text (waiting at most the 30 s of 017 BR-5, plus the login wait of 051 Q3 only as `needs-login`, never blocking the run), so Alma can say what happened and what is left to do.
- **AC-6.8** (US-1) Given the web lookup fails, finds nothing or finds conflicting configurations (offline, no result, a page that is not the server's), then Alma says so and asks the person for the URL or command; it proposes nothing it could not read and no card is shown.
- **AC-6.9** (US-1) Given the request comes from a run where the change tool is not offered (AC-5.2, AC-5.3), then Alma does not connect it and says where in Settings to do it.
- **AC-6.10** [manual] (US-2) Asking Alma in the desktop chat to connect monday's MCP: the card appears, the browser login opens (or the admin-approval message of 051 AC-6.2 shows), and the server ends `connected`; checked once in each language.

## 6. Business rules
- **BR-1** (Constitution V; 006 BR-7) A change from the chat never skips a native confirmation the dialog would ask for.
- **BR-2** (Constitution V; 006 BR-6) No secret value is ever returned by a tool, written to a thread, sent to a model, logged or audited. MCP `env` and header values are treated as secrets for reading (they are where connectors keep tokens).
- **BR-3** (026 BR-11) No agent tool touches remote access, pairing or devices (until Q3 says otherwise).
- **BR-4** (Constitution IV) Every change is validated at the coordinator boundary with Zod and again by main's acceptors; an invalid change applies nothing.
- **BR-5** (design direction given with the request; the class that enforces it is pending Q1) Every change is shown to the person and applied only after they allow it.
- **BR-6** (006 AC-3.7, 022) Accepted changes are audited by key name; denied native confirmations are audited as today.
- **BR-7** (025, CLAUDE.md) Setting labels on the card come from the dictionaries; tool descriptions and results are model-facing text in English.
- Every other rule is an Open Question below.

Proposed dictionary keys (es / en): `settingsTool.cardTitle` ¿Cambiar esta configuración? / Change this setting?; `settingsTool.from` Antes / Before; `settingsTool.to` Después / After; `settingsTool.secretReplaced` Se va a reemplazar (no se muestra) / Will be replaced (not shown); `settingsTool.secretField` Pegá la clave acá; Alma no la ve / Paste the key here; Alma never sees it; `settingsTool.native.title` Confirmar cambio de seguridad (existing dialog title reused); plus one label key per setting where the dialog's own label key cannot be reused.

## 7. Constraints and risks
- **Layers touched:** `shared` (tool input schema, the policy functions, field labels, dictionary keys); `coordinator` (the two tools, registered as app tools; a host request to main); `main` (handling that request through the `updateSettings` guard; extending the guard per Q5; Zod for sections `SettingsStore.update` does not validate yet); `renderer` (the change preview and the password field on the approval card; applying interface preferences per Q4).
- **Security / privacy:** a new path by which the model can reconfigure the app, which is the main injection target: a mail or web page saying "set approval mode to allow all" (mitigations: the card, BR-1, Q5, Q1's always-ask class, desktop only per Q7). Secrets: AC-4.x keep them out of the model; a key the person pastes into chat text has already gone to the provider (residual, documented). Reading settings sends agent prompts, MCP commands and channel identifiers to the provider (new disclosure: `docs/security/PRIVACY.md`). `docs/security/RISKS.md` and `CONTROLS.md` updated in the implementation PR. New `ToolRisk` decisions: the read tool `read` (it changes nothing; pending Q1 too), the change tool pending Q1.
- **Performance / platform:** the native dialog blocks main while open, as today. A large change (all agents) must fit the card; the preview truncates long texts (agent instructions) with a "show all".
- **Related:** 040's setting is reachable only if 040 Q1 picks `settings.json`; 042's onboarding writes the same settings and does not depend on this spec. **Depends on 051** (MCP credentials sealed and masked; OAuth login). 050 (Google Calendar, parallel) is a separate connector and does not depend on this spec.

### 7.2 Proposed delivery order
The owner asked for "connect an MCP from the chat" first (2026-11-30), so the MCP part ships as its own slice before the rest of this spec:
1. **Slice 0, spec 051 slice 1** (secrets at rest; may be a `/fix`): MCP header and env values sealed and masked. The connect path below takes secrets only through the card's password field, which has nothing safe to write to until this lands.
2. **Slice 1, this spec, group 6** (a `connect_mcp`-style path, name and shape pending Q10): the model looks up a server on the web, proposes the config as an approval card (risk `publish`, always asks), stdio goes through the native confirmation of `newCommands()`, a remote server that wants OAuth triggers 051's browser login instead of asking for a token in chat. Needs from this spec: the host request of AC-3.3 (not `settings.patch`), Q1 (risk), Q5 (native confirmation for a remote server), Q6 (secrets), Q7 (desktop only), plus Q10 to Q13. Needs from 051: login slice 2 for OAuth servers (a server with a token header works with slice 0 alone).
3. **Slice 2, the rest of this spec** (generic read and change tools for every other setting).
`tests/specs.test.ts` keeps a `draft` spec from advancing while any Open Question is unchecked, so slice 1 cannot be planned until all of this spec's questions are answered; Q13 asks whether to split slice 1 into its own spec instead.

### 7.1 Specs to amend (later, in the implementation PR)
| Spec | Under this spec |
|---|---|
| 006 settings (§1, AC-3.3, BR-7) | A second, model-originated way to change settings, through the same guard; extended guard list (Q5) |
| 004 approvals BR-4, BR-5 | The two new tools in the risk lists (Q1) |
| 026 BR-11 | Only if Q3 allows any remote change |
| 017 MCP | Servers can be added from the chat, same confirmation (AC-3.1) |
| 023 / 006 AC-9.4 | Only if Q4 moves interface preferences or adds a renderer-applied change |
| 051 MCP authentication | The connect path calls 051's host request to start a login; both share the MCP header and env mask |

## 8. Open Questions
- [ ] Q1 `ToolRisk` of the change tool. Recommended: `publish` (always asks in every mode but read-only, never "Always allow", the class the glossary already uses for a model changing what autonomous agents may do), and `read` for the read tool. Options: `write` (follows the approval mode, so under "allow all" or auto-review changes would apply without the person seeing them); split by setting (`write` for cosmetic ones, `publish` for the rest).
- [ ] Q2 Settings Alma must never touch, even with approval. Recommended: remote access (026 BR-11), company mailbox passwords and companies (029 tools exist), migration markers, `attachments.noticeAcknowledged` (it records that the person read a notice), routines (018 tools exist), `vaults` / `activeVault` (chosen in the Vault view, 008). Options: a shorter list; also exclude the approval mode entirely; also exclude agent instructions.
- [ ] Q3 Remote access from the chat. Recommended: keep 026 BR-11 (nothing about remote access from the chat; Alma explains where the switch is). Options: allow narrowing only (turning scopes or remote access off, revoking a device), never widening.
- [ ] Q4 Interface preferences (sounds, music, volume, motion, theme) and what "turn on Alma's sound" means. Recommended: the phrase is ambiguous, so Alma asks which one when unclear; interface preferences stay per-window `localStorage`, and an allowed change is sent as an event every open window applies. Options: move them to `settings.json` (amends 006 AC-9.4); leave them out of reach.
- [ ] Q5 Which changes need a native confirmation beyond today's two (stdio MCP, `always-allow`). Recommended: also adding a tool to `alwaysAllowTools` or to an agent's `autoApproveTools`, giving an agent `run_command` or MCP access (`allowMcp`), editing the auto-review instructions or reviewer, leaving read-only mode, and adding a remote (HTTP) MCP server. Options: only today's two; every change from the chat.
- [ ] Q6 Setting secrets. Recommended: the tool never takes a value; the desktop card shows a password field for the slot and the value goes window → main directly; a key pasted into the chat is not used and Alma says why. Options: accept the value as a tool input and redact it from the stored thread (it would still reach the provider); no secrets from the chat at all (Alma opens the Providers tab).
- [ ] Q7 Where the tools are offered. Recommended: the change tool only in desktop conversations of non-company agents and not to subagents; the read tool everywhere the agent runs. Options: also Telegram (its approval message shows JSON cut at 1500 characters, 004 BR-15, and a native confirmation would still wait at the PC); also the phone with the approve scope.
- [ ] Q8 How a change is shown afterwards and undone. Recommended: the tool card keeps the old → new preview; undo is a new request ("undo that") that proposes the inverse change with the same card; no automatic undo button. Options: an "Undo" button on the finished card (still asking); a history of changes in Settings.
- [ ] Q9 Agent profiles. Recommended: in scope (provider, model, effort, tools, instructions), with the Q5 confirmations for tool widenings; Alma cannot delete the default agent or the last agent (006 AC-5.5). Options: read-only for agents; only provider and model.
- [ ] Q10 (added 2026-11-30) Shape of the MCP connect path. Recommended: a dedicated tool (working name `connect_mcp`, risk `publish`) taking a server name, type, command and arguments or URL, header names, environment keys and allowed tools, because it can carry the web-lookup-aware preview and the hand-off to 051's login; MCP edits and removals go through the generic change tool. Options: only the generic change tool (one less tool, a heavier card for a list of servers).
- [ ] Q11 (added 2026-11-30) A proposed server whose name already exists. Recommended: never overwrite silently (the problem 6 noted in `docs/modules/mcp.md`): the card shows old and new entry and the person allows or refuses. Options: always refuse and ask Alma to choose another name; overwrite after the card.
- [ ] Q12 (added 2026-11-30) May Alma add a stdio server it found on the web, run through `npx`? Recommended: yes, only through the card plus the native confirmation, and only with an explicit pinned version (`package@x.y.z`, never unpinned or `@latest`, as 017 BR-16 does for Chrome DevTools); the card shows the package name and version and warns that a downloaded program will run with the person's permissions. Options: never from a web page (remote servers and a curated list only); allow unpinned. Whether a remote (HTTP) server needs the native confirmation is already Q5; slice 1 ships with Q5's answer.
- [ ] Q13 (added 2026-11-30) Split slice 1 out? Recommended: yes, move group 6, Q10 to Q12 and the MCP half of Q1, Q5, Q6 and Q7 into their own spec (next free number) so the owner's request can be planned as soon as those are answered, leaving this spec for the generic settings tools. Options: keep one spec and answer all of Q1 to Q13 first.
