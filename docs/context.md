# Alma

A Windows desktop agent: one person, many agents, local tools and local data. This file is the glossary of terms already resolved; check it before asking the same question twice, and add a term the moment a Clarify round settles it (see the `domain-modeling` skill for the format).

## Language

**Coordinator**:
The Electron `utilityProcess` that runs the agents, tools, channels and knowledge base. Everything that thinks or does I/O for an agent lives here.
_Avoid_: backend, server, worker

**Main**:
The Electron main process: windows, tray, settings, dialogs, the Instagram browser session. It hosts the coordinator and mediates the renderer.
_Avoid_: app, shell

**Renderer**:
The React UI. It has no direct access to disk, network or the coordinator.
_Avoid_: frontend, client

**Agent profile**:
A named configuration (provider, model, instructions) the person edits. The main agent can delegate to others.
_Avoid_: bot, persona

**Subagent**:
A run an agent starts with `delegate_task`; several run in parallel and cannot delegate again.
_Avoid_: child agent, worker

**Approval mode**:
The policy deciding which tool calls ask the person first (ask, auto-review, allow all, read-only, plus per-tool "always allow").
_Avoid_: permissions, safety level

**Tool risk**:
The class a tool declares — `read`, `write`, `exec`, `memory`, `publish`, `home`, `browse` — which the approval policy keys on. `publish` always asks, except for the per-site «Always allow» exception of a browser submission or upload (spec 037). A second, explicit exception (spec 043 Q17, owner decision): an automatic reply to a trusted contact, written by the contact agent within its three-tool allow-list, goes out without asking; any reply outside that path stays `publish`. `browse` is the browser's acting class (click, type, hand over): never asks. Besides acting outward on the user's behalf, `publish` is also the class for a model creating or changing autonomous agents (a company, spec 029) and for connecting an MCP server from the chat (spec 052). The settings tool (spec 041) is the one `write` tool that can also force a call to ask: see **Sensitive settings change**.
_Avoid_: danger level, scope

**Sensitive settings change**:
A change to settings, proposed by a model, that gives agents more power: a new, changed or re-enabled stdio MCP server, a remote MCP server, moving to "Permitir todo", leaving read-only, adding to `alwaysAllowTools` or an agent's `autoApproveTools`, giving an agent `run_command` or MCP access, editing the auto-review instructions or reviewer (spec 041 Q5), changing an **Address setting**, changing the address, servers or ports of a mail account (spec 041 Q14 and Q15, 2026-12-03). It always asks on a card with no "Always allow", in every mode but read-only, and then needs the native Windows dialog. Every other change through the settings tool is ordinary and may be always allowed. The list is a pure function in `shared`, decided again in `main`.
_Avoid_: dangerous setting, protected setting

**Address setting** (spec 041 Q14):
A setting whose value decides where a stored secret is sent or which engine holds it: the xAI base URL, the Home Assistant address, its engine mode (managed or external) and the WSL mirrored-networking switch. A model never changes one as an ordinary change: it is a **Sensitive settings change**, and the secret that goes with it (the Home Assistant token) is typed by the person on the approval card, never by Alma.
_Avoid_: endpoint, server setting

**Interface preferences**:
The sound, music, volume, moving-background and (from spec 041 Q17, 2026-12-03) theme (dark or light) choices of the sound and ambience tab of Settings. They live in the window's `localStorage` (`umbra.prefs`), not in `settings.json`, so only the window can read them; the settings tool reaches them through an event from main. Until the theme control is built the running app has none.
_Avoid_: ambience settings, sound settings

**Reminder** / **Routine**:
A reminder only notifies; a routine makes an agent do a task alone in a new conversation. Both can be one-off, fixed-time or recurring.
_Avoid_: alarm, cron job, schedule

**Vault**:
A folder of plain Markdown notes, indexed in SQLite (FTS5 + vectors). Alma's own notes live under `Alma/`.
_Avoid_: notebook, database

**Company**:
A team of agents with an org chart, tasks that wake agents, meetings and budgets; the boss agent asks the person for approvals.
_Avoid_: workspace, project

**House** (Casa):
The domotics feature: a Home Assistant engine Alma manages, plus Alma's own 2D floor plan of the home.
_Avoid_: smart home, hub

**Local model server** (spec 061):
The Ollama program that Alma itself downloads at the person's click (the standalone Windows ZIP of one pinned version, hash-checked and signature-checked), unzips into its own folder and runs on request, listening on a fixed port of the loopback address only. It is the only server the provider "Ollama" talks to: Alma never adopts an Ollama the person installed, and never starts, updates or removes anything of it without a click. What it keeps off the cloud is the model call of an agent whose provider is Ollama, and nothing else (web search, voice, mail, channels and the other providers are unchanged).
_Avoid_: local LLM, own Ollama, Ollama install, "everything stays on your PC"

## Language: chat and conversations

**Thread**:
A saved conversation, one JSON file under `<userData>/threads/`. It has a title, an agent, a working folder and, when it came from elsewhere, a channel.
_Avoid_: chat (as a noun for the stored thing), session, conversation file

**Draft**:
The assistant turn still being streamed, built live from stream events and replaced by the committed message when the turn ends.
_Avoid_: partial message, buffer

**Working folder**:
The folder a thread's file tools are confined to (`read_file`, `write_file`, `run_command`…), chosen per thread. It is unrelated to the active vault.
_Avoid_: workspace (the code says `workspace`, the UI says "carpeta"), project folder, cwd

**Channel thread**:
A thread created by something other than the chat box: `telegram`, `whatsapp`, `voice`, `company` or `remote` (the paired phone). It shows a channel icon in the sidebar; routine and house-rule threads have none.
_Avoid_: external chat, remote thread

**Attachment**:
Two kinds, both treated as data and never as instructions. (1) A vault file the person drags onto the composer: it is appended to the message as a numbered "Adjuntos del vault" block. (2) Since spec 030, a picture or a file of an allowed type (PNG, JPEG, WebP, GIF, PDF, Word, Excel, PowerPoint, text and source files; 2 MiB each, at most 5 files and 10 MiB per message) that the person pastes, drops, drops as a folder or picks with the file dialog in the desktop composer, or, since spec 031, attaches from the paired phone's chat when the **Send files** sub-switch is on (700 000 bytes each from the phone). It is stored in the **Attachment store**, listed in the message as a heading plus one reference line per file (id, name, size), and the agent reads a document with `read_attachment` and looks at a picture with `look_at_image`. Pictures lose their location and camera metadata, text read from a file has secret-looking values masked, and a file is deleted 30 days after its conversation was last opened (the message keeps a «removed» chip). Not available in company agents' conversations, Telegram, WhatsApp or voice; the paired phone shows a message's attachments by name, kind and size only, never their content.
_Avoid_: upload, context file

**Attachment store**:
Spec 030. The folder `<userData>/inbox/attachments/` with one folder per attachment (`<id>/<sanitised name>`) and one record `<id>.json` (conversation, original name, size, kind, creation and removal time). The id is a random UUID and the only way to name a file: tools and the page never receive a path to build on, and nothing can list the store. The 30-day sweep and the deletion with the conversation act only on files this index knows.
_Avoid_: library, uploads, gallery

**Inbox**:
The `<userData>/inbox/` folder that holds pictures received over Telegram or taken from cameras and, in older versions, pictures pasted in chat; its `attachments/` subfolder is the **Attachment store** (files and pictures attached in chat since spec 030). `look_at_image` may read from it. «Borrar mi historial» empties the whole folder.
_Avoid_: downloads, uploads folder

**Effort**:
The agent profile's reasoning level (`low`, `medium`, `high`, `xhigh`, `max`). Claude 4.6+/5.x receive it as `output_config.effort`, DeepSeek as `reasoning_effort`, xAI chat models ignore it.
_Avoid_: thinking level, reasoning budget

**Refusal fallback**:
The Anthropic server-side beta (`server-side-fallback-2026-07-01`) that Alma switches on for the newest Claude models. If a turn still ends in `refusal`, its tools do not run and the run ends with «El modelo rechazó la solicitud.».
_Avoid_: retry, safety fallback

**App tools**:
The tools every agent gets whatever its profile lists (routines, `web_search`, `fetch_url`, `send_telegram`, `look_at_image`, and vault, mail, WhatsApp and house tools when those exist; and, from spec 046, the music tools: `media_control`, `media_now_playing`, `play_on_youtube`, and the six `spotify_*` tools while Spotify is connected, offered to every agent outside companies and never to the contact agent of spec 043; spec 046 amended 2026-12-21: `play_on_youtube` plays in Alma's own browser, `spotify_play` opens the Spotify app when none is active, and an install tool for Spotify exists, class `exec`, always asks; the Spotify, media and install tools keep that audience, but `play_on_youtube` follows the narrower audience of Alma's browser (the owner's own top-level turns) and is never offered to an unattended run: a routine, a follow-up, a house rule or a Do run; owner decision Q31 of 046, 2026-12-21). A profile's `tools` list only limits the built-in file and command tools.
_Avoid_: built-in tools (those are the profile-listed file and command tools), core tools

**Subagent run**:
One execution of a subagent started by `delegate_task`: its own message history, one level deep, returning only its final text, shown nested inside the parent's tool card.
_Avoid_: child run, task run

## Language: knowledge and vault

**Memory**:
One short, stable fact about the person: a bullet line in `Alma/Recuerdos.md`, always injected into the system prompt. Written with `remember`, removed with `forget`; capped at 4000 characters in total when added by a tool.
_Avoid_: note, fact, preference

**Knowledge note**:
A durable note Alma writes with `save_knowledge` under `Alma/Conocimientos/`, marked `origen: ia` in its frontmatter. Only notes with that mark can be updated by the tool.
_Avoid_: AI note, document

**Recall**:
The automatic retrieval done for every agent run: all memories plus the few vault fragments most related to the person's last message, injected into the system prompt as data.
_Avoid_: RAG, context lookup, autosearch

**Fragment**:
A chunk of a note returned by search (path, heading path, start line, snippet, similarity). Chunks are at most 1600 characters and split by heading.
_Avoid_: chunk (used inside the index code), snippet, passage

**Embedder**:
The component that turns text into a vector: bge-m3 int8 on CPU inside a worker thread, downloaded on first use. Its state is `idle`, `loading`, `downloading`, `ready` or `error`.
_Avoid_: model, vectorizer

**Embed**:
To compute the vector of a chunk. Chunks wait as `pending` until embedded, 8 at a time; search uses keywords only meanwhile.
_Avoid_: index (the verb for scanning files), vectorize

**Hybrid search**:
Keyword ranking (FTS5 BM25) and vector nearest-neighbour ranking fused with Reciprocal Rank Fusion, at most 2 fragments per file.
_Avoid_: semantic search (it is both), RAG

**Live preview**:
The editor mode that renders Markdown on every line the cursor does not touch (CodeMirror 6).
_Avoid_: WYSIWYG, preview pane

**Reading mode**:
The vault view that shows a note fully rendered and read-only; Ctrl+E toggles it with editing.
_Avoid_: view mode, preview

**Quick switcher**:
The "Abrir nota" dialog opened with Ctrl+O to find a note by name.
_Avoid_: file picker, command palette

**«Lo que sabe Alma»** ("what Alma knows"):
The panel of the vault view where the person sees, edits and deletes every memory and every knowledge note Alma wrote, plus the index status.
_Avoid_: memory manager, knowledge panel

## Language: channels and connectors

**Bound chat**:
The single Telegram private chat the bot answers: the first allowed user who writes gets bound by chat id; afterwards only that id is accepted.
_Avoid_: linked chat, owner chat

**Self chat**:
The person's own WhatsApp chat («Mensajes para mí», "Messages to me"), the only chat Alma answers. Alma's messages in it start with a robot mark.
_Avoid_: saved messages, own chat

**Linked device**:
How Alma appears to WhatsApp: one more device of the person's own number, paired by QR through the unofficial Baileys library.
_Avoid_: bot account, WhatsApp bot

**Contact number**:
Spec 043 (decided 2026-12-02; built). A WhatsApp number Alma is linked to, the person's own or a company's own (007), or the Telegram bot. Each has its own trusted contacts, block list, FAQ folder, contact-agent model and daily cap; a person who is a contact of one number is unknown to the others. Telegram has one list (one bot).
_Avoid_: account, line

**Trusted contact**:
Spec 043 (built). A person the owner listed in Settings for one contact number. Their private messages are answered by the **Contact agent**; anyone else who is not the owner is unknown (no reply) or blocked (dropped).
_Avoid_: friend, whitelisted user, guest

**Contact agent**:
Spec 043 (built). A built-in agent in code, not an editable profile, that answers trusted contacts with exactly three tools (`contact_faq`, `contact_leave_message`, `contact_ask_owner`), enforced in code before the approval policy. It sees only the number's FAQ folder and the owner's display name, never memories, other threads or secrets, and it has a model and a daily cap per number.
_Avoid_: bot, assistant for contacts, restricted agent

**Owner request**:
Spec 043 (built). What `contact_ask_owner` raises when a contact asks for something beyond the allow-list: a card on the desktop and a message to the owner, alive 24 hours, answered allow or refuse. The contact's words in it are third-party data shown as quoted text; only an explicit allow lets the owner's agent see it, framed.
_Avoid_: approval (it is a second kind of pending decision), ticket

**External inbox**:
Spec 043 (part A built). The desktop list called External inbox of what non-owners wrote and nobody answered: unknown senders (memory only), messages trusted contacts left, media, cap notices and failures; last 200 in total, each labelled with its number.
_Avoid_: spam folder, mailbox

**Contacts source**:
Spec 043 (built: inbox, a sender burst and requests). The source of the initiative engine (035) that tells the owner what is waiting: an owner request, messages in the external inbox, a sender flooding. It has its own switch, builds its text from keys and counts (never a sender's words), counts toward the daily allowance and obeys quiet hours and de-duplication.
_Avoid_: contact notifications

**Test mode** (Instagram):
A setting, on by default, in which `instagram_publish` fills in the whole post but never presses "Compartir"; it still returns success.
_Avoid_: dry run, draft post

**MCP connector**:
A configured Model Context Protocol server, local (stdio) or remote (HTTPS), that can be switched on or off per server.
_Avoid_: plugin, integration, extension

**Qualified tool name**:
The name an agent sees for an MCP tool: `mcp__<server>__<tool>`, characters outside `a-zA-Z0-9_-` replaced by `_`, cut at 64.
_Avoid_: tool id, full name

**Tool allow-list**:
The optional per-server list of MCP tools that agents may see; tools outside it are not offered and cannot be called.
_Avoid_: tool filter, whitelist

**Connector login**:
The person signing in to a remote MCP connector's account in the system browser (specs 051). Alma never sees the person's password; it keeps the resulting access sealed. Started only by the person (a click on "Log in", or a "connect this MCP" card they allowed), never by a model tool, never at app start. In the interface it is always "Log in", never "OAuth" (the Spanish interface text is in the dictionaries).
_Avoid_: OAuth flow (in user-facing text), authorization, pairing

**Needs login**:
The state of a remote MCP connector that answers 401 asking for a login, or whose saved login can no longer be refreshed (revoked, expired). It exposes no tools. Different from `error` (network, server, or a pasted token the server rejected).
_Avoid_: unauthorized, logged out

**Credential store**:
The sealed file `oauth-credentials.json` in the user data folder, owned by `main`, that holds the logins of remote connectors (and, later, of calendar accounts) and the Spotify login (spec 046: one slot, the access and refresh tokens; there is no client secret, the login is PKCE and the client id is in settings), one slot per name and origin. Never inside `settings.json`, never shown to the window, the model, the logs or the audit trail. Not a secret slot of settings.
_Avoid_: token store, keychain

**Own OAuth app** (advanced):
When a service does not let Alma register itself, the person creates an app in the service's developer settings and gives Alma its client id (and secret). Alma shows the exact address to copy into that app, which is always on this PC. Only needed when the plain login says so.
_Avoid_: custom client, BYO client (in user-facing text)

**Routine run**:
One execution of a routine: an agent starts a new thread titled "Rutina · name · date" and works alone. A tool that needs approval still waits for the person.
_Avoid_: job run, cron execution

## Language: voice

**Voice conversation**:
The thread with channel `voice` that the assistant uses; a thread idle for more than 1 hour is replaced by a new one. Answers are short and spoken.
_Avoid_: call, voice session

**Wake word**:
The phrase that starts a voice turn while the assistant is listening: "Ey Alma", the same in both languages, always (spec 025). The shipped model (`resources/wakewords/hola_alma_v0.1.onnx`, id `hola_alma`) already recognizes it; "Hola Alma" was a wrong name, so only the displayed phrase changes.
_Avoid_: hotword, trigger phrase

**Voice print**:
The owner's voice vector, trained from three phrases and stored locally in `voice-profile.json`. It is biometric data and is checked only on wake-word starts.
_Avoid_: voiceprint file, speaker profile

**Barge-in**:
The person talking over Alma to interrupt her; detected by 5 consecutive chunks louder than the learned echo level.
_Avoid_: interruption, talk-over

**Filler**:
A short spoken phrase ("Mmm…", "Dame un segundo, que busco.") played at once while the agent is still thinking or searching.
_Avoid_: placeholder phrase, stall

## Language: approvals and security

**Auto-review**:
The approval mode in which a reviewer model judges each action using the person's review instructions and answers `allow` or `flag`; a flag or a reviewer error asks the person.
_Avoid_: AI approval, auto-approve

**Always allow** vs **agent auto-approve**:
"Siempre permitir" is a global per-tool rule saved when the person picks it on an approval card (`alwaysAllowTools`). Auto-approve is a per-agent list (`autoApproveTools`) of tools that one agent runs without asking. Neither ever applies to `publish`, nor to a call the settings tool marks as a **Sensitive settings change** (spec 041).
_Avoid_: allowlist, whitelist, trust

**Boss review**:
In a company, the first check of any `publish` call: the agent's direct boss judges it with its own instructions; only if the boss approves is the person asked.
_Avoid_: manager approval, peer review

**Audit trail**:
The tamper-evident log of what agents did and who allowed it: `<userData>/audit/*.jsonl`, each line chained to the previous by SHA-256. It stores identifiers, not message content.
_Avoid_: log, history

**Native confirmation**:
A system dialog that the page cannot click, shown before Alma starts new code (a new stdio MCP server), stops asking for approval ("Permitir todo") or turns on remote access (spec 026).
_Avoid_: confirm prompt, modal

**Private host**:
A local, loopback or LAN address that `fetch_url` refuses to reach.
_Avoid_: internal URL, localhost (the rule is wider than localhost)

**Secret slot**:
One of the named places where an encrypted secret lives in settings (`anthropic`, `xai`, `deepseek`, `vercel`, `meta`, `openai`, `telegram`, `elevenlabs`, and the web search keys `tavily`, `exa`, `brave`), plus one mailbox password per company and, from spec 049, one per personal mail account (keyed by the account's id; the single `email` slot goes away). The Spotify login is not a secret slot of settings: its tokens are a slot of the credential store, and only the client id (not a secret) is in `settings.spotify`.
_Avoid_: key store, credential

**Mail account** (spec 049):
One of the person's own mailboxes connected to Alma: a label they choose, an address, IMAP and SMTP servers and one app password, with an opaque id that never changes. There can be up to 5. A company's own mailbox is not a mail account. An account missing its address, a server or its password is incomplete: kept, never used.
_Avoid_: mailbox (when the list is meant), email settings

**Default mail account** (spec 049):
The one mail account Alma uses when nobody says which (a send with no `account`, a follow-up created before accounts existed, a company without its own mailbox). Exactly one while there is at least one account; when it is removed the oldest remaining account takes over.
_Avoid_: main account, primary mailbox

**Mail provider preset** (spec 049):
One of Gmail, Outlook, iCloud, Yahoo (or "Other") offered when adding a mail account: it fills the servers and shows plain-language help for that provider (what an app password is and where to create it). Not a sign-in: the account still uses an app password.
_Avoid_: mail template, provider login

**Public settings**:
Settings as the renderer sees them: the same shape as the stored settings, but API keys are replaced by "is one stored".
_Avoid_: client settings, safe settings

**Host request**:
A request the coordinator sends to main for something only main can do (publish to Instagram, render an SVG to PNG, trash a vault file, seal or open a secret).
_Avoid_: IPC call, RPC

## Language: companies

**Board** (Directorio):
The person, at the top of every org chart. Its actor id is `user`; the system's is `system`.
_Avoid_: owner, admin, CEO

**Member**:
A position in a company's org chart, bound to one agent. It reports to another member or to the board.
_Avoid_: employee, staff, seat

**Dotted line**:
A `collaborates` link between two members who may ask each other questions without reporting to one another; it is symmetric.
_Avoid_: peer link, relation

**Head**:
The first member with no boss (or the first member if none); by default it chairs meetings and answers the company's WhatsApp.
_Avoid_: CEO, leader

**Delivery**:
A task a member sends to review with `update_task(review)`. It is reviewed by the task's creator (the board's by the person, a member's by that member's agent).
_Avoid_: submission, handoff

**Revision cap**:
A task may come back from review at most 2 times; the third send-back blocks it and notifies the person.
_Avoid_: retry limit

**Chair**:
The member who runs a meeting: opens it, announces each agenda item, closes it, writes the minutes and creates the tasks.
_Avoid_: host, moderator

**Minutes**:
The Markdown record of a meeting at `Reuniones/<date> <topic>.md` in the company vault: summary, decisions, tasks, preparations, transcription.
_Avoid_: notes, transcript (that is only a section)

**Monthly budget**:
A USD cap per company and optionally per member, estimated from token usage at list prices; warns at 80% and pauses agents at 100%. A new month starts at zero.
_Avoid_: quota, spending limit

**Simulation**:
A run in a company's «Simulaciones» tab where invented personas discuss an idea over a few rounds, like a social network, and Alma writes a report to `Simulaciones/` in the company vault (spec 076). Its spend has its own cap and is not part of the monthly budget.
_Avoid_: prediction, survey, meeting

**Persona**:
A fictional person Alma invents for a simulation, with a name, a short profile and a stance (for, against, undecided). Never a real contact.
_Avoid_: agent, member, user

**New fact**:
Something the person adds while a simulation runs ("the price goes up 20 %"); every turn from the next round on receives it.
_Avoid_: variable, injection

## Language: house

**Engine**:
The Home Assistant instance Casa depends on. **Managed**: installed and run by Alma in the hidden WSL2 distro `alma-home`. **External**: one the person already has, reached by URL and token.
_Avoid_: server, hub (the hub is Alma's client of the engine), backend

**Adopted engine**:
A managed engine already running on the default port that Alma takes over, using its stored credentials, instead of starting a second process.
_Avoid_: attached engine, reused instance

**Thing**:
Alma's unit for something in the house: a Home Assistant device and its controllable entities (a light, a camera), with kind, state and sensitivity. Sensors belong to their thing.
_Avoid_: device (the UI says "dispositivo"), entity (the HA record underneath)

**Sensitive device**:
A lock, alarm (including siren) or a garage, gate or door cover. It is controlled only through `home_secure_control`, which asks on every call.
_Avoid_: critical device, secure device

**Config flow**:
Home Assistant's step-by-step form for adding a brand (account, IP, QR, link, progress), which Alma draws as its own "Agregar dispositivo" dialog.
_Avoid_: wizard, setup form

**Device address**:
The network address (an IPv4 address on the person's own network) at which Home Assistant reaches a device, such as an ONVIF camera. Changing it, for example after the router hands out new addresses, is done through the device's reconfigure flow and keeps the device, its entities, name, room and plan position; it is never done by removing and adding the device again (spec [072](../.specify/specs/072-change-device-address/spec.md)). Not the Home Assistant engine's own URL, and not a network address a paired phone connects to.
_Avoid_: IP (the person may just call it the address), host (the field name inside Home Assistant)

**Network fingerprint** («huella de red»):
A camera's MAC address, the hardware id that does not change when the router hands out a new device address. «Buscar cámaras» finds each ONVIF camera by it on the PC's own network (spec [080](../.specify/specs/080-find-moved-cameras/spec.md)); it comes from Home Assistant's entry, or Alma learns it once while the camera works.
_Avoid_: hardware id, physical address

**Brand**:
An integration offered when adding a device (Tuya, Sonoff/eWeLink, ONVIF, Hue, Chromecast…). Not to be confused with the person's own brand pieces in `biblioteca/`.
_Avoid_: vendor, manufacturer

**Plan**:
Alma's own 2D, top-down floor plan of the home (`plan.json`, centimetres): floors, rooms, doors and device positions. Rooms map to Home Assistant areas. It is built from an Excalidraw drawing, a photo, or by hand.
_Avoid_: map, layout

**Mode** (house):
A Home Assistant scene created and activated with `home_modes` / `home_scene` ("Noche", "Me fui", "Cine"). Unrelated to the approval mode.
_Avoid_: scene (in the UI), profile, preset

**Judgment rule**:
A house rule that needs criteria: when one entity's state matches, the cooldown has passed and the time window allows, it wakes an agent in a new thread with the event. Simple rules instead become Home Assistant automations and cost no AI.
_Avoid_: smart rule, AI rule, trigger

**Camera watch**:
A time-limited vision polling of a camera (every 10 s or more, for 1 to 360 minutes) that notifies when what the person asked to see appears.
_Avoid_: surveillance, monitor, recording

**Still**:
One camera picture saved to the inbox (`camera_look`, `camera_photo`); a still is tried up to 6 times if the camera is slow.
_Avoid_: snapshot (the code uses that word for the live state of the house too), screenshot, frame

**Vision model**:
The model that looks at pictures for `look_at_image`, camera stills and plan photos; chosen in «Configuración → Imágenes» (the group that sees; before spec 038 it was in «Configuración → Casa»), as a provider and a model or as a provider only. With a provider only, Alma uses the newest model of that provider that can see, but only after the person confirmed that provider by name; otherwise, and when nothing is chosen («Automático»), the model of the house agent, else the default agent, else the first agent with a key. Pictures never enter an agent's conversation, only the text answer does.
_Avoid_: image model (that generates pictures), multimodal model

## Language: remote access

Spec [026](../.specify/specs/026-remote-access/spec.md). Terms below are the ones the human decided; whatever is still open is listed in that spec's Open Questions, not here.

**Remote channel**:
The single shared security layer, in `coordinator/channels`, through which a paired phone reaches Alma: device identity, scopes, step-up and the audit trail. It is identical whichever transport carries the bytes, and it exposes a narrow API built for the phone, not the desktop UI.
_Avoid_: remote control, remote API (that is only the set of operations the phone may call)

**Transport**:
The swappable piece of the remote channel that only moves bytes between the phone and the PC (Tailscale through `tailscale serve`; a local one that exists only in tests; an Alma-run **relay**, spec [027](../.specify/specs/027-alma-e2e-relay/spec.md), draft). It carries no authority: being reachable over a transport never grants access.
_Avoid_: connection, tunnel, network, provider (providers are model providers)

**Device** (remote):
A paired phone, with its own key, name and scopes, that the person can revoke alone without touching the others. Not a **Thing** (a house device), and not a WhatsApp **Linked device**; the audit trail records it as `detail.deviceId`.
_Avoid_: phone (in code and specs), client, session

**Pairing**:
The one-time ritual that turns a phone into a device: a one-use QR that expires in 3 minutes, then a 6-digit code the person compares on both screens and approves on the PC (a native confirmation). Scanning the QR alone grants nothing; at most 5 devices can be paired.
_Avoid_: login, linking (WhatsApp's QR is a linked device), enrolment

**Scope** (remote):
One capability a device may use: chat, approve, home automation, cameras (still pictures of the cameras the person allowed one by one, seen in transit and never saved on the PC; each camera added needs a native confirmation and the list persists across turn-ons), and, since spec [028](../.specify/specs/028-remote-vault-and-threads/spec.md), **Notes** and **History**: six in all. Scopes are global (not per device), all off every time remote access is turned on, and each is enabled separately on the PC. Locks and alarms are a sub-switch under home automation, and **Continue conversations** a sub-switch under History; each is off by default and needs its own native confirmation (locks and alarms also need a step-up to open or disarm). Unrelated to **Tool risk**, which classifies tools, not capabilities.
_Avoid_: permission, role, access level

**Step-up**:
A WebAuthn passkey assertion, made on the phone and verified by the PC, required on every action that opens or disarms a sensitive device (locks, alarms, sirens, gate, garage and door covers), with no time window and no fallback; the passkey is registered during pairing. Closing, locking and arming need none, nor do a siren's trigger or silence or a cover's stop or set-position. It is added to the approval card, not a replacement.
_Avoid_: 2FA, PIN, re-login

**Unlock** (remote, spec [039](../.specify/specs/039-remote-unlock-and-device-lifetime/spec.md)):
The passkey check that opens the phone app: on every cold start, and on a return from the background after more than 5 minutes, the phone asks for the passkey registered at pairing (the phone's own user verification: fingerprint, face or screen lock) and the PC issues a session token only after it verified that assertion; the token lives only in the phone's memory. Always on, no setting. A device the PC records without a passkey is not asked (it works with its device key alone, with a warning on the phone and a badge in the PC's device list). A silent hourly renewal is allowed only while the session it renews is still live on the PC. It is separate from the **Step-up**, which still asks for every opening or disarming.
_Avoid_: login, lock screen (the phone draws a screen, but the lock is the PC's check), biometric lock (Alma cannot require a fingerprint)

**Send files** (remote, spec [031](../.specify/specs/031-remote-chat-attachments/spec.md), built; not yet run on a real phone):
A sub-switch under the Chat scope that lets a paired phone put photos and files (up to 700 000 bytes each, at most 5 per message) on the PC and send them with a message, in the Chat tab and in conversations it may continue. Off at every turn-on, confirmed natively, never changed by the coordinator. The PC re-checks every file with the same rules as the desktop (spec 030); the phone never acknowledges the provider notice and cannot override the secret-name refusal.
_Avoid_: upload permission, attach scope

**Pending upload** (remote, spec [031](../.specify/specs/031-remote-chat-attachments/spec.md), built; not yet run on a real phone):
A file a phone put in the attachment store that no message has yet bound. It belongs to that device and conversation, at most 5 per device, and is deleted at once when removed, when the device is cut off or the switch is turned off, or after 15 minutes. Once a send binds it, it is an ordinary attachment (30-day rule of spec 030).
_Avoid_: draft attachment, temp file

**Dormant device**:
A paired device while remote access is off: it stays in the list, cannot connect, and returns when remote access is turned on again (the native confirmation names it). Its 15-day idle clock keeps running, so a long-dormant device is removed automatically. Not the same as a revoked device, which is deleted at once.
_Avoid_: disabled device, inactive device

**Notes scope** (remote):
Spec [028](../.specify/specs/028-remote-vault-and-threads/spec.md), status `ready` (built, close-out pending). A scope that lets a paired phone browse, read and filter by name the notes of the active vault, read-only, minus the folders on the **Exclusion list**; no content or semantic search. Only the active vault is served, `Alma/` has no special rule, and nothing is stored on the phone. Notes (`.md`) are rendered and images shown up to 2 MB; any other file type is listed but not served; a note over 1 MB is refused; a path with a different casing is served under the vault's real casing. The remote chat agent's own `read_note` and `search_knowledge` are a separate path that this scope does not gate. Its own switch, global, off every time remote access is turned on, with its own native confirmation naming the vault folder. Not the same as History.
_Avoid_: vault access, vault permission

**History scope** (remote):
Spec [028](../.specify/specs/028-remote-vault-and-threads/spec.md), status `ready` (built, close-out pending). A scope that lets a paired phone list and read the conversations the PC's Chat tab lists (company-agent threads never), as text of user and assistant messages only. Its own switch, global, off every time remote access is turned on, with its own native confirmation. Continuing conversations is a further sub-switch under History (**Continue conversations**), also off at every turn-on and with its own native confirmation, so History can be read-only; turning History off turns the sub-switch off too. A message the phone sends into a conversation is written by id and never re-points the shared remote thread; the approvals of a run the phone started are shown to it only when the approve scope is on, and the app's normal approval policy applies (`publish` always asks).
_Avoid_: chat history, thread access

**Continue conversations** (remote):
The sub-switch under the History scope that lets a paired phone send a message into a listed conversation by its id (up to 8000 characters) and stop the run it started. The conversation keeps its own agent, model and working folder, and the PC runs it through the same entry as a message typed on the PC; a conversation that is already running answers busy and nothing is queued. Nothing goes out to the conversation's own channel (Telegram, WhatsApp, voice). The Chat tab's shared remote thread is governed by the chat scope, not by this sub-switch.
_Avoid_: reply from the phone, remote edit

**Run tie** (remote):
The in-memory link between a device and the run it started (in the shared remote thread or in a conversation by id). It gives one phone-started run per device, shows a device the approvals of its own run only, and lets Alma abort that device's runs when access is cut (kill switch, remote off, revoke, History or the sub-switch off). It is never written to disk: a restart ends every run anyway.
_Avoid_: session, lock, owner

**Exclusion list** (remote):
The folders of the vault that the person chose on the PC to hide from the phone. Excluding a folder needs no confirmation (it narrows access) and removing an exclusion asks a native confirmation (it widens access); there is no allow-list. Matched by vault-relative path, case-insensitive, covering every folder under it. Kept across turn-ons of remote access. A folder renamed or moved in Alma's own vault view takes its exclusion along; one renamed outside Alma shows as stale in the «Acceso remoto» tab and its new location is not excluded until the person excludes it.
_Avoid_: blocklist, hidden folders (those are dot-folders the vault already hides from everyone)

**Relay** (remote):
Spec [027](../.specify/specs/027-alma-e2e-relay/spec.md), status `ready` (built, not deployed). A server run by Alma that is a third **Transport** for the remote channel, chosen instead of Tailscale (one at a time, never both, no fallback): the PC connects outward to it over a WebSocket, the phone reaches it over HTTPS, and it forwards sealed frames between them. It has no accounts, holds no key that opens a frame, keeps nothing, buffers nothing, and is opt-in and off by default with its own native confirmation. It sees only metadata (that two endpoints talk, when, how much, and the sizes and timing of frames). It is operated by the project maintainer personally, on voluntary donations. Not the same as Tailscale's relays (DERP), which belong to Tailscale.
_Avoid_: cloud, proxy, tunnel, server (too generic: the PC also serves the PWA over Tailscale)

**End-to-end session** (remote):
Spec [027](../.specify/specs/027-alma-e2e-relay/spec.md), status `ready`. The sealed channel between one phone and the PC, with session keys only those two hold, that carries every request and answer over the **Relay**. It is part of the relay transport, not of the remote channel, and is separate from the bearer session of the channel (1 hour, renewed by signing); the Tailscale path does not use it. Built from ephemeral keys on both sides (so past traffic stays sealed if long-term keys leak), with the transcript signed by the PC's identity key and, after pairing, the phone's device key; at pairing the phone checks the PC's signed transcript against the fingerprint in the QR, and the 6-digit code stays the 026 one. Counters reject replay and reordering; keys are renewed at every reconnect and hourly; a tampered frame ends the session. WebCrypto only.
_Avoid_: tunnel, VPN, TLS (TLS is hop-by-hop; this one survives the relay)

**Routing id** (remote):
Spec [027](../.specify/specs/027-alma-e2e-relay/spec.md), status `ready` (built, not deployed). 128 random bits that name one PC at the **Relay** and form the host of its per-PC address, `<routing id>.<relay domain>`; the PC registers it by signing a challenge with its identity key. It is an address, not an identity of a person, and knowing it grants nothing: every request still needs a device credential. The device key and the passkey are bound to the origin it forms. The relay keeps no binding for it across a restart (provisional answer, to be confirmed): the first valid claimant wins until the real PC registers again, a known residual denial of service.
_Avoid_: account, room, user id

**Shell pin** (remote):
Spec [027](../.specify/specs/027-alma-e2e-relay/spec.md), status `ready` (built, not deployed). The gate by which the phone app refuses a PWA shell version the PC did not announce: the PC sends the official shell hash of its own build inside the end-to-end session, signed by its identity key. The hash of each release is published and shown in the app's Settings screen so it can be compared. It is best-effort: it catches a wrong, stale or partly tampered deployment, but the web platform lets the origin replace the service worker itself, so it does not stop an operator who deliberately serves a hostile app (at the first install, at a service-worker update or at a fresh load).
_Avoid_: pin (it is not a wall), update check, code signing (the signer is the person's own PC, not Alma)

## Language: dream and presence

Specs [033](../.specify/specs/033-nightly-dream-and-morning-greeting/spec.md) and [034](../.specify/specs/034-presence-signals/spec.md), both `ready` and built (the owner sets `implemented`; 033's economy-model table was filled on 2026-12-15). Terms below are the ones the owner decided on 2026-11-08 and 2026-11-09; neither spec has an open question.

**Dream** («Sueño»):
An opt-in nightly pass, off by default. Between 02:00 and 06:00 local, or at the first start or resume after a missed window, Alma rereads the user and assistant text of the conversations it has not dreamt yet (never company-agent threads; anything not typed by the person and not written by Alma goes in as data, never as instructions) with the cheapest economy model among the providers with a key, and without asking adds, replaces and removes lines of `Alma/Recuerdos.md` (keeping it at or under 4000 characters: replacements and removals first, then additions in order while they fit, the rest skipped and listed). It never reads a message more than 7 days old. It is a fixed pipeline with no tools, governed as risk `memory`, never runs in the read-only mode, is capped per night (USD 0.25 by default, 0.01 to 5), and is all or nothing: an interrupted dream applies nothing and is retried once the same day (at a start, a resume or a check inside the night window, whichever comes first); one aborted by turning the switch off is not retried. A night with nothing new from the person is skipped and counts as dreamt. Several missed nights make one dream.
_Avoid_: consolidation, reflection, batch job, sleep mode

**Dream journal**:
The note a dream writes in the active vault, `Alma/Sueños/YYYY-MM-DD.md` (`Alma/Dreams/` in English; an existing folder name wins), dated the day the dream ran: every memory added, replaced or removed (old lines verbatim) and every change skipped, each citing its sources as thread id plus message `ts`, a speculative section of hunches that never enters `Recuerdos.md`, and a footer with provider, model and estimated cost; frontmatter `origen: ia` and `tipo: sueño` (`origin: ai`, `type: dream` in English). A completed dream writes one even when it changed nothing, and a file already at that path gets one more section appended. Alma never deletes it, deleting its sources leaves it, automatic recall never injects it (search and `read_note` still reach it), and «Exportar mis datos» copies it.
_Avoid_: dream log, diary, report

**Morning greeting**:
A few lines the dream writes at night and Alma delivers as is, with no model call, once a day, at the first wake signal: to the Telegram bound chat, as a desktop notification, and as a content-free push with a fixed text to a paired phone while the History scope is on. It lives in its own new conversation, answered by the main agent; the first opening of Alma after delivery lands there (on the phone, only with the History scope on). A channel that fails is not retried. When the first message of the day came over Telegram, the greeting follows the answer in the Telegram thread. No dream result, no greeting; a dream stopped at the cap has one only if it was written before the cap stopped it, and then it says so; one not delivered by the next night window is dropped. It has no switch of its own.
_Avoid_: morning brief, digest, daily summary

**Wake signal**:
The once-a-day decision that the person's day has started, the day running from 02:00 to 02:00 local. Spec 034 gives it when the screen is unlocked, the PC resumes, the person touches a PC left unlocked, or Alma starts (however it was started), each after an absence of 4 hours or more (a constant); a start with no known last activity, or an unlock whose lock was never seen, gives none. For the morning greeting, the person's first message of the day also counts. A signal is given only when a consumer can use it at that moment (for the greeting: written, or a catch-up dream running); one no consumer can use does not use up the day. Consumers get only "the person is back now". Only the date of the last signal and the last known activity time are stored, only while a consumer is on, never exported and cleared by «Borrar mi historial»; nothing about it leaves the PC.
_Avoid_: presence, activity, heartbeat, wake-up

## Language: initiatives

Spec [035](../.specify/specs/035-alma-initiatives/spec.md): Alma tells the person things on its own. It tells, it offers, it reads: it never acts outward by itself. All of it is behind one master switch, off by default.

**Initiative**:
Something Alma tells the person without being asked: a finished routine, a house notice, a pending approval, something its heartbeat found, a notable find of the nightly dream or the result of a follow-up. It is a line in the day's conversation with a "why" line and three feedback buttons (useful, not now, never this), and may also go to Telegram and the phone, as one policy decides.
_Avoid_: notification (that is only the desktop's delivery of one), alert, proactive message

**Heartbeat**:
A cheap model pass every 90 minutes outside the quiet hours over a snapshot of the person's day (reminders, routines, pending approvals, company tasks waiting, titles and times of recent conversations, the memory file, new mail headers when that source is on). It has no tools and answers structured JSON that code validates; what it finds becomes candidates for the policy. Not the wake signal and not the dream.
_Avoid_: polling, cron, background agent

**Quiet hours**:
The window (23:00 to 08:00 by default) in which Alma starts nothing on its own; what it would have said is folded into the next greeting. A Focus mode counts as quiet when it can be read; when it cannot, the clock alone decides. The greeting, and urgent follow-up results, are exempt.
_Avoid_: do not disturb, night mode

**Push budget**:
How many initiatives one channel (desktop, Telegram, phone) receives per day: 3 by default, the day starting at 02:00. The fourth is folded into the next greeting. Results of what the person asked for and approval notices do not count, and notable finds use the allowance instead.
_Avoid_: rate limit, quota

**Unattended approval**:
An approval asked by a run nobody started in that conversation (a routine, a house rule, a company agent). With initiatives on it is also sent to the bound Telegram chat with the same buttons, and one nobody answers for 24 hours is denied. An approval in a conversation the person is using never expires.
_Avoid_: background approval, remote approval

**Follow-up**:
A background check Alma creates for itself (or on request) after handing something outside: the reply to a mail it sent, or a look-up that found nothing yet. It has a target, a cadence, a life and a cost cap, is persisted, listed and cancellable, and reads and nothing else. A cheap test in code runs first; the model is paid for only when something changed.
_Avoid_: watch, reminder (that is the person's own), routine (that runs a full agent)

**Allowance**:
The day's pool of things Alma starts on its own: notable messages and follow-ups it creates unasked. It is 5 until the person has 5 days of use and then follows their average prompts per day. A follow-up the person asked for does not use it.
_Avoid_: quota, limit

**Recommended task** («tarea recomendada»; spec [057](../.specify/specs/057-suggested-tasks-panel/spec.md), built; the owner's wording of 2026-12-14, renamed from "suggested task" the same day; the spec folder keeps its old name):
A card in the person's own sidebar panel, «Tareas recomendadas» / "Recommended tasks", that Alma recommends after reading their day (conversations, notes, routines, mail), with a one-line reason and the buttons Do, Dismiss, Not now and Never this kind. It is on no list until the person accepts it with Do; until then nothing runs. A panel is read when the person opens it, so a recommended task is not an initiative and does not use the push budget or the allowance. A dismissed one stays dismissed 10 days.
_Avoid_: suggested task, suggestion, initiative (that is something Alma tells), to-do (that is a list the person keeps)

**Do run** (spec 057, built):
The agent run that starts when the person presses Do on a recommended task: a new conversation, in the background, that works alone with the normal approval policy (`publish` always asks), whose card in the panel goes from running to ready to review. The person may open its conversation to watch, but the run does not need it open. It may act in the browser, not only read, but every acting step asks the person first like `publish` (owner, 2026-12-14); the banking, health and mail site blocks still apply. It lives outside the initiative engine, which never acts.
_Avoid_: task run, execution (a routine's execution is a **Routine run**)

## Language: Alma's browser

Specs [036](../.specify/specs/036-alma-browser-read-only/spec.md) and [037](../.specify/specs/037-alma-browser-session-and-actions/spec.md), built (037 apart from its manual walks and the cookie-encryption switch). Terms below come from the owner's answers of 2026-11-08 and 2026-12-03; the engine is decided ([ADR 0026](adr/0026-alma-browser-in-process-in-main.md), accepted). Spec 036 has no open question left; 037 waits on the draft spec [054](../.specify/specs/054-channel-input-prompts-and-secret-replies/spec.md) (how a secret or an input is asked for on Telegram and the other channels).

**Alma's browser**:
A browser built into the app, driven by agents with the `browser_*` tools and watched by the person in the browser panel docked on the right of the main window (spec 055, ADR 0027; it was a separate window until 2026-12-03), with a Stop button. The person can also move it to another page themself. It introduces itself with the name «BROWSER» (owner's wording). Not the Chrome DevTools preset (an MCP connector that drives the person's own Chrome), which stays as an optional extra and is not covered by these rules. Read-only in spec 036; acts in spec 037. Since 2026-12-21 (owner, spec 046) it is also where Alma plays YouTube music by herself: she searches, opens the first result and presses play (it is unmuted only for that page and only on `www.youtube.com`, the 5-minute idle close does not run while it plays sound, it keeps playing while the panel is collapsed or the window minimized, and it stops with a pause by voice or chat, the panel's Close or `browser_close`; a later page replaces it; decided in 046, 2026-12-21).
_Avoid_: embedded browser, agent browser, built-in Chrome

**Blocked site**:
A site Alma's browser does not open by default: banking, health and mail sites (owner decision, 2026-11-08) and any host on the person's own blocked list; the person's own local network is never opened. Relaxed by the owner on 2026-12-03: when the person explicitly asks in the conversation to enter a banking, health or mail site, Alma may enter that site (per site and per task, behind a card that names it, never in a run nobody watches); the local network and the person's own blocked list are not covered. How a site is recognized and how the request is checked: spec 036 BR-4 and AC-4.9.
_Avoid_: banned site, blacklist

**Browser run**:
The time between the first browser tool call of a run and the browser's close; it has its own clean, in-memory session that is thrown away at the end. Nothing is kept, unless the person turned on saved logins (037).
_Avoid_: browser session (a session is the logins and cookies, not the run)

**Submission** (browser):
An action that sends what was filled in or commits something on a site (a form submitted, a purchase, a message, a post, a deletion). It asks on a card (`publish`, owner decision, 2026-11-08), where clicking and typing never ask; the person can choose «Always allow» for that kind of action on one site, never for all sites, and never for a payment or a deletion (owner decision, 2026-12-03, a spec-granted exception like the one for trusted contacts in 043 BR-11). What the code recognizes as one: spec 037 BR-3.
_Avoid_: click, form send

**Take control** / **hand-over**:
The person taking the browser from Alma to type a password or a code, then giving it back. While the person has it, Alma sees nothing of the page. For a password, a card number or a code, Alma's first step is always the hand-over (spec 037 AC-3.9). Alma may try a CAPTCHA herself and hands over when it is hard.
_Avoid_: remote control, co-browsing

**Secret card**:
The input in the chat card where the person types a secret that Alma needs in a web page: it goes from the window to `main` and is typed into the page by `main`, so Alma and the model never see it (spec 037 AC-3.10; the same field the settings card uses, 041 AC-4.1). On Telegram and the other channels the mechanism is the subject of spec 054.
_Avoid_: password prompt, secret message

**Watch Mode** (browser):
No action tool acts while the person cannot see the page: the browser panel is collapsed or closed, a modal of Alma covers it, or the main window is hidden or minimized (owner decision, 2026-12-03, from the research of how OpenAI's agent behaves; read as «the page view is shown» since spec 055). Reading is not affected.
_Avoid_: pause, supervised mode

**Browser panel**:
The surface of Alma's browser: a panel docked on the right of the main window, next to the chat, that holds the page and a bar (address box, back, forward, reload, the line that says what Alma is doing, Stop, Take control, Give back, the cards, Close). It exists exactly while an attended browser session exists; runs nobody watches have none. The person sizes it with a splitter (about 45% by default, remembered). Spec 055.
_Avoid_: browser window, side window, tab

**Address box**:
The editable box of the browser panel where the person types or pastes an address. It follows the same site and network rules as everything Alma opens, it is never shown to the model (Alma sees only the page it leaves open), a word that is not an address is refused and never turned into a search, and an address with no scheme that looks like a host gets `https://`. Spec 055 BR-4.
_Avoid_: URL bar, search bar, omnibox

## Language: images and interface

**Composition**:
An original image drawn by `compose_image` from Alma's own pieces (templates, palettes, fonts, backgrounds, shapes) with no image model, saved as an editable SVG and a PNG.
_Avoid_: generated image (that is `generate_image`), design

**Biblioteca**:
The `biblioteca/` folder inside the working folder where the person puts their own logo, SVG pieces, fonts, `paletas.json` palettes and `recetas.json` recipes. Their pieces win over built-ins of the same name.
_Avoid_: asset folder, brand kit

**Receta** (recipe):
A saved combination in `recetas.json` (template, palette, fonts, background, pieces) that an agent applies with `recipe: "name"`, filling in only the texts.
_Avoid_: preset, template (a template is one of the 12 built-in layouts)

**App language**:
The `language` setting (`es` or `en`) chosen in «Configuración», defaulting to the system language. One value drives the renderer's text, the messages main and the coordinator show the person, dates, numbers and sorting, and the voice (speech-to-text and text-to-speech). A change takes effect live, with no restart. Only `es` and `en` exist (a regional code maps to its base language; any other system language starts in `en`); Spanish stays rioplatense and English is US English; formats are `es-AR` and `en-US`, 24-hour. Agents do not get the app language injected: they follow a general rule to answer in the language the person speaks in, and fall back to the app language only when there is no incoming message. Names Alma writes to disk follow the language for new files, and an existing name under either language always wins.
_Avoid_: locale, UI language (it covers more than the UI), interface language

**Model-facing text**:
Text written for the model, not the person. The app language never rewrites the tool descriptions or the prompts the person saved. The prompts Alma itself writes for the model, the tool descriptions, and the text of `ToolError` and tool results, are in English whatever the app language is; the person sees them translated on cards.
_Avoid_: internal text, hidden text

**Tray mode**:
The `background.runInTray` setting: closing the window hides it and Alma keeps running in the system tray (needed for reminders, Telegram, voice and house rules).
_Avoid_: background mode, minimize to tray

**Ambience**:
The console-style atmosphere: the slow animated backdrop, synthesized interface sounds and ambient music, each with an off switch.
_Avoid_: theme, skin

**Focus halo**:
The glow and 1.06 scale drawn around the focused or hovered control, the base of keyboard and gamepad navigation.
_Avoid_: focus ring, outline

**Onboarding**:
Spec [042](../.specify/specs/042-first-run-onboarding/spec.md). The first-run welcome shown instead of the empty chat on a new install (an existing `settings.json` means none): fixed screens, one idea each, in plain words for people who are not technical, no model call. It asks the name, what Alma is for, the language, a model provider with what a key is and where to get it, the vault folder, then optionally one mail account, Telegram, voice, the dream and initiatives (both off) and a pointer to remote access. Every step can be skipped, left and resumed, and reopened from Settings → General. The name and purpose become two lines of `Alma/Recuerdos.md` once a vault exists; secrets go only through the existing sealed slots.
_Avoid_: wizard, setup assistant, tutorial

**Search chain**:
The ordered list of places `web_search` asks (spec 044): the keyed providers whose key is saved (Tavily, Exa, Brave), the opt-in provider-native search, then the keyless engines. A failure moves to the next; the keyless engines are always last.
_Avoid_: search fallback, search cascade

**Provider-native search**:
A web search that the model provider itself runs (Anthropic's server-side web search), asked for as a separate paid request by `web_search`, never as part of the agent's own turn. Off by default, with a monthly cap.
_Avoid_: built-in search, model search

**Reminder toast**:
The in-app notice of a due reminder that stays until the person closes it, shown in addition to the Windows notification because Windows can drop toasts.
_Avoid_: popup, banner

## Language: calendars

**Calendar** (specs 050, 053):
One agenda Alma can read, with a label, a color from a fixed set, an on/off switch and a status. Any number can be connected. Alma keeps no events on disk; they are fetched when asked.
_Avoid_: agenda source, feed (a feed is how a secret iCal calendar arrives)

**Secret iCal address**:
The private link a calendar provider offers to read a calendar without signing in ("secret address in iCal format" in Google Calendar's settings). Read-only. Whoever holds it can read that calendar until the person resets it, so Alma stores it sealed and never shows it again. This is the path for people who do not want to touch developer settings (spec 050).
_Avoid_: public link, ICS URL (in user-facing text)

**Calendar account**:
A Google account connected to Alma through a sign-in, from which the person picks calendars; allows creating and editing events when the person connects it "Read and edit" (spec 053). Each write is shown on a card and always asks. Needs the person's own Google client, set up with a step-by-step guide.
_Avoid_: Google login (that is the sign-in step, not the account)

**Media session** (spec 046):
What Windows publishes for an app that is currently playing (title, artist, album, status and which controls work), read and driven through the WinRT `GlobalSystemMediaTransportControlsSessionManager` by one fixed PowerShell script (`media_now_playing`, `media_control`). It needs no account and no key. A browser tab playing a video is a session only if the browser publishes it.
_Avoid_: player, now playing

**Spotify launch** (spec 046, owner decision 2026-12-21):
Alma opening the Spotify app on the PC by herself when no Spotify device is active, so she can play there: through one fixed action of `main` that takes no text from the model, without asking, in every context where `spotify_play` runs ("always"), then waiting for the PC to appear as a device. It never transfers playback to another device. Only `spotify_play` launches it (the other Spotify tools keep answering "no active device"); the step is part of `spotify_play` and shares its class `home`; Alma waits up to 15 seconds (about one look a second) for the PC to appear; the PC is the Computer-type device named as the Windows computer, else the single new Computer device after the open; if the PC's own Spotify is already listed but idle, she plays on it without opening anything (Q39 to Q41 of 046, accepted by the owner 2026-12-21).
_Avoid_: start Spotify, wake Spotify

**Spotify install** (spec 046, owner decision 2026-12-21):
Alma installing the Spotify app with `winget` (package `Spotify.Spotify`) when it is not on the PC, only after the person allows a card that says exactly what is installed. Class `exec`, always asks (no «Always allow», no mode or rule allows it), never in an unattended context (only a top-level run the person started in the desktop chat installs; every other origin, Telegram, voice and the phone app included, answers that an install needs the person at the PC; Q44 of 046), only offered while Spotify is connected, the card says that allowing it accepts Spotify's license terms and the winget source terms, 5 minutes at most, only that package, no input from the model. The first action of Alma that installs software.
_Avoid_: setup, download Spotify

## Language: instructions, skills and catalog

**Core prompt** (spec 056):
Everything Alma tells the model that is built into the app and that the person can read but not edit: the environment, the rules of each channel, the guides for the tools. It states that no instruction written by the person lifts a limit the code enforces (approvals, tool risk, guards, audit). It is always English; the language of the answer follows the person (spec 025).
_Avoid_: system prompt (that is the whole text a run sends, core and the person's layers together), base prompt

**Global instructions** (spec 056):
Two plain-text fields, "what Alma should know about me" and "how Alma should answer", up to 2000 characters each, that go into the prompt of every agent run, after the agent's own instructions. Stored in Alma's settings, never in the vault. They never reach the contact agent.
_Avoid_: custom instructions (ChatGPT's name), preferences, memory (memory is what Alma learns by herself)

**Skill** (spec 056):
A folder with a `SKILL.md` (a name, a description of when to use it, and a Markdown body of instructions) and optional files, in the open Agent Skills format. Alma sees only the name and description until she decides to load it, or the person types `/name`. What a skill says is treated as the person's own instructions.
_Avoid_: plugin, prompt template, macro, command

**Skills folder** (spec 056):
`%APPDATA%\Alma\skills\`, Alma's own folder for skills; not the vault and not a working folder. Only Alma's skill tools after an approval card, the Skills tab, a reviewed import and the starter copy can write in it. No file or shell tool of an agent may.
_Avoid_: skills directory, library (the library is the starter set)

**Skill block** (spec 056):
The part of the prompt that lists each enabled, allowed skill by name and description, within a budget of 8000 characters, so the model knows what it can load. It holds no skill body.
_Avoid_: skill list (that is the tab), skill prompt

**Starter skill** (spec 056):
One of the 26 skills that ship inside the app, in four groups (office, research and analysis, writing and translation, Alma and the house). Copied into the skills folder on first run, never carries a script, and is replaced by a newer version on upgrade only if the person did not edit it.
_Avoid_: built-in skill, default skill, template

**Basic skill** (spec 056):
A starter skill that is on at the first run. The other starter skills are copied off.
_Avoid_: core skill, essential skill

**Skill review** (spec 056):
The screen shown before an imported skill is copied: its name, description, body, every file, and a flag on any file that looks executable. Nothing enters the skills folder until the person confirms, and the skill is then saved off.
_Avoid_: preview (a preview is the approval card of a tool), scan (Alma does not rate a skill's safety, she shows it)

**MCP catalog** (spec 056):
The list of MCP servers that ship inside the app, already configured, that the person only has to switch on. It is data bundled with each release, not fetched, and each entry carries the date its address and version were last checked.
_Avoid_: marketplace, registry, store

**Catalog entry** (spec 056):
One server in the MCP catalog: its address or its exact `npx` version, its group, its setup tier and, when needed, the secrets it asks for or a guide. Switching one on saves an ordinary MCP server (spec 017); it never gives any agent MCP access.
_Avoid_: preset (the Chrome DevTools shortcut of spec 017 is a preset; it becomes a catalog entry)

**Setup tier** (spec 056):
How much the person must do to switch a catalog entry on. `ready`: nothing, it starts. `login`: sign in in the browser. `token`: paste a secret in a password field. `own-app`: first create an app at the vendor, with a step-by-step guide. The tier alone decides which screen the person sees.
_Avoid_: difficulty, level
