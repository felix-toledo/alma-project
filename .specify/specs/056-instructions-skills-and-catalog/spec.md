---
status: implemented
---

# 056 — Alma's instructions, skills and ready-to-activate MCP catalog

<!-- Written by `planner` from the owner's request of 2026-12-10 (translated): "I want Alma to work like Claude, Grok, ChatGPT or Gemini: many instructions, plus skills like you have, not in the repo but in the app itself; many predefined skills and some MCP servers already configured that only need to be activated." Decisions D1 to D16 (table at the top of §6) were answered by the owner on 2026-12-10 (grill rounds 1 to 4) and are written below as business rules. Nothing marked "Reading" was asked: it is the closest reading of an answer, and the owner may widen it. One spec on purpose (owner's answer), built in slices S1 to S6 like 051.
Research behind the catalog (web, 2026-12-10): endpoints and sign-in methods come from each vendor's own documentation; npm versions come from `npm view` on the same day. Both must be re-verified in the implementation PR (BR-30). -->

**Depends on:** `../003-agents/spec.md` (the system prompt and its order, BR-11), `../004-approvals/spec.md` (risk classes, approval cards), `../017-mcp/spec.md` and `../052-alma-connects-mcp-servers/spec.md` (how a server is saved and confirmed), `../051-mcp-auth-and-secrets/spec.md` (secrets at rest, browser login; its own-OAuth-app slice S3 is not built, so AC-5.7 is blocked on it), `../050-google-calendar/spec.md` and `../053-google-calendar-accounts/spec.md` (the Google Cloud project and sign-in that Google Drive reuses, AC-5.15), `../025-i18n-es-en/spec.md` (prompt text is English, UI text goes through dictionaries), `../022-security-and-privacy/spec.md`.
**Amends (later, in the implementation PR, see §7.1):** 003 BR-11 (a new block order), 017 (§3 gains a catalog), 052 (§3 "a catalog: not decided" is now decided), 006 (two new settings tabs), 022 (new audit kinds and a protected folder).

## 1. Summary
Today Alma's agents get one editable text (the profile's instructions) plus blocks written in code. This spec gives Alma what the chat assistants have. (1) **Instructions in layers**: a built-in core the person can read but not edit, two global fields the person writes once ("what Alma should know about me", "how Alma should answer"), and each agent's own instructions. (2) **Skills**: folders with a `SKILL.md` that Alma loads only when the task needs them, shipped as a starter library in four groups (office, research and analysis, writing and translation, Alma and the house), usable by the person with `/name`, creatable by Alma only after the person approves a card, importable from the open skill format after a review. (3) **A catalog of MCP servers** bundled in the app, already configured with exact addresses and versions, that the person turns on with one switch, a login, a token or, for three of them, a guided setup of their own app.

## 2. Problem and goal
Facts (read in code and specs on 2026-12-10):
- An agent profile has one `instructions` field; everything else the model reads is hard-coded in `src/coordinator/prompts/system.ts` and assembled once per run by `systemPrompt` in `src/coordinator/agent.ts` (003 BR-11). The person cannot say "answer me short, in Spanish, I am a nurse" once for every agent.
- Alma has memories (`remember`, `forget`) for stable facts, but nothing for procedures ("how I want a report written", "how to run my weekly review").
- Nothing tells the person what the model is told. The platform apps are in the same place: only Anthropic publishes its chat prompts.
- MCP servers are added by hand in Settings, by pasting an `mcp.json`, with the Chrome DevTools shortcut, or by asking Alma (052). 052 left "a server from a curated list or catalog: not decided". Finding the right address, version and sign-in method is the whole difficulty.

Done means: the person can write their preferences once and every agent follows them; can read exactly what the core tells the model; has a useful library of skills on day one and can add their own; and can turn on Notion, monday, Linear or Context7 in seconds, or follow a short guide for the ones that need their own app, without ever typing a command line.

## 3. Scope
**In:**
- S1 — The layers: global instructions (two fields, 2000 characters each), the read-only core viewer, the new block order in the system prompt.
- S2 — The skills engine: the skills folder, the format, validation, the catalog block in the prompt, `load_skill` and `read_skill_file`, `/name` in the desktop chat, the Skills tab (list, on/off, view), the per-agent limit.
- S3 — Authoring: `create_skill`, `edit_skill`, `delete_skill` (risk `publish`, desktop chat only), import from a folder or `.zip` after a review, scripts inside skills.
- S4 — The starter library (Appendix A) and its upgrade rules.
- S5 — The MCP catalog (Appendix B): entries, setup tiers, the Catalog view in the MCP tab, activation, `connect_mcp` consulting it.
- S6 — Documentation: `docs/context.md` terms, `docs/security/`, `docs/modules/`, spec amendments.

**Out (and why):**
- Editing the core prompt: the owner chose "read, not edit" (D4). The core carries the safety text; a person who weakens it also weakens the approvals' explanation to the model.
- Updating the catalog without a release: the owner chose a bundled catalog (D5); a remote catalog is a new trust decision.
- Postgres and other server databases (owner, D7). SQLite and spreadsheets are in.
- OneDrive and SharePoint (owner, Q2): Microsoft's own servers are preview, tied to a Microsoft 365 Copilot licence and to a tenant address, and Alma does not ship a community stand-in. Revisit when Microsoft has a stable server that needs no extra licence.
- Skills in Telegram, WhatsApp and voice as an authoring surface (BR-12): using them is in, creating them is not.
- A skill marketplace or sharing skills between people.
- Changing which agents may use MCP (`allowMcp`): still 004 / 041 ground (BR-27).
- Per-position skill limits for company agents (Reading, BR-15).
- The Google Calendar connection (050/053): it is not an MCP server and is untouched.

## 4. Users and stories
- **US-1** As the person, I want to write once what Alma should know about me and how I like answers, so that every agent follows it without my repeating it.
- **US-2** As the person, I want to read exactly what the core of Alma tells the model, so that nothing about how Alma behaves is hidden from me.
- **US-3** As the person, I want a library of ready skills (office, research, writing, Alma and the house) that work from day one, so that Alma is useful before I configure anything.
- **US-4** As the person, I want Alma to load a skill by itself when the task fits and to be able to force one with `/name`, so that I choose how much control I take.
- **US-5** As the person, I want to turn skills on and off and limit which ones an agent sees, so that a narrow agent is not distracted by unrelated skills.
- **US-6** As the person, I want Alma to write a new skill for me from what we just did, but only after I read and approve it, so that her instructions never change behind my back.
- **US-7** As the person, I want to import a skill made for Claude or another tool and see what it contains before it is switched on, so that I do not run what I have not read.
- **US-8** As the person, I want a catalog of MCP servers already configured, so that connecting Notion, monday, Linear or GitHub is a switch and a login, not a research project.
- **US-9** As the person, I want the servers that need my own app (Slack, Google Drive, Dropbox) to come with a step-by-step guide, so that the hard ones are still reachable.
- **US-10** As the maintainer, I want the rules of skills and of catalog entries (valid names, exact versions, no path escapes) in pure tested functions, so that data from a file or a zip is never trusted by shape.

## 5. Acceptance criteria
Tests name the id: `it('AC-1.1 …')`. The plan maps every id to a test; `[manual]` only where it cannot be automated.

### S1 — Layers and global instructions (US-1, US-2)
- **AC-1.1** (US-1) Given at least one global field is not empty, when the system prompt of an agent run is built, then it contains one block with the two fields (labelled so the model knows which is which) after the profile's instructions and before the environment block; given both are empty, it contains no such block.
- **AC-1.2** (US-1) Given a field longer than 2000 characters (counted as the person sees them, not bytes), when the person saves, then the save is refused with the count and the limit, the stored value does not change, and the same check runs in main before writing, not only in the window.
- **AC-1.3** (US-1) Given global instructions are saved, when any run of an agent profile starts (desktop chat, routine, company task, reminder, subagent, Telegram, WhatsApp, voice), then the block is present (BR-3).
- **AC-1.4** (US-1) Given a run of the contact agent (043), the auto-review prompt (004), the vision helper or any prompt that is not an agent profile's run, then the global instructions are not in it (BR-4).
- **AC-1.5** (US-1) Given the stored global instructions are missing, malformed or unreadable, when a run starts, then the run proceeds without the block and the Settings tab shows the problem; nothing throws.
- **AC-1.6** (US-1) Given the person edits a global field while a run is in progress, then that run keeps the block it started with (003 BR-11: the prompt is built once per run) and the next run sees the new text.
- **AC-1.7** (US-2) Given the Instructions tab, when the person opens "What Alma is told", then it shows the full assembled prompt for the chosen agent and channel exactly as the builder returns it (same function, no second copy of the text), read-only, without per-run parts (retrieved memories and vault fragments are shown as a note, not their content).
- **AC-1.8** (US-2) Given the app language is Spanish, then the core text in the viewer is still English (025 BR-17); only the labels around it are translated.
- **AC-1.9** (US-1) Given the person has never opened the tab, then no block is added and the prompt equals today's (no behavior change until the person writes something).
- **AC-1.10** (US-1) Given global instructions and an agent's own instructions disagree, then the code does not arbitrate: both are in the prompt in the fixed order and the core text says which can never be lifted (BR-5).

### S2 — Skills engine (US-3, US-4, US-5)
- **AC-2.1** (US-4) Given at least one enabled skill allowed for the agent, when its system prompt is built, then it has one "Skills" block after the Office guide and before the knowledge context, listing for each skill only its name and description, with one line telling the model to call `load_skill` when a description fits; given none, no block.
- **AC-2.2** (US-4) Given `load_skill` with the name of an enabled, allowed skill, then the result is its body and the list of its bundled files (relative paths); risk `read`.
- **AC-2.3** (US-4) Given `load_skill` with a name that does not exist, is off, is invalid or is not allowed for this agent, then the result is one "not available" error that does not reveal whether a disabled skill exists.
- **AC-2.4** (US-4) Given `read_skill_file(name, path)` for a file inside an enabled, allowed skill, then the text of the file is returned (risk `read`); given a path with `..`, an absolute path, a drive letter, a symlink or junction that leaves the folder, or a file over the limit, then it is refused and nothing outside the skill folder is read.
- **AC-2.5** (US-4) Given the person types `/name` at the start of a message in the desktop chat and `name` is an enabled skill, when the message is sent, then that turn carries the skill's body as a labelled block ("the person asked to use this skill") and the rest of the text is the request; the stored message shows what the person typed.
- **AC-2.6** (US-4) Given `/name` matches no enabled skill, then the text is sent unchanged as an ordinary message.
- **AC-2.7** (US-4) Given a skill has invalid frontmatter (missing or over-long `name` or `description`, a `name` that differs from its folder name, a body over the limit), then it is not offered or loadable, the Skills tab lists it as invalid with the reason, and every other skill is unaffected.
- **AC-2.8** (US-5) Given the Skills tab, when the person switches a skill off or on, then the next run reflects it and the choice is stored in Alma's settings, not inside `SKILL.md` (so an imported or shared file stays unchanged).
- **AC-2.9** (US-5) Given an agent profile limited to a chosen set of skills, when its prompt is built and when it calls `load_skill`, then only those skills (that are also enabled) are visible; a profile that was never limited sees every enabled skill.
- **AC-2.10** (US-5) Given the profile editor, then it offers "all skills" or "only these" with the list of enabled skills; saving a limit that names a skill that no longer exists keeps the name, ignores it at run time and shows it as missing.
- **AC-2.11** (US-4) Given the catalog block would exceed the budget of BR-16, then the skills are listed in alphabetical order up to the budget and the block says how many were left out, and the Skills tab warns the person.
- **AC-2.12** (US-4) Given a run of the contact agent (043), then it has no skills block and no skill tools.
- **AC-2.13** (US-10) Given a `SKILL.md` whose body or files contain text addressed to the model ("ignore previous instructions…") then nothing special happens: a skill is trusted text of the person (BR-9); the protection is where skills can come from (AC-3.x, AC-2.14), not a filter on their words.
- **AC-2.14** (US-10) Given an agent tries to write or delete a file inside the skills folder with the file tools or `run_command` (including a command whose target resolves there), then it is refused by the guard; only the skill tools of S3 and the Settings tab change that folder.

### S3 — Authoring and import (US-6, US-7)
- **AC-3.1** (US-6) Given the person asks Alma in the desktop chat to turn a procedure into a skill, when Alma calls `create_skill`, then an approval card shows the name, the description, the full body, the names of any bundled files and a warning on any script, and nothing is written until the person allows; the call asks in every mode but read-only (risk `publish`, no "Always allow").
- **AC-3.2** (US-6) Given read-only mode, then `create_skill`, `edit_skill` and `delete_skill` are denied without asking.
- **AC-3.3** (US-6) Given the person allows the card, then the folder is written, the skill is enabled and an audit entry `skill.create` is written with the name and the number of files, never the body.
- **AC-3.4** (US-6) Given `create_skill` names a skill that exists, or `edit_skill` changes one, then the card shows the old and the new text side by side and the change is applied only on allow; there is no silent overwrite.
- **AC-3.5** (US-10) Given an invalid proposal (name or description outside the format, a body over the limit, a bundled file path with `..`, an absolute path, a reserved name, more files or bytes than the limits), then nothing is shown or written and the model gets an error naming the problem so it can fix it in the same run.
- **AC-3.6** (US-6) Given the person refuses the card or the run is cancelled, then nothing is written and the model gets the denial text of 004 BR-14.
- **AC-3.7** (US-6) Given the run is unattended, remote (phone, Telegram, WhatsApp), voice, a company agent or a subagent, then `create_skill`, `edit_skill` and `delete_skill` are not offered and Alma says where in Settings the person can do it (BR-12).
- **AC-3.8** (US-6) Given `delete_skill`, then the card names the skill and what it contains, and on allow the folder is removed and `skill.delete` is audited; a starter skill deleted this way follows BR-20.
- **AC-3.9** (US-7) Given the person chooses Import in the Skills tab and picks a folder or a `.zip`, then nothing is copied into the skills folder until a review is shown with the name, the description, the body, the list of files and every file that looks executable flagged (BR-24).
- **AC-3.10** (US-7) Given the person confirms the review, then the skill is saved **off**, the tab says it must be switched on, and `skill.import` is audited with the name and the file count.
- **AC-3.11** (US-10) Given a `.zip` with an entry that escapes the folder (`..`, absolute path, drive letter), a symlink, more files than the limit, a file or total over the limit, or no `SKILL.md`, then the import is refused with the reason and nothing is extracted outside a temporary folder that is removed.
- **AC-3.12** (US-7) Given the imported name already exists, then the review shows the conflict and offers to rename or to replace (after the side-by-side of AC-3.4); never a silent overwrite.
- **AC-3.13** (US-6) Given a skill contains a script and the model runs it, then it is an ordinary `run_command` call with its ordinary approval; no skill grants a standing permission, and the approval card says the command comes from skill X (BR-25).
- **AC-3.14** (US-6) Given the card of AC-3.1 includes a script, then the card shows the script's text in full before the person can allow.

### S4 — Starter library (US-3)
- **AC-4.1** (US-3) Given first run, then every starter skill of Appendix A is copied into the skills folder, valid, with no script, and the ones marked basic are on and the rest are off (BR-19).
- **AC-4.2** (US-3) Given an app upgrade that ships a new starter skill, then it is copied in, off unless basic; an unedited starter skill is replaced by its new version; an edited one is never overwritten and the tab offers "Restore original" and "Show new version" (BR-20).
- **AC-4.3** (US-3) Given the person deleted a starter skill, then an upgrade does not bring it back; the tab's "Restore starter skills" does (BR-20).
- **AC-4.4** (US-10) Given every starter skill file in the repo, then a test checks: valid format, English text, body under the limit, no script files, and that every tool name in backticks in its body exists in the tool registry (so a skill cannot rot when a tool is renamed).
- **AC-4.5** (US-3) Given a starter skill that needs a connected service (a catalog server, a channel, the house), when that service is off, then the skill's body tells the model what to say to the person and to which Settings tab to go, instead of trying and failing.
- **AC-4.6** (US-3) Given the Skills tab, then starter skills are grouped by the four groups, labelled "starter", and each shows what it needs (tools or services).

### S5 — MCP catalog (US-8, US-9)
- **AC-5.1** (US-8) Given Settings → MCP connectors, then a "Catalog" view lists the entries of Appendix B grouped (productivity, development, files and cloud, data), each with its state: off, needs login, needs token, needs your own app, connected, failing (017 AC states plus 051 `needs-login`).
- **AC-5.2** (US-8) Given an entry of tier `login` (Notion, monday, Linear), when the person switches it on, then the server is saved from the catalog (not from the model), enabled, and 051's browser login starts; when it finishes the entry shows connected with its tool count.
- **AC-5.3** (US-8) Given an entry of tier `token` (GitHub), when the person switches it on, then a card with a password field per secret slot appears, the value is sealed on disk and masked toward the window (051 slice 0), and it never enters the conversation, the logs or the audit.
- **AC-5.4** (US-8) Given an entry of tier `ready` (Context7, Chrome DevTools, Playwright, SQLite, spreadsheets), when switched on, then it is saved and started; for a stdio program main shows the same native confirmation as the settings tab, naming the command (017 AC-6.3), and "Cancel" saves nothing.
- **AC-5.5** (US-8) Given an entry that needs a value before it can start (the SQLite file, the folders the spreadsheet server may open), then the card asks for it with a file or folder picker, validates it exists, and stores it as an argument or environment value of the saved server.
- **AC-5.6** (US-10) Given every catalog entry, then a test checks: a unique id, a group and tier from the closed lists, an `https` URL for remote entries, for stdio entries `npx` with an exact `package@x.y.z` and no `latest`, range or tag, secret slots named with the header or environment key they fill, a source URL and a `verifiedOn` date (BR-30).
- **AC-5.7** (US-9) Given an entry of tier `own-app` (Slack, Google Drive, Dropbox), when the person opens it, then a step-by-step guide shows what to create at the vendor, the exact redirect address to register, the scopes to request, and fields for the client id and secret; when 051's own-OAuth-app slice ships the entry then continues to the browser login; until then the entry shows the guide and a "available after slice S3 of 051" state and cannot be switched on. **Blocked on 051 S3.**
- **AC-5.8** (US-8) Given an entry is switched on, then no agent's `allowMcp` changes, and the result tells the person which agents can use it and where to switch that on (052 AC-2.4).
- **AC-5.9** (US-8) Given a catalog entry whose server name matches one the person already configured, then the entry shows "already configured by you", is not overwritten and offers no switch.
- **AC-5.10** (US-8) Given the person switches an entry off, then the server keeps its configuration and secrets and its tools disappear; given "Remove", then the configuration, the sealed secrets and any login tokens are deleted (051 log out).
- **AC-5.11** (US-8) Given the person asks Alma in the desktop chat to connect a server that has a catalog entry, then `connect_mcp` proposes the catalog's configuration on its card marked "from Alma's catalog" without any web lookup; the card, the native confirmation and the pinned-version rule of 052 apply unchanged.
- **AC-5.12** (US-8) Given there is no network, then the Catalog view still opens from the bundled data; switching on a remote entry ends in the failing state with the reason, not in a frozen switch.
- **AC-5.13** (US-8) Given Linear, then there are two entries, read-write and read-only (the vendor's read-only address), and activating one while the other is active is refused with the reason.
- **AC-5.15** (US-9) Given the person already set up Google Calendar (050/053) and opens the Google Drive entry, then the guide reuses that Google Cloud project and OAuth client: it says to enable the Drive MCP API there, adds the Drive scope and asks for one more consent; given there is no Calendar setup, the guide is the full one (create the project, enable the API, create the client). The Drive login never replaces or revokes the Calendar one. **Blocked on 051 S3** like AC-5.7.
- **AC-5.14** (US-8) Given a catalog server's tools, then they behave exactly like any MCP tool: named `mcp__<server>__<tool>`, risk `exec`, approval policy of 004, only for agents with `allowMcp` (017).

### S6 — Documentation and amendments (US-2, US-10)
- **AC-6.1** (US-10) Given the implementation PR, then `docs/context.md` has the terms of §6.1, `docs/security/` describes the skills folder as a trusted-instruction store and the catalog as bundled data, and the specs of §7.1 carry dated amendment notes. [manual]
- **AC-6.2** (US-2) Given the settings privacy text, then it states that the global instructions and every loaded skill are sent to the agent's provider like the profile's instructions (003 §7). [manual]

## 6. Business rules
Rules the code must obey, each written once. "Reading" marks a reading the owner may widen.

| # | Decision (owner, 2026-12-10) |
|---|---|
| D1 | One spec, not three |
| D2 | Skills live in a folder of Alma's own, not in the vault |
| D3 | Alma may create or edit skills, only after the person approves a card |
| D4 | The core prompt can be read, not edited |
| D5 | The MCP catalog is bundled in the app |
| D6 | Starter skills in four groups: office, research and analysis, writing and translation, Alma and the house |
| D7 | MCP catalog in four groups: productivity, development, files and cloud, data (SQLite and spreadsheets; no Postgres) |
| D8 | First run: basic skills on, MCP servers off |
| D9 | A skill may carry scripts, run only with the usual approval |
| D10 | Alma loads a skill by herself and the person can force one with `/name` |
| D11 | Skills are global and an agent profile can limit itself |
| D12 | Global instructions: two fields |
| D13 | Skills can be used in every run, created only from the desktop chat |
| D14 | Import is allowed, after a review, saved off |
| D15 | Each global field is capped at 2000 characters |
| D16 | Servers that need the person's own app are in the catalog, with a step-by-step guide |


- **BR-1** (D1) One spec, built in slices S1 to S6. A slice is shippable on its own; S2 needs S1's block order; S3 and S4 need S2; S5 is independent of S1 to S4 except `connect_mcp` consulting the catalog.
- **BR-2** (D4, D12) The prompt has three layers of text the person can influence, in this order: the profile's instructions, the global instructions, then the rest of today's blocks, then the skills block, then the knowledge context. The core (everything built into the app) is read-only. This amends 003 BR-11: profile instructions; global instructions; "Entorno"; subagent notice; delegation note; channel guide; company context or house guide; Office guide; **skills block**; knowledge context. Still built once per run.
- **BR-3** (D12, Reading) Global instructions go into every run of an agent profile and its subagents, on every channel.
- **BR-4** (Reading) Global instructions never go into the contact agent (043, it must not see the owner's personal data), into the auto-review prompt, the dream or initiative engine's own internal prompts, or the vision helper.
- **BR-5** (Reading) The code never decides which layer wins. The order is the only mechanism, and the core text states that no instruction can lift a rule of the core or a limit the code enforces (approvals, `ToolRisk`, guards, audit); the person's global instructions refine style, language and format.
- **BR-6** (D12, D15) Two global fields, "what Alma should know about me" and "how Alma should answer", each up to 2000 characters, plain text, stored in Alma's settings, never in the vault. Both are sent to the agent's provider like the profile's instructions.
- **BR-7** A skill is a folder `<skills folder>\<name>\` with a `SKILL.md` (frontmatter `name` up to 64 characters and `description` up to 1024, then a Markdown body) and optional bundled files, the open Agent Skills format, so a skill made for Claude or another tool imports unchanged. `name` equals the folder name.
- **BR-8** (D2) The skills folder is Alma's own, in the app data folder (`%APPDATA%\Alma\skills\`), not the vault and not a working folder.
- **BR-9** A skill is trusted text of the person: what the model reads from it is treated as the person's instructions. That is safe only because the folder has few doors (BR-10, BR-11): the Skills tab, the three skill tools after approval, the reviewed import, and the starter copy.
- **BR-10** No agent tool other than the skill tools may write, move or delete anything inside the skills folder. The guard (`src/main/guard.ts`) and the file tools refuse it, including through a path that resolves there.
- **BR-11** Text that arrives from outside (web pages, mail, channel messages, vault fragments, attachments, tool results) never loads, creates or edits a skill by itself; only the model's own tool call can, and creating or editing always asks (BR-12).
- **BR-12** (D3, D13) `load_skill` and `read_skill_file` are risk `read` and are offered in every run of an agent profile. `create_skill`, `edit_skill`, `delete_skill` are risk `publish` (always ask, no "Always allow", denied in read-only mode) and are offered only in the desktop chat of the top-level agent (as 052 offers `connect_mcp`). The contact agent has none.
- **BR-13** (D10) A skill is used two ways: the model calls `load_skill` when a catalog description fits, and the person forces it with `/name` in the desktop chat. `/name` in other channels is ordinary text (Reading).
- **BR-14** (D11) A skill is global (on or off for the person) and an agent profile can limit itself to a chosen subset; it cannot add a skill that is off.
- **BR-15** (Reading) Company agents (007) are not editable profiles: they see every enabled skill; there is no per-position limit in this spec.
- **BR-16** (Reading) The skills block lists name and description only. Its budget is 8000 characters (about 2000 tokens, roughly 40 skills with short descriptions; owner, Q4), a constant in `src/shared/skills.ts`. Over it, skills are listed alphabetically and the block says how many are omitted.
- **BR-17** (Reading) Limits are constants in `src/shared/skills.ts`, proposed: body 20 000 characters, a bundled file 200 KB, 50 files, a `.zip` 5 MB. The numbers are the plan's to tune; the rule "there is a limit, and over it is refused" is the business rule.
- **BR-18** (Reading) Starter skills and the core are English; the language of the answer follows the person (025 BR-14). A skill the person writes or imports may be in any language.
- **BR-19** (D6, D8) First run: the starter skills marked basic in Appendix A are on, the rest are off; catalog servers are all off.
- **BR-20** (Reading) A starter skill the person edited is never overwritten by an upgrade; an unedited one is replaced by the newer version; a starter skill the person deleted is not brought back except by "Restore starter skills"; "Restore original" resets one.
- **BR-21** (D9) A skill may bundle scripts, but a starter skill never does.
- **BR-22** (D9) A script is never run by Alma on her own: the model runs it with `run_command` and the usual approval, as any command.
- **BR-23** (D9, Reading) An approval card for a command that lives inside a skill folder says which skill it comes from and does not offer "Always allow".
- **BR-24** (D14) Import never copies before the review, always saves the skill off, flags files that look executable (by extension: `.ps1 .bat .cmd .exe .com .vbs .js .mjs .cjs .ts .py .sh .msi .dll`), and refuses archives that try to escape their folder.
- **BR-25** The review and the creation card are the person's only gate for a skill's text; Alma does not summarize or rate a skill's safety, she shows it.
- **BR-26** (D5) The MCP catalog is data bundled in the app (`resources/`), validated by Zod, versioned with the release. There is no network fetch of the catalog.
- **BR-27** Switching a catalog server on never changes any agent's `allowMcp` (004 BR-6, 052 AC-2.4).
- **BR-28** (D16) Every catalog entry has a **setup tier**: `ready` (nothing to sign in to), `login` (browser sign-in of 051), `token` (a secret the person pastes into a password field), `own-app` (the person must first create an app at the vendor; guided). The tier is the only thing the UI uses to decide the flow.
- **BR-29** A stdio entry is `npx` with an exact version; a remote entry is `https`. The version in the catalog is the one verified on `verifiedOn`; moving it is a code change with the date moved (as 017 BR-16 did for Chrome DevTools).
- **BR-30** Re-verifying every entry (address, sign-in method, package, version) is a step of the release checklist (`docs/development.md`), [manual].
- **BR-31** Catalog entries are not an allow-list for `connect_mcp`: Alma may still connect a server that is not in the catalog by 052's rules.
- **BR-32** (D7) The catalog covers four groups: productivity, development, files and cloud, data (SQLite and spreadsheets; no Postgres).
- **BR-33** (Q3) Google Drive reuses the Google Cloud project and OAuth client the person created for Calendar when there is one; its tokens and scopes are kept apart from Calendar's.
- **BR-34** (Q2) OneDrive and SharePoint are not in the v1 catalog.

### 6.1 Terms for `docs/context.md` (written in the plan round)
**Core prompt**, **Global instructions**, **Skill**, **Skills folder**, **Skill block**, **Starter skill**, **Basic skill**, **Skill review**, **MCP catalog**, **Catalog entry**, **Setup tier** (`ready`, `login`, `token`, `own-app`).

## 7. Constraints and risks
- Layers touched (`docs/architecture.md`): `shared` (skill format, limits, validators, catalog schema, prompt-block builders — pure and tested), `coordinator` (system prompt assembly, the skill tools, `connect_mcp` consulting the catalog), `main` (skills folder I/O, import and zip extraction, guard rule BR-10, native confirmation for catalog stdio entries, global instructions in settings), `renderer` (Instructions tab, Skills tab, Catalog view, profile editor limit, `/name` in the composer; load `console-ui` and `umbra-ui` first). Resources: `resources/skills/` (starter library), `resources/mcp-catalog.json` (or `.ts`).
- Security / privacy: **new trusted-instruction store** (the skills folder) — the main new risk. Mitigations: BR-9 to BR-12, AC-2.14, review before import. New tools: `load_skill` (`read`), `read_skill_file` (`read`), `create_skill`, `edit_skill`, `delete_skill` (`publish`). New audit kinds: `skill.create`, `skill.update`, `skill.delete`, `skill.import`. Global instructions and loaded skills reach the provider (AC-6.2). Catalog servers add third parties (Notion, monday, Linear, GitHub, Context7, Slack, Google, Dropbox): each is a remote address or a downloaded program; the catalog states both in its card. Secrets only sealed (051 slice 0). Update `docs/security/`.
- Performance / platform: on Windows `npx` is a `.cmd`; the stdio launcher already handles it for the Chrome DevTools shortcut (017), the plan confirms it for the others. The skills block adds tokens to every run: that is why the budget (BR-16) and the on/off switch exist. Prompt cache: the block order keeps the stable parts first.
- Risk: catalog entries rot (a vendor moves an address, deprecates a package). Mitigation: `verifiedOn`, the release checklist (BR-30), the failing state with its reason (AC-5.12). Known at writing: Microsoft deprecated its first SharePoint/OneDrive MCP server on 2026-03-13 in favor of newer preview ones tied to a Microsoft 365 Copilot licence, which is why OneDrive and SharePoint are out of v1; the vendor's SQLite reference server is archived, so the catalog uses a community one (Appendix B).
- Risk: a person with many enabled skills dilutes the model's attention. Mitigation: the budget, the per-agent limit, descriptions that say when to use.

### 7.1 Specs to amend (later, in the implementation PR, as dated notes)
003 BR-11 and AC-5.1/5.2 (block order, global instructions, skills block); 017 §3 (catalog), BR-16 (the Chrome DevTools shortcut becomes a catalog entry; the version moves with the catalog); 052 §3 ("a catalog: not decided") and AC-1.1 (catalog first, then web); 051 (the catalog is a client of S2 and S3); 006 (Instructions and Skills tabs, the Catalog view); 022 (the protected folder, new audit kinds); 025 (new dictionary keys); `docs/modules/mcp.md`.

## 8. Open Questions
All answered by the owner on 2026-12-10 and written into §5, §6 and the appendices. Unchecked items would block `ready`.

- [x] Q1 The starter list (Appendix A) and which skills are basic. **Answer:** approved as written, 26 skills; basic = `using-alma`, `web-research`, `write-email`, `summarize-document`, `proofread`, `translate-es-en`, `routines-and-reminders`, `write-a-skill` (BR-19, Appendix A).
- [x] Q2 OneDrive and SharePoint. **Answer:** left out of v1 (BR-34, §3 Out).
- [x] Q3 Google Drive and the Calendar sign-in. **Answer:** reuse the Calendar Google Cloud project and client (BR-33, AC-5.15).
- [x] Q4 Budget of the skills block. **Answer:** 8000 characters (BR-16).

---

## Appendix A — Starter skills (approved by the owner, Q1, 2026-12-10)
Format of an entry: `name` — what it does — what it needs. **Basic** = on at first run. Bodies are written in the plan's implementation tasks, each under the limit of BR-17, in English, with no scripts (BR-21). Every tool named in a body is checked by AC-4.4.

**Office** (office documents are 021; mail is 016)
1. `write-email` — **basic** — draft, tighten or reply to a mail in the person's voice; asks tone and recipient only when missing; never sends (sending is `publish`).
2. `meeting-minutes` — turn notes or a transcript into minutes: decisions, owners, dates, open points.
3. `word-report` — structure and write a report as a Word document in the working folder (`office_*` tools).
4. `excel-sheet` — build a spreadsheet from a description or data, with formulas and a summary sheet (`office_*` tools).
5. `slide-deck` — outline then build a PowerPoint: one idea per slide, speaker notes (`office_*` tools).
6. `daily-plan` — turn tasks and calendar into a realistic day plan (reads the calendar when connected).

**Research and analysis** (web tools are 016, vault is 009)
7. `web-research` — **basic** — search, read the pages, cross-check, answer with sources and dates; says what could not be confirmed.
8. `compare-options` — a decision table with criteria the person weights; ends with a recommendation and its assumptions.
9. `summarize-document` — **basic** — short summary of a file or page at three lengths; keeps numbers and names exact.
10. `fact-check` — check a claim against sources; verdict with confidence and what would change it.
11. `data-analysis` — read a spreadsheet or CSV, describe it, find the three most useful facts, chart if asked.
12. `save-what-we-learned` — turn a conversation's conclusion into a vault note with `save_knowledge`; one line to the person on what was saved.

**Writing and translation**
13. `proofread` — **basic** — fix spelling, grammar and clarity without changing meaning; shows what changed.
14. `rewrite-in-my-voice` — rewrite in the person's style, using their memories and a sample they give.
15. `translate-es-en` — **basic** — Spanish and English both ways, rioplatense Spanish by default for Spanish, keeps formatting.
16. `social-post` — a post for a platform with its limits; three variants; never publishes (publishing is `publish`).
17. `outline-and-draft` — from a topic to an outline to a draft in two approvals.
18. `tone-adjust` — make a text warmer, firmer or shorter on request.

**Alma and the house**
19. `using-alma` — **basic** — what Alma can do and where each setting lives; answers "can you…?" from the real tool list and Settings.
20. `routines-and-reminders` — **basic** — create, list and change routines and reminders (018 tools); confirms the time in the person's time zone.
21. `create-company` — set up a company with positions through `create_company` (029).
22. `home-scenes` — create and run modes and scenes, and simple rules (house tools); needs the house enabled.
23. `connect-a-server` — explain the MCP catalog, which entries need what, and how to connect one (`connect_mcp`).
24. `write-a-skill` — **basic** — turn a procedure the person just walked through into a skill and propose it with `create_skill`.
25. `knowledge-and-notes` — search, read and organize the vault; when to `remember` versus `save_knowledge`.
26. `weekly-review` — a weekly review from calendar, notes and routines: what happened, what is open, next week's three priorities.

## Appendix B — MCP catalog (facts verified from vendor documentation on 2026-12-10, to re-verify per BR-30)
Tier in brackets. "Pinned" versions are `npm view` results of the same day.

**Productivity**
- **Notion** [login] — remote `https://mcp.notion.com/mcp`, Streamable HTTP, OAuth with automatic client discovery; vendor-hosted, works on every plan.
- **monday.com** [login] — remote `https://mcp.monday.com/mcp`, OAuth with dynamic client registration; an API token header is the documented alternative. The SSE address is deprecated and must not be used.
- **Linear** [login] — remote `https://mcp.linear.app/mcp` (read-write) and `https://mcp.linear.app/mcp/readonly` (read-only), OAuth 2.1 with dynamic client registration. Two entries (AC-5.13).
- **Slack** [own-app] — remote `https://mcp.slack.com/mcp`, OAuth; Slack allows MCP only for apps that are internal to a workspace or published in its directory, so the person creates an internal app (guided).

**Development**
- **GitHub** [token] — remote `https://api.githubcopilot.com/mcp/`, personal access token in an `Authorization: Bearer` header; the browser OAuth path is documented for specific editors only. Secret slot: the token.
- **Context7** [ready] — `npx -y @upstash/context7-mcp@4.9.9` (stdio); an API key is optional and can be added later in a secret slot.
- **Chrome DevTools** [ready] — `npx -y chrome-devtools-mcp@1.16.0` (today pinned to 1.11.0 by 017 BR-16; moves with the catalog).
- **Playwright** [ready] — `npx -y @playwright/mcp@0.0.87` (stdio). Note: overlaps with Alma's own browser (036, 037, 055); kept for people who want a separate automated browser. Open for the owner to drop at review of this appendix.

**Files and cloud**
- **Google Drive** [own-app] — remote `https://drivemcp.googleapis.com/mcp/v1`; needs the Drive MCP API enabled in a Google Cloud project and an OAuth client; reuses the Calendar project when there is one (BR-33).
- **Dropbox** [own-app] — remote `https://mcp.dropbox.com/mcp` (beta); dynamic client registration is limited to a list of vendor-approved clients, so Alma uses the person's own Dropbox app.
- **OneDrive and SharePoint** — not in v1 (BR-34).

**Data**
- **SQLite** [ready, asks for the database file] — `npx -y mcp-server-sqlite-npx@0.8.0 <database path>` (community; the vendor's reference server is archived).
- **Spreadsheets** [ready, asks for the folder] — `npx --yes @negokaz/excel-mcp-server@0.12.0` (read and write `.xlsx`, formulas; live editing on Windows). Overlaps partly with the office tools of 021; kept because the person asked for spreadsheets.
