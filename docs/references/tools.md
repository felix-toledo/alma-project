# Agent tools reference

Every tool an agent can call, grouped by module. All rows were checked against the code (`defineTool({ name: … })` objects
and `agent.ts`). Tool names, risk values and file names are the literal ones from the code. For the behavior of each
module see the module docs: [files and commands](../modules/files-and-commands.md), [office and drawings](../modules/office-and-drawings.md),
[images](../modules/images.md), [vault and knowledge](../modules/vault-and-knowledge.md), [routines](../modules/routines.md),
[web and mail](../modules/web-and-mail.md), [Telegram](../modules/telegram.md), [WhatsApp](../modules/whatsapp.md),
[Instagram](../modules/instagram.md), [home](../modules/home.md), [companies](../modules/companies.md), [MCP](../modules/mcp.md),
[agents](../modules/agents.md) and [approvals](../modules/approvals.md).

## 1. Risk and approval

Each tool declares one `ToolRisk` (`src/coordinator/tools/types.ts:15`). The approval decision lives in `authorize()`
(`src/coordinator/approval.ts:135`), called from `executeTool()` in `src/coordinator/agent.ts:323`.

| Risk | Meaning (from the code comment) |
|---|---|
| `read` | Never needs approval. |
| `write` | Goes through the approval policy (changes files, devices, schedules, spends money on images). |
| `exec` | Goes through the approval policy (runs programs). Also the risk assigned to every MCP tool (see below). |
| `memory` | Alma's own notes in the vault, reminders, internal company task board, own Telegram chat. Written without asking; blocked only in read-only mode. |
| `home` | Everyday control of the house (lights, scenes, the plan). Like `memory`, never asks. |
| `publish` | Acts on the outside world in the user's name. The user approves every single call. |

Approval modes (`ApprovalMode`, `src/shared/types.ts:7`; labels in `src/renderer/src/lib/format.ts:3`; default
`needs-approval`, `src/shared/defaults.ts:199`):

| Risk | «Pedir aprobación» (`needs-approval`) | «Auto-review» (`auto-review`) | «Permitir todo» (`always-allow`) | «Solo lectura» (`blocked`) |
|---|---|---|---|---|
| `read` | Runs, no question | Runs, no question | Runs, no question | Runs, no question |
| `memory` | Runs, no question | Runs, no question | Runs, no question | Denied («Bloqueado por el modo de aprobación») |
| `home` | Runs, no question | Runs, no question | Runs, no question | Denied |
| `write`, `exec` | Asks the user, unless the tool is in the agent's `autoApproveTools`, the company auto-approve list or `alwaysAllowTools` | A reviewer model judges it; `allow` runs it, `flag` asks the user (flagged), a reviewer error asks the user. The same exceptions skip the review | Runs, no question | Denied (the exceptions do not apply) |
| `publish` | Asks the user every time, with no "always allow" button | Same as Pedir: asks every time | Same: asks every time | Denied |

Details that matter and are easy to miss, all in `approval.ts`:

- Order of checks: `read` passes first, then `blocked` denies everything else (so in Solo lectura even `memory` and `home` tools stop), then `memory` and `home` pass, then `publish`, then the `autoApprove` / `alwaysAllowTools` lists, then the mode (`approval.ts:136-173`).
- `publish` ignores the mode, `autoApproveTools` and `alwaysAllowTools`. The approval card is built with `allowAlways = false`, so the choice "always" does not exist for it.
- In a company, `publish` first goes to the agent's boss, an LLM review in the boss's voice (`bossReview`). If the boss flags it, the call is rejected without reaching the user; if the boss allows it, the user is still asked. If the agent reports straight to the board (no boss), only the user is asked. If the boss review fails, the user is asked with the error as reason.
- Choosing "always" on a `write`/`exec` tool adds it to `alwaysAllowTools` (`src/coordinator/index.ts:237`); the rule is by tool name, not by input.
- Switching to Permitir todo needs a native confirmation dialog in the main process (`src/main/index.ts:359`). Its text says publications keep asking.
- `delegate_task` is not authorized as a tool: `executeTool` calls `delegate()` before `authorize()` (`agent.ts:338`). The subagent's own tool calls are authorized one by one.
- Tools that are not in the registry (every MCP tool) get `risk = 'exec'` (`agent.ts:374`), so they follow the `write`/`exec` row.
- `COMPANY_AUTO_APPROVE` (`agent.ts:25`): in a company, `write_file`, `edit_file`, `office_create`, `office_edit`, `generate_image` and `compose_image` are added to the auto-approve list. `run_command` still asks.
- Audit: every call whose risk is not `read` is recorded with `audit()` (`agent.ts:396`).
- Input is validated with the tool's Zod schema before anything runs; invalid input returns an error result and no approval is asked (`agent.ts:343`). Results go back through `truncateMiddle` (60,000 characters, see [limits.md](limits.md)).

## 2. Who gets which tools

`runAgent()` (`agent.ts:254`) builds the tool list of every run from three sources:

| Group | How it is offered | Tools |
|---|---|---|
| Profile tools ("builtin") | Only the names listed in the agent's `profile.tools` (see `builtinTools`, `src/coordinator/tools/index.ts`) | 12: `read_file`, `list_dir`, `search_files`, `write_file`, `edit_file`, `run_command`, `generate_image`, `compose_image`, `instagram_publish`, `office_read`, `office_create`, `office_edit` |
| App tools | Offered to every agent regardless of its profile (`appTools()`, `agent.ts:62`), each gated by a condition (table below) | 48 |
| Delegation | `delegate_task`, only if `profile.canDelegate`, depth 0, there is at least one other non-company agent, and the agent is not in a company (`agent.ts:260`) | 1 |
| MCP | All tools of connected MCP servers, only if `profile.allowMcp` | variable, named `mcp__<server>__<tool>` |

"Standalone" (`standalone: true`) means the tool does not touch the thread's workspace folder, so it works without one.
Builtin tools that are not standalone (`read_file`, `list_dir`, `search_files`, `write_file`, `edit_file`, `run_command`,
`generate_image`, `compose_image`, `instagram_publish`) fail with «Sin carpeta de trabajo» when the conversation has no workspace
(`agent.ts:351`, which only checks tools found in the registry). The three office tools and every app tool are
`standalone`. MCP tools and `delegate_task` are not checked.

Conditions for the app tools (`agent.ts:62-74`):

| App tool group | Offered when |
|---|---|
| Vault and knowledge (7) | There is an active vault (`ctx.knowledge`). In a company run, it is the company's vault |
| Routines (4), web (2), `send_telegram`, `look_at_image`, `read_attachment` | Always. Spec 031 adds no tool and no `ToolRisk`: files sent from the paired phone are read with the same `read_attachment` in phone-started runs, and it still never asks |
| Home (19) | The house service exists, the setting `home.enabled` is on, and the agent is not a company agent |
| `follow_up` (1, risk `memory`, plan §12 O-6) | An attended, top-level run of an agent with no company seat, when the follow-up service exists (`offersFollowups`, spec 035 plan §12 O-7): never in routine, house-rule or company runs, nor in a sub-agent |
| Mail (3) | At least one complete mail account: address, IMAP host, SMTP host and the app password all set (`emailConfigured`, `tools/email.ts`; spec 049) |
| WhatsApp (2) | The linked WhatsApp is on (a company only gets it when `company.whatsapp` is set) |
| Company (7) | Only when the run belongs to a company agent. These are the "company-only" tools |

MCP naming: `mcp__${server}__${tool}` with every character outside `[a-zA-Z0-9_-]` replaced by `_`, cut to 64 characters
(`qualify()`, `src/coordinator/mcp.ts:22`). The description shown to the model is `[MCP <server>] <description>` cut to 1024
characters. Because of the 64-character cut, two long tool names of the same server can collide.

Defaults: the general agents get `FILE_TOOLS` (`read_file`, `list_dir`, `search_files`, `write_file`, `edit_file`, `run_command`,
`office_read`, `office_create`, `office_edit`) plus `generate_image` and `compose_image`; read-only profiles get `read_file`, `list_dir`, `search_files`, `office_read`
(`src/shared/defaults.ts`).

## 3. Tool table

Grouped by module. Columns: **name**, **module**, **risk**, **approval** (what happens in the normal modes, see section 1),
**purpose**, **source file** (under `src/coordinator/`). "Asks" in the approval column means Pedir and Auto-review ask
(Auto-review only when the reviewer flags it or fails) and Permitir todo does not; every non-`read` tool is denied in Solo lectura.
Availability: **profile** = needs the name in `profile.tools`; **app** = offered to every agent when its condition holds;
**company** = company agents only.

### Files and commands (profile tools)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `read_file` | files and commands | `read` | never asks | Read a text file in the workspace | `tools/fs.ts:55` |
| `list_dir` | files and commands | `read` | never asks | List a folder of the workspace | `tools/fs.ts:76` |
| `search_files` | files and commands | `read` | never asks | Regex search in the text files of the workspace (skips `node_modules`, `.git`, build folders) | `tools/fs.ts:110` |
| `write_file` | files and commands | `write` | asks (auto in companies) | Create or overwrite a file | `tools/fs.ts:150` |
| `edit_file` | files and commands | `write` | asks (auto in companies) | Replace text in an existing file | `tools/fs.ts:167` |
| `run_command` | files and commands | `exec` | asks, always, including in companies | Run a shell command (PowerShell on Windows, bash elsewhere); the command is also written to the audit trail | `tools/shell.ts:37` |

### Office documents (profile tools, standalone)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `office_read` | office | `read` | never asks | Read a Word, Excel, PowerPoint or PDF file | `tools/office/index.ts:34` |
| `office_create` | office | `write` | asks (auto in companies) | Create a Word, Excel or PowerPoint file | `tools/office/index.ts:112` |
| `office_edit` | office | `write` | asks (auto in companies) | Edit an existing office file | `tools/office/index.ts:174` |

### Images and Instagram (profile tools)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `generate_image` | images | `write` | asks (auto in companies) | Generate an image with an image model | `tools/media.ts:41` |
| `compose_image` | images | `write` | asks (auto in companies) | Build an original image from Alma's template library and the user's pieces; saves a PNG and an editable SVG | `tools/media.ts:66` |
| `instagram_publish` | Instagram | `publish` | always asks the user (boss first in a company), no "always" | Publish an image post to Instagram | `tools/media.ts:102` |

### Delegation (agents)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `delegate_task` | agents | none declared (not authorized) | not asked; the subagent's tools are | Hand a subtask (`agent`, `title`, `task`) to another agent, which works alone and returns its final text; several calls in one reply run in parallel | `agent.ts:24`, `agent.ts:116`, `agent.ts:436` |

### Vault, memory and knowledge (app tools, standalone, need an active vault)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `search_knowledge` | vault and knowledge | `read` | never asks | Semantic search over the vault | `knowledge/tools.ts:12` |
| `read_note` | vault and knowledge | `read` | never asks | Read a whole note by relative path | `knowledge/tools.ts:31` |
| `save_knowledge` | vault and knowledge | `memory` | never asks | Save durable knowledge as a note in the knowledge folder of the vault (no duplicates) | `knowledge/tools.ts:42` |
| `remember` | vault and knowledge | `memory` | never asks | Add a stable fact about the user to the memory file, one line per call | `knowledge/tools.ts:57` |
| `forget` | vault and knowledge | `memory` | never asks | Remove a memory line | `knowledge/tools.ts:68` |
| `excalidraw_read` | office and drawings | `read` | never asks | Read an Excalidraw drawing from the vault | `knowledge/tools.ts:97` |
| `excalidraw_draw` | office and drawings | `memory` | never asks | Create or modify an Excalidraw drawing in the vault | `knowledge/tools.ts:111` |

### Routines and reminders (app tools, standalone, always offered)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `create_reminder` | routines | `memory` | never asks | Schedule a reminder message. Checks the saved list first: the same reminder is not created again, a close one is asked about; optional `confirmed_new` (spec 058) | `tools/routines.ts:51` |
| `create_routine` | routines | `write` | asks | Schedule a routine: at the given time an agent runs a task alone in a new conversation. Same duplicate check and optional `confirmed_new` (spec 058) | `tools/routines.ts:79` |
| `update_reminder` | routines | `memory` | never asks | Change the message or time of a reminder by id; a field not given stays (spec 058) | `tools/routines.ts` |
| `update_routine` | routines | `write` | asks | Change a routine by id: name, task, time, agent, folder, enabled (spec 058) | `tools/routines.ts` |
| `list_routines` | routines | `read` | never asks | List reminders and routines with id, schedule and state; the later of two exact duplicates is marked "probable duplicate of <id>" | `tools/routines.ts:111` |
| `delete_routine` | routines | `memory` | never asks | Delete a reminder or routine by id | `tools/routines.ts:126` |

### Web (app tools, standalone, always offered)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `web_search` | web and mail | `read` | never asks | Search the web; returns title, link and snippet. Tries Tavily, Exa, Brave (keys saved), Anthropic's own search (opt-in, paid), then DuckDuckGo html, lite and Bing (spec 044) | `tools/web.ts:116` |
| `fetch_url` | web and mail | `read` | never asks | Fetch a page and return it as text; private hosts are refused | `tools/web.ts:145` |
| `browser_open` | browser | `read` | never asks | Open a public page in Alma's own browser and return its address, title and outline (spec 036). Offered by `offersBrowser` only | `tools/browser.ts` |
| `browser_read` | browser | `read` | never asks | Read the page now open again, with fresh references | `tools/browser.ts` |
| `browser_find` | browser | `read` | never asks | Find items of the current outline by text and role | `tools/browser.ts` |
| `browser_look` | browser | `read` | never asks | A picture of the visible part goes to the vision model; only its text answer returns | `tools/browser.ts` |
| `browser_scroll` | browser | `read` | never asks | Scroll the page and report the position | `tools/browser.ts` |
| `browser_close` | browser | `read` | never asks | Close the browser and throw away its session | `tools/browser.ts` |
| `browser_click` | browser | `browse` | never asks | Click a link or control by reference; a submit button or a commit word is refused (use `browser_submit`). Offered by `offersBrowserActions` only (spec 037) | `tools/browser-actions.ts` |
| `browser_type` | browser | `browse` | never asks | Type a text into a text field; passwords, card numbers, codes and any held secret are refused | `tools/browser-actions.ts` |
| `browser_press` | browser | `browse` | never asks | Press one key from a short list (Tab, Escape, arrows, Home, End, PageUp, PageDown, Backspace, Delete, Space); never Enter | `tools/browser-actions.ts` |
| `browser_select` | browser | `browse` | never asks | Choose an option of a select by its visible label | `tools/browser-actions.ts` |
| `browser_handoff` | browser | `browse` | never asks | Hand the browser to the person (a password, a code, an anti-robot check); returns when it is given back or after 10 minutes | `tools/browser-actions.ts` |
| `browser_type_secret` | browser | `browse` | never asks | Ask the person for a secret in a card Alma cannot read; the value goes window or Telegram to main to the page and never reaches the model (spec 054) | `tools/browser-actions.ts` |
| `browser_submit` | browser | `publish` | always asks | Send a form or commit an action by clicking one control once; the card shows the site, the control and every value. Exception: the per-site «Always allow» (`standingAllow`), never for money words, another destination or a site entered under 036's exception | `tools/browser-actions.ts` |
| `browser_upload` | browser | `publish` | always asks | Put an attachment or a file of the working folder in a file field; the card shows the file, its size and the site. Same exception as `browser_submit` | `tools/browser-actions.ts` |

### Mail (app tools, standalone, only when at least one account is complete)

Spec 049: the person can have up to 5 mail accounts. Each tool takes an optional `account` (label, case-insensitive, or address); an unmatched value lists the labels. Every mail found says which account it is in; a company with no mailbox of its own gets only the default account.

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `email_search` | web and mail | `read` | never asks | Search every account, or the one in `account`, newest first (`limit` counts the merged list; Gmail search syntax in `query` on a Gmail host) | `tools/email.ts` |
| `email_read` | web and mail | `read` | never asks | Read a full mail by the uid from `email_search`; with several accounts, `account` is the one the mail was found in | `tools/email.ts` |
| `email_send` | web and mail | `publish` | always asks the user (boss first in a company) | Send a mail over SMTP from `account`, or from the default account when none is named; the approval card always shows the From line. A reply (`in_reply_to`) with several accounts needs `account` | `tools/email.ts` |

### Telegram and WhatsApp (app tools, standalone)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `send_telegram` | Telegram | `memory` | never asks | Message (or send a picture to) the user's own Telegram chat with the bot, never other people. Always offered; fails if Telegram is not connected | `tools/telegram.ts:8` |
| `send_whatsapp` | WhatsApp | `publish` | always asks the user (boss first in a company) | Send a WhatsApp message from the user's number to a contact | `tools/whatsapp.ts:14` |
| `whatsapp_recent` | WhatsApp | `read` | never asks | Messages received since Alma is open (not old history) | `tools/whatsapp.ts:36` |

### Home (app tools, standalone, only when `home.enabled` and the agent is not a company agent)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `home_overview` | home | `read` | never asks | Rooms, devices with state, modes and rules | `tools/home.ts:141` |
| `home_find` | home | `read` | never asks | Find devices by words and return their ids | `tools/home.ts:173` |
| `home_control` | home | `home` | never asks | Everyday control (lights, plugs, covers, speakers) | `tools/home.ts:184` |
| `home_secure_control` | home | `publish` | always asks the user | Locks, alarms, sirens, gates and garage doors | `tools/home.ts:204` |
| `home_call_service` | home | `write` | asks | Call any Home Assistant service directly | `tools/home.ts:239` |
| `home_add_device` | home | `write` | asks | Start adding a device | `tools/home.ts:287` |
| `home_edit_device` | home | `write` | asks | Rename a device or move it to another room | `tools/home.ts:314` |
| `home_remove_device` | home | `write` | asks | Remove (or hide) a device | `tools/home.ts:329` |
| `home_plan` | home | `read` | never asks | Show the floor plan: floors, rooms, device positions | `tools/home.ts:342` |
| `home_plan_edit` | home | `home` | never asks | Edit the plan: floors, rooms, doors and device positions, several operations per call | `tools/home.ts:369` |
| `home_plan_from_drawing` | home | `home` | never asks | Build the rooms of a floor from an Excalidraw drawing in the vault | `tools/home.ts:398` |
| `home_plan_from_image` | home | `home` | never asks | Build the rooms of a floor by looking at a picture | `tools/home.ts:420` |
| `camera_look` | home | `write` | asks | Take a photo from a house camera and answer what is seen | `tools/home.ts:454` |
| `camera_photo` | home | `write` | asks | Take a photo and send it to Telegram without analyzing it | `tools/home.ts:480` |
| `camera_watch` | home | `write` | asks | Watch a camera for a limited time and notify the user (notification and Telegram, with photo) when a condition is met; `action` start / stop / list | `tools/home.ts:499` |
| `home_scene` | home | `home` | never asks | Activate a mode (scene) by name | `tools/home.ts:534` |
| `home_modes` | home | `write` | asks | Create, show or delete modes (scenes) | `tools/home.ts:551` |
| `home_rules` | home | `write` | asks | `create_automation` (Home Assistant automation), `create_judgment` (rule where Alma wakes up, looks and decides), plus list / toggle / delete | `tools/home.ts:593` |
| `home_history` | home | `read` | never asks | Recent history of a device or sensor | `tools/home.ts:655` |

`look_at_image` is defined in `tools/home.ts` but is not part of the `homeTools` array; `appTools()` adds it on its own, so
it is offered to every agent, with or without the house.

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `look_at_image` | images / home | `read` | never asks | Look at an image (a picture the user sent, a capture, a vault image) and answer a question about it | `tools/home.ts:443` |
| `read_attachment` | chat attachments (spec 030) | `read` (`standalone`) | never asks, also in read-only mode | Read a file the user attached to a message, by its id (never a path): numbered lines for text and source files, `office_read` extraction for Word, Excel, PowerPoint and PDF; secret-looking values masked; result cut at 60,000 characters; pictures are read with `look_at_image` | `attachments/read-tool.ts` |

### Company tools (company agents only, standalone)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `assign_task` | companies | `memory` | never asks | Give a task to someone on your team | `tools/company.ts:21` |
| `update_task` | companies | `memory` | never asks | Report your task as `review`, `done` or `blocked` (blocked tells the boss) | `tools/company.ts:41` |
| `review_task` | companies | `memory` | never asks | Approve a team delivery or send it back with what to fix | `tools/company.ts:53` |
| `list_tasks` | companies | `read` | never asks | List tasks of yours, your team or the company | `tools/company.ts:65` |
| `ask_colleague` | companies | `memory` | never asks | Ask your boss, a report or a dotted-line colleague a quick question without creating a task | `tools/company.ts:86` |
| `escalate` | companies | `memory` | never asks | Pass a decision, problem or approval request to the boss (or to the user, if there is no boss) | `tools/company.ts:103` |
| `schedule_meeting` | companies | `memory` | never asks | Schedule a meeting among members | `tools/company.ts:115` |

### Connect an MCP server (app tool, standalone, desktop chat of a top-level, non-company agent only)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `connect_mcp` | MCP | `publish` | always asks, in every mode but read-only (denied there); the card has no "Always allow"; then Windows asks again (a program, or a remote address) | Adds one MCP server (remote URL, or a local program through `npx` with an exact version) after the person allows the card; names of headers and variables only, values are typed on the card (spec 052) | `tools/mcp-connect.ts` |

It is not counted in the totals of section 4 (like `create_company`).

### Skills (spec [056](../../.specify/specs/056-instructions-skills-and-catalog/spec.md))

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `load_skill` | Skills | `read` | none | Loads the body of an enabled skill by name | `src/coordinator/tools/skills.ts` |
| `read_skill_file` | Skills | `read` | none | Reads a file bundled in a skill | `src/coordinator/tools/skills.ts` |
| `create_skill` | Skills | `publish` | always asks, no "Always allow"; audit `skill.create` | Creates a skill after the person approves its full text | `src/coordinator/tools/skills.ts` |
| `edit_skill` | Skills | `publish` | same; audit `skill.update` | Changes a skill | `src/coordinator/tools/skills.ts` |
| `delete_skill` | Skills | `publish` | same; audit `skill.delete` | Deletes a skill | `src/coordinator/tools/skills.ts` |

`load_skill` and `read_skill_file` are offered when the agent has skills and the turn is the owner's; the three authoring tools only in the desktop chat of a top-level, non-company agent. `connect_mcp` proposes a catalog entry's pinned configuration when the name is a catalog id.

### Calendar (app tool, standalone, spec [050](../../.specify/specs/050-google-calendar/spec.md))

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `calendar_list_events` | Calendar | `read` | never asks, works in read-only mode; offered only to the owner's own agent in the owner's conversations (not company agents, sub-agents, unattended runs or a contact's) | Events of all enabled calendars between two moments (at most 62 days, 250 events), merged and sorted, in the PC's time zone; names the calendars that could not be read | `src/coordinator/tools/calendar.ts` |
| `calendar_create_event`, `calendar_update_event`, `calendar_delete_event` | Calendar | `publish` | spec [053](../../.specify/specs/053-google-calendar-accounts/spec.md). Always ask with a card (calendar, title, start and end in the person's zone, location; old to new on an update; occurrence or series for a recurring event), no «Always allow», denied in read-only mode; only for an account connected "Read and edit", in desktop conversations of the owner's own agent. No attendees. Audited as `calendar.create`, `calendar.update`, `calendar.delete` with ids only |

Not counted in the totals of section 4. There is no tool that creates, changes or deletes an event in this stage.

### Music (app tools, standalone, spec [046](../../.specify/specs/046-media-control-and-spotify/spec.md))

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `media_now_playing` | Music | `read` | never asks | What the Windows media session is playing, from a fixed PowerShell script; titles come back as external data | `tools/media-session.ts` |
| `media_control` | Music | `home` | refused in read-only mode, otherwise runs | Pause, play, next, previous on a media-session app (also the way to pause the YouTube music) | `tools/media-session.ts` |
| `spotify_search`, `spotify_devices` | Music | `read` | never asks; offered only while Spotify is connected | Search Spotify; list the devices | `tools/spotify.ts` |
| `spotify_play`, `spotify_control`, `spotify_volume`, `spotify_transfer` | Music | `home` | refused in read-only mode, otherwise runs; only while Spotify is connected | Start and control playback. With no active device `spotify_play` (and only it) opens the Spotify app through the host request `spotify.launch` and waits up to 15 s for the PC's device; when the app is not installed it says so | `tools/spotify.ts` |
| `install_spotify` | Music | `exec` | **always asks** (`alwaysAsk`, no «Siempre permitir», own card note), denied in read-only mode. No input. No card at all (a plain error) when the run is not a top-level attended desktop-chat run, winget is missing, or Spotify is installed or the check was unreadable. Offered only while Spotify is connected | Installs `Spotify.Spotify` with winget for the current user (fixed argument array, no shell, one attempt, killed after 5 minutes). It only installs: the agent calls `spotify_play` again | `tools/spotify.ts` |
| `play_on_youtube` | Music | `home` | refused in read-only mode, otherwise runs; no switch | Searches YouTube in Alma's own browser, opens the first result and plays it (host request `youtube.play`); never presses «Skip ads». Falls back to opening the search in the system browser (`youtube.open`) when Alma's browser is off or cannot play. Offered where Alma's browser is, never to unattended or Do runs | `tools/youtube.ts` |

Music tools go to every agent outside companies and never to the contact agent (`musicToolsAllowed`); `play_on_youtube` also needs `youtubeToolAllowed` (`src/shared/music/audience.ts`). They are not counted in the totals of section 4.

### Settings (app tools, standalone, spec 041)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `get_settings` | Settings | `read` | never asks; offered in every run of an agent | Reads the settings without secrets (a key shows only whether one exists, MCP values are masked) and without remote access, companies, routines, vaults, the stored mail passwords and the tool-activity switch; the xAI and Home Assistant addresses show with any user name or password hidden, and the mail accounts are listed with id, name, address, servers, ports, default and whether a password exists | `tools/settings.ts` |
| `update_settings` | Settings | `write` | follows the approval mode and offers «Siempre permitir»; a change that gives agents more power, or that sets a secret, always asks with no «Siempre permitir» and also opens a Windows dialog (all but a secret); denied in read-only mode | Changes settings by dotted id after the person allows a card (old to new); interface preferences go to the window; a secret (a key, a mail password `secret.email:<id>`, the Home Assistant token `secret.homeToken`) is typed in a field on the card, never in the call. Since 2026-12-03 it also changes `providers.xai.baseUrl`, `home.externalUrl`, `home.mode`, `home.mirrored`, `mailAccounts.<id>.<field>`, `mailDefaultId` and `ui.theme`; the address, engine, server and port changes always ask and open a Windows dialog; it never adds or removes a mail account. Desktop chat of a top-level, non-company agent only | `tools/settings.ts` |

They are not counted in the totals of section 4 (like `connect_mcp`).

### MCP tools (dynamic)

| name | module | risk | approval | purpose | source file |
|---|---|---|---|---|---|
| `mcp__<server>__<tool>` | MCP | `exec` (fixed by `agent.ts:374`; there is no per-tool risk) | asks like `write`/`exec`; never `read` | Any tool of a connected MCP server, for agents with `allowMcp` | `mcp.ts:22`, `agent.ts:266` |

## 4. Count

| Group | Tools |
|---|---|
| Profile tools (files 5, shell 1, images 3, office 3) | 12 |
| App tools: vault and knowledge 7, routines 4, web 2, `send_telegram` 1, `look_at_image` 1, `read_attachment` 1, home 19, mail 3, WhatsApp 2, company 7 | 47 |
| `delegate_task` | 1 |
| **Total fixed tools registered in code** | **60** |
| MCP tools | variable (one per tool of each connected server) |

By risk, over the 60 fixed tools: `read` 20, `memory` 13, `home` 5, `write` 16, `exec` 1, `publish` 4 (`instagram_publish`, `email_send`,
`send_whatsapp`, `home_secure_control`); `delegate_task` has no risk (20 + 13 + 5 + 16 + 1 + 4 = 59, plus `delegate_task` = 60). These counts do not include `create_company` and `edit_company` (spec 029, both `publish`), which this reference does not list yet.

Written by hand from the code; when you add a row, verify the name in the code.
