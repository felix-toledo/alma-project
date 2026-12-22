# Reference: messages between layers

The contracts between the three processes: renderer (window), main (Electron) and coordinator (utility process). Grouped by hop, in the order a message travels. Layers and rules: [docs/architecture.md](../architecture.md). Window shell and security gates: [docs/modules/app-shell.md](../modules/app-shell.md) and [docs/modules/security.md](../modules/security.md). Specs: [023 · App shell](../../.specify/specs/023-app-shell-and-ui/spec.md), [006 · Configuraciones](../../.specify/specs/006-settings/spec.md), [022 · Seguridad](../../.specify/specs/022-security-and-privacy/spec.md).

```
renderer ──window.desktop (preload)──┬─ ipcRenderer.invoke ──► main        (settings, dialogs, Instagram, shell)
                                     └─ MessagePort ─────────► coordinator (RequestEnvelope / AudioEnvelope)
renderer ◄── MessagePort ─────────── coordinator   (ResponseEnvelope, EventEnvelope)
renderer ◄── ipcRenderer.send ────── main          (settings:changed, app:openThread, app:reminder, app:shown, coordinator:*)
main ──── parentPort ──► coordinator   (ParentToCoordinator)
main ◄─── parentPort ─── coordinator   (CoordinatorToParent, incl. host.request)
```

Types: `src/shared/types.ts` (envelopes, requests, events, parent messages), `src/shared/desktop-api.ts` (`DesktopApi`). Code: `src/preload/index.ts`, `src/main/index.ts`, `src/coordinator/index.ts`.

## Validation at a glance

`docs/architecture.md` says IPC messages are validated at the border (Zod). In the code that is **not so**: `zod` is imported only for tool inputs (`src/coordinator/agent.ts`, `tools/*`, `compose/`, `knowledge/tools.ts`) and for the reviewer's output schema in `providers/anthropic.ts`. There is no `safeParse` or `.parse` in `src/main`, in `src/coordinator/index.ts`, in `src/coordinator/home/index.ts` or in `src/preload`.

| Message family | Schema validation | What protects it instead |
|---|---|---|
| Preload API / `ipcMain.handle` channels | No (TypeScript types only, erased at run time) | `isTrusted(event)` (top frame of Alma's own window, same page); hand-written checks in `settings:setApiKey`, `settings:setCompanySecret`, `shell:openPath`; native confirmation in `settings:update` |
| `RequestEnvelope` (renderer → coordinator) | No: `handle()` casts `event.data`; only `kind === 'request'` is checked | Paths are confined inside each method (`resolveInWorkspace`, vault confinement); `home.connectExternal` checks the URL starts with `http(s)://` |
| `AudioEnvelope` | No (`kind === 'audio'` check only) | none; fire-and-forget |
| `ParentToCoordinator`, `CoordinatorToParent`, `HostRequest` | No, except the `presence` message (spec 034), validated with `PresenceEventSchema` in `PresenceService.receive` | Same-process-family trust. `trash` is re-checked in main to be inside the active vault; `image.render` trusts the coordinator's path |
| Settings read from disk, patches from the window | No | Shallow merge with defaults |
| Tool inputs (agent → tool) | **Yes**, Zod (`builtin.schema.safeParse`, `DelegateInput.safeParse` in `src/coordinator/agent.ts`) | Not an IPC message; listed for contrast |
| Responses and events (coordinator → renderer) | No | Typed by TypeScript only |

Unknown request: `handle()` has no `default` branch for non-`home.` methods, so an unknown `method` answers `{ ok: true, result: undefined }`. `home.*` methods throw "Pedido desconocido: …" for an unknown one.

## 1. Preload API: `window.desktop`

Defined in `src/shared/desktop-api.ts`, built in `src/preload/index.ts`, exposed with `contextBridge.exposeInMainWorld('desktop', api)`. Context isolation on, sandbox on, no Node in the page.

| Member | Type | Maps to | Validated |
|---|---|---|---|
| `platform` | string | `process.platform` | n/a |
| `coordinator.send(message)` | `(RequestEnvelope) => void` | `port.postMessage`; queued until the port arrives | No |
| `coordinator.sendAudio(pcm)` | `(ArrayBuffer) => void` | `port.postMessage({ kind: 'audio', pcm })`. Copied, not transferred (a port to a utility process drops ArrayBuffers in the transfer list); dropped, not queued, while reconnecting | No |
| `coordinator.onMessage(listener)` | returns unsubscribe | Every `CoordinatorMessage` from the port | No |
| `coordinator.onConnected(listener)` | returns unsubscribe | Fires each time a fresh port arrives (first connect and after a coordinator restart) | n/a |
| `settings.get()` | `Promise<PublicSettings>` | `invoke('settings:get')` | No |
| `settings.update(patch)` | `Promise<PublicSettings>` | `invoke('settings:update', patch)` | No |
| `settings.setApiKey(provider, apiKey)` | `Promise<PublicSettings>` | `invoke('settings:setApiKey', …)` | Provider id against a list |
| `settings.setCompanySecret(companyId, secret)` | `Promise<PublicSettings>` | `invoke('settings:setCompanySecret', …)` | Company must exist |
| `mcp.stageSecrets(threadId, server, values)` / `mcp.dropSecrets(threadId, server)` | `Promise<void>` | `invoke('mcp:stageSecrets' \| 'mcp:dropSecrets', …)` | `StagedSecrets` (Zod): plain slot names, values up to 8 KB, up to 32 slots (spec 052) |
| `settings.onChanged(listener)` | `on('settings:changed')` | n/a |
| `instagram.status()` / `connect()` / `disconnect()` | `Promise<InstagramStatus>` | `invoke('instagram:status' \| 'instagram:connect' \| 'instagram:disconnect')` | No arguments |
| `onOpenThread(listener)` | `(threadId) => void` | `on('app:openThread')` | n/a |
| `onReminder(listener)` | `({ title, body }) => void` | `on('app:reminder')` | n/a |
| `onWindowShown(listener)` | `(shown: boolean) => void` | `on('app:shown')` | n/a |
| `onInputRequest(listener)` | `(InputRequestView) => void` | `on('input:request')` | n/a |
| `onInputClosed(listener)` | `(requestId, why) => void` | `on('input:closed')` | n/a |
| `answerInput(requestId, answer)` | `(string, { value: string } | { cancel: true }) => Promise<void>` | `invoke('input:answer')` | `requestId` must be a string; the value goes to main only (spec 054) |
| `pickFolder()` | `Promise<string \| null>` | `invoke('dialog:pickFolder')` | No arguments |
| `openPath(path)` | `Promise<string>` (empty = ok, otherwise an error text) | `invoke('shell:openPath', path)` | Hand-written, see below |
| `defaultVaultPath()` | `Promise<string>` | `invoke('vault:defaultPath')` | No arguments |
| `attach.pathOf(file)` | `string` (empty when the `File` has no place on disk, such as a pasted screenshot) | `webUtils.getPathForFile`, then `send('attach:grant', path)` | Main grants the path for one read |
| `attach.pick()` | `Promise<string[]>` | `invoke('attach:pick')` | Native dialog, several files, no filter; grants the returned paths |
| `attach.inspect(path)` | `Promise<PathInfo>` | `invoke('attach:inspect', path)` | Granted paths only, see below |
| `attach.read(path)` | `Promise<PathRead>` | `invoke('attach:read', path)` | Granted paths only, see below |

The preload connects on load: `ipcRenderer.send('coordinator:connect')`, and again when main sends `coordinator:restarted`. Requests sent before the port exists are queued (`queue`); microphone audio is not.

On the renderer side `src/renderer/src/lib/coordinator.ts` wraps this: `request(req)` assigns `reqId` (counter from 1), keeps a promise per id and resolves or rejects on the matching `ResponseEnvelope`. There is no timeout and pending promises are not rejected when the coordinator restarts (read from the code; I did not run it).

## 2. IPC channels handled in main

All `ipcMain.handle` channels go through `handle()` in `src/main/index.ts`, which rejects anything that is not the top frame of Alma's own window on the page it loaded: error "Origen no autorizado" and audit `ipc.rejected` (throttled 60 s).

### Invoke channels (renderer to main)

| Channel | Payload | Returns | What it does | Notes |
|---|---|---|---|---|
| `settings:get` | none | `PublicSettings` | Settings without any key or company password | |
| `mcp:stageSecrets` | `threadId, server, values` | `void` | Holds the values typed in the password fields of a connect card in main's memory, for one apply of that server in that thread (15 minutes at most); invalid input is ignored | `StagedSecrets` (Zod) |
| `mcp:dropSecrets` | `threadId, server` | `void` | Drops what was staged (a refused card) | Strings only |
| `settings:update` | `Partial<PublicSettings>` | `PublicSettings` | Merges the patch, saves, pushes the full settings to the coordinator, applies tray, login item and voice hotkey. Native confirmation dialog first if the patch adds/changes/re-enables a stdio MCP command or moves `approvalMode` to `always-allow`; "Cancelar" throws "Cambio cancelado." and audits `settings.update` denied. Audits changed key names | Only `providers.xai.baseUrl` is honored under `providers` |
| `settings:setApiKey` | `(provider: SecretProviderId, apiKey: string)` | `PublicSettings` | Trims, seals and saves one key; audits `secret.set` / `secret.clear` | Unknown id throws "Proveedor desconocido" |
| `settings:setCompanySecret` | `(companyId: string, secret: string)` | `PublicSettings` | Saves or forgets a company mailbox password | Unknown company throws "Empresa desconocida" |
| `instagram:status` | none | `{ connected }` | Looks for the `sessionid` cookie in the `persist:instagram` partition | `src/main/instagram.ts` |
| `instagram:connect` | none | `{ connected }` | Opens Instagram's login in an app window; resolves when it closes; audits `instagram.connect` | |
| `instagram:disconnect` | none | `{ connected }` | Clears the partition storage; audits `instagram.disconnect` | |
| `dialog:pickFolder` | none | `string \| null` | Native folder picker | |
| `shell:openPath` | `path: string` | `''` or error text | Opens a folder or document with the OS. Refuses non-string, relative or missing paths («La ruta no existe.») and files with executable or script extensions ("Alma no abre programas ni scripts.", audit `shell.openPath` denied). Since spec 030 it also refuses any path inside `inbox/attachments/` (a stored attachment opens only through `attachments.open`) | |
| `vault:defaultPath` | none | `string` | `Documents\Alma\Vault` | |
| `attach:pick` | none | `string[]` | Native file dialog (several files, no type filter, title in the app language); the returned paths are granted; cancelling returns `[]` and grants nothing (spec 030) | `src/main/attach.ts` `pickPaths` |
| `attach:inspect` | `path: string` | `PathInfo` | For a granted path: `{kind:'file', name, size}`, or `{kind:'folder', name, files, skipped}` (direct regular files only; links, junctions and subfolders count as skipped, and the listed files become granted), or `{kind:'failed', reason}`. An ungranted path answers `denied` | Grants are in memory, 5 minutes, at most 1000 |
| `attach:read` | `path: string` | `PathRead` | For a granted path, once: `{ok:true, name, size, base64}` or `{ok:false, reason}` (`missing`, `is-folder`, `denied`, `busy`, `unreadable`, `too-big`). The size comes from `lstat` before reading, a link is never followed, at most 2 MiB + 1 byte is read | The grant is used up even when the read fails |
| `input:answer` | `requestId, answer: { value } | { cancel }` | `void` | A request for input answered on the desktop (spec 054): a typed value goes to the consumer's sink in main (`deliver`, `src/main/input-sinks.ts`), then main sends `input.answered` (outcome only, never the value) to the coordinator; a cancel discards the sink | `requestId` a string, `value` a string or the answer is a cancel |

### Fire-and-forget channel (renderer to main)

| Channel | Payload | What it does |
|---|---|---|
| `attach:grant` | `path: string` | If the sender is trusted: grants that path for one `attach:inspect`/`attach:read` (sent by the preload for a real dropped or pasted `File`) |
| `coordinator:connect` | none | If the sender is trusted: starts the coordinator if needed, creates a `MessageChannelMain`, sends one port to the coordinator (`{ type: 'client' }`) and the other to the window (`coordinator:port`). An untrusted sender is ignored silently, with no audit line |

### Events (main to renderer)

| Channel | Payload | When | Preload member |
|---|---|---|---|
| `coordinator:port` | `null` + a `MessagePort` | After `coordinator:connect` | `coordinator.*` (internal) |
| `coordinator:restarted` | none | The coordinator exited with a non-zero code and main restarted it | internal (preload reconnects) |
| `settings:changed` | none | Settings changed outside the window (`settings.patch` from the coordinator, `alwaysAllow`) | `settings.onChanged` |
| `ui:prefs.apply` | `{ id, patch }` | Main applies an interface-preference change an agent proposed (spec 041); the window answers with `ui:prefs.applied` `{ id, previous }` | `ui.onPrefs` |
| `app:openThread` | `threadId: string` | A notification was clicked, or the window opened with a pending greeting landing (spec 033) | `onOpenThread` |
| `app:reminder` | `{ title, body }` | A `notify` with `always` (reminders, home notices): also shown in-app because OS toasts can be dropped | `onReminder` |
| `app:shown` | `boolean` | The main window was shown or restored (`true`) or hidden or minimized (`false`); the page visibility API cannot tell because the window keeps `backgroundThrottling: false`. The robot stops drawing while hidden (060 BR-6) | `onWindowShown` |
| `input:request` | `InputRequestView` | The coordinator raised a request for input (spec 054): the window shows the card | `onInputRequest` |
| `input:closed` | `requestId, why` | The request ended (answered elsewhere, cancelled, expired): the card is removed and a staged sink is dropped | `onInputClosed` |

### Not an IPC channel but part of the surface

- `alma-vault://file/<vault-relative path>`: protocol handler that serves vault files to the editor (404 outside the active vault, for hidden segments, for symlinks that leave the vault; adds `Access-Control-Allow-Origin: *`).
- Permission handlers: only microphone (audio, never video) and clipboard write are granted to the main window. `<webview>` is refused.

## 3. Coordinator protocol: requests (renderer to coordinator)

Over the MessagePort. Envelope: `RequestEnvelope = { kind: 'request', reqId: number } & CoordinatorRequest`. The answer is `{ kind: 'response', reqId, ok: true, result }` or `{ kind: 'response', reqId, ok: false, error: string }` (the error text is `error.message`). Handler: `handle()` in `src/coordinator/index.ts`, except `home.*` which `handle()` forwards to `HomeService.handle()` in `src/coordinator/home/index.ts`. Validation: none for any row (see the table at the top).

The field `kind` is reserved by the envelope: `vault.create` therefore names its field `entry` (comment in `types.ts`).

### Conversations and runs

| Method | Payload | Result | What it does |
|---|---|---|---|
| `threads.list` | none | `ThreadSummary[]` | All conversations, newest first |
| `threads.get` | `threadId` | `Thread` | One full conversation; error «La conversación no existe.» |
| `threads.create` | `agentId, workspace` | `Thread` | New conversation; broadcasts `thread.updated` |
| `threads.update` | `threadId, title?, agentId?, workspace?` | `ThreadSummary` | Rename, change agent or folder |
| `threads.delete` | `threadId` | `null` | Aborts the run if any, deletes the file |
| `chat.send` | `threadId, text, attachments?` (stored attachment ids) | `null` (answers at once) | Starts an agent run (`startRun`); throws if one is already running or if an id is not a present file of this conversation (nothing is changed then); progress arrives as events |
| `threads.open` | `threadId` | `null` | The conversation was selected in the window: sets `lastOpenedAt` (the 30-day attachment clock) without changing `updatedAt` |
| `attachments.store` | `threadId, name, size, base64` | `StoreResult` (`{ok:true, attachment}` or `{ok:false, reason}`) | Validates with Zod and re-checks type and size on the bytes, strips picture metadata, stores under `inbox/attachments/<id>/`; refused in a company agent's conversation. Never sends anything to a provider |
| `attachments.remove` | `id` | `null` | The chip's X: deletes the stored file and its record at once |
| `attachments.preview` | `id` | `PreviewResult` | `{state:'unknown'\|'removed'}` or `{state:'present'}`; the base64 bytes and media type only for PNG, JPEG, WebP and GIF (thumbnails) |
| `attachments.open` | `id` | `{ok, message}` | Checks the id, the file and the open list, then asks main to open it (`attachment.open`); errors for unknown, removed or not-openable |
| `attachments.readers` | `threadId, images` | `ProviderId[]` | The providers that will read the attachments (the thread's provider, plus, when `images`, the provider the looks would use after the acknowledgement gate: the see provider chosen in «Imágenes», or the agent chain's provider; decided from settings alone, with no listing call), for the notice |
| `chat.stop` | `threadId` | `null` | Aborts the run |
| `runs.active` | none | `string[]` | Thread ids with a run in progress |
| `approval.respond` | `approvalId, decision: 'allow' \| 'deny' \| 'always'` | `null` | Answers a pending approval (`ApprovalBroker.respond`); `always` also adds to `alwaysAllowTools` through main |
| `approval.pending` | none | `PendingApproval[]` | Approvals still waiting (to rebuild the UI after a reconnect) |
| `files.image` | `threadId, path` | data URL | A workspace image for previews, confined to the thread's workspace |

### Models, MCP, images

| Method | Payload | Result | What it does |
|---|---|---|---|
| `models.list` | `provider: ProviderId` | `string[]` sorted | Lists the provider's models with its key (`getProvider(...).listModels()`) |
| `images.models` | `provider?: ImageProviderId` | models list | `listImageModels` in `src/coordinator/images.ts`; returns only the ids that can create (`createCandidates`: classified, `video` and `edit` ids left out, alphabetical), and a listing error is raised, not swallowed. The see group in «Imágenes» uses `models.list` filtered in the renderer by `seeCandidates`, so no message was added for it |
| `mcp.status` | none | `McpServerStatus[]` | State of each MCP server |
| `mcp.reconnect` | none | `McpServerStatus[]` | Forces a re-sync of every server |
| `mcp.login` | `name` | `McpServerStatus[]` | Starts the browser login of one remote server (spec 051); resolves when it ends. The only way a login starts besides an allowed `connect_mcp` card |
| `mcp.logout` | `name` | `McpServerStatus[]` | Revokes best effort, deletes the tokens, keeps the registration |
| `mcp.cancelLogin` | `name` | `McpServerStatus[]` | Ends a login waiting for the browser |
| `email.test` | none | result of `testEmail` | Logs in to IMAP and SMTP without reading or sending |

### Routines

| Method | Payload | Result | What it does |
|---|---|---|---|
| `routines.state` | none | `Record<id, RoutineState>` | Run history snapshot |
| `routines.runNow` | `routineId` | thread id or `null` | Runs a task now; a reminder only notifies and is not "used up"; unknown id throws «La rutina no existe.» |

### Vault and knowledge

Paths are vault-relative; `activeVault()` throws «No hay un vault abierto.» when none is open.

| Method | Payload | Result | What it does |
|---|---|---|---|
| `vault.tree` | none | `VaultEntry[]` | Files and folders (empty list with no vault) |
| `vault.read` | `path` | file content | |
| `vault.write` | `path, content` | | Writes a note |
| `vault.create` | `path, entry: 'file' \| 'folder'` | | |
| `vault.rename` | `from, to` | | |
| `vault.delete` | `path` | | Moves to the recycle bin through the `trash` host request |
| `vault.search` | `query, limit?` | `SearchHit[]` | Hybrid BM25 + vector search |
| `vault.init` | `path` | `null` | Creates the folder and a `Bienvenida.md` if it is empty (works with no active vault) |
| `knowledge.status` | none | `KnowledgeStatus \| null` | Index and embedding model state |
| `knowledge.overview` | none | `KnowledgeOverview` | Lines of `Alma/Recuerdos.md` and notes in `Alma/Conocimientos` |
| `knowledge.forget` | `text` | | Removes matching memories |

### Channels, voice, privacy

| Method | Payload | Result | What it does |
|---|---|---|---|
| `telegram.status` | none | `TelegramStatus` | |
| `whatsapp.status` | none | `WhatsAppStatus` | |
| `whatsapp.logout` | none | `null` | Unlinks and deletes `whatsapp-auth/`; a new QR appears if still enabled |
| `voice.status` | none | `VoiceStatus` | |
| `voice.trigger` | none | `null` | Start listening now (hotkey or button); while speaking, stop |
| `voice.played` | none | `null` | The window finished playing what Alma said |
| `voice.enroll` | `samples: ArrayBuffer[]` (mono 16 kHz Int16 PCM) | `{ consistency }` | Learns the voice print |
| `voice.profile` | none | `{ enrolled, enrolledAt? }` | |
| `voice.forgetProfile` | none | `null` | Deletes `voice-profile.json` |
| `voice.testSpeaker` | `sample: ArrayBuffer` | similarity 0 to 1 | Tunes the threshold |
| `voice.say` | `text` | `null` | Speaks a text |
| `voice.elevenVoices` | none | `{ id, name, preview, labels }[]` | ElevenLabs voices (needs the key) |
| `privacy.export` | `targetDir` | path of the new folder | Copies personal data, plus the dream journal folder and the memory file of the active vault under `vault/` (spec 033); audits `privacy.export` |
| `privacy.erase` | none | `null` | Deletes conversations, `inbox/`, the voice print, `presence.json`, `dream-state.json` (spec 033) `initiative-state.json` and `followups.json` (spec 035); audits `privacy.erase` |
| `search.test` | `provider` (`tavily`, `exa` or `brave`) | `SearchTestResult` (`ok`, and `kind` when it failed: `rejected`, `quota`, `server`, `timeout`, `offline`, `malformed`, `blocked`) | «Probar» in the web search card (spec 044): one query through the key already saved (the page never sends a key). A pass lifts a rejection, a 401 or 403 records it. No key saved answers `{ ok: false }` with no request. Never carries the key or a response body |
| `dream.status` | none | `DreamStatusView \| null` (`null` before `init`) | The dream card's state (spec 033): `enabled`, `choice` (`{ provider, model }` the dream would use now, `null` without a key), `last` (`at`, `costUsd`, `outcome`: `ok`, `capped`, `skipped`), `failure` (`at`, `reason`: `no-key`, `no-vault`, `read-only`, `offline`, `provider`, `interrupted`), `running`. Ids, dates and amounts, no text |
| `initiative.status` | none | `InitiativeStatusView \| null` (`null` before `init`) | The initiatives card's state (spec 035): `enabled`, `choice` (the heartbeat's `{ provider, model }`, `null` without a key), `heartbeat` (silent passes, spend today, why it is blocked), `counts` per channel today, `budget`, `allowance` (`used`, `limit`), `silenced` categories, `pausedChannels`. Identifiers and numbers, no text |
| `initiative.feedback` | `id`, `answer` (`useful`, `notNow`, `never`) | `null` | The footer's three answers (AC-4.1): recorded for the initiative's category; only the first answer to an initiative counts; also marks the message `answered` |
| `initiative.reenable` | `category` | `null` | «Volver a activar» on a silenced topic (AC-4.5): the "not now" streak goes back to 0 |
| `initiative.typing` | none | `null` | The composer says it is being typed in (no text, at most every 15 s): the desktop counts as busy for 2 minutes (AC-3.4) |
| `followup.list` | none | `FollowupView[]` | What Alma is following up on (spec 035 AC-8.9): id, kind, target, what (in the app language), cadence, end time, last check, cost so far. The settings list |
| `followup.cancel` | `id` | `boolean` | Cancels one follow-up; one in the middle of a check ends with no message. `false` when there is no such id |

### Companies

All take `companyId`; an unknown company throws from `companies.company(...)`.

| Method | Extra payload | Result | What it does |
|---|---|---|---|
| `company.snapshot` | none | `CompanySnapshot` | Tasks, meetings, activity, spend, who is working |
| `company.task.create` | `title, description, assignee` | task | Creates it as the user |
| `company.task.comment` | `taskId, text` | `null` | |
| `company.task.review` | `taskId, approve, comment?` | | Approve, or send back with a comment |
| `company.task.move` | `taskId, status: TaskStatus` | `null` | |
| `company.task.delete` | `taskId` | `null` | |
| `company.task.clear` | `status` | `number` (tasks deleted) | Spec 078: empties one board column |
| `company.meeting.create` | `topic, agenda[], participants[], chair, at, prepHours` | meeting | |
| `company.meeting.start` / `say` / `end` / `cancel` | `meetingId` (+ `text` for `say`) | `null` | Meeting control |
| `company.simulation.list` | none | `Simulation[]` | Newest first; a run cut by closing Alma reads as interrupted (spec 076) |
| `company.simulation.models` | — (no `companyId`) | `{ provider, model }[]` | Economy models with a key, cheapest first |
| `company.simulation.propose` | none | `IdeaProposal[]` (3) | The head proposes three products to simulate (one run, its spend goes to the company month; spec 076 US-5) |
| `company.simulation.notes` | none | `string[]` | Markdown paths of the company vault, for the background |
| `company.simulation.start` | `idea, notes[], settings, model?` | `Simulation` | Checks the idea and the model, then runs in the background |
| `company.simulation.fact` | `simulationId, text` | `null` | A new fact, from the next round |
| `company.simulation.stop` / `delete` | `simulationId` | `null` | Stop writes the report; delete keeps the note |
| `company.simulation.meeting` | `simulationId` | `string` (meeting id) | The whole company meets at once about a finished run; the minutes add the adjusted idea (spec 076 US-6) |
| `company.whatsapp.status` | none | `WhatsAppStatus` | `{ state: 'off' }` if no session exists |
| `company.whatsapp.logout` | none | `null` | |

### Home (Casa)

Handler: `src/coordinator/home/index.ts`.

| Method | Payload | Result | What it does |
|---|---|---|---|
| `home.status` | none | `HomeEngineStatus` | |
| `home.install` / `home.start` | none | `null` at once | Runs in the background; progress arrives as `home.engine` events |
| `home.stop` / `home.uninstall` | none | `null` | |
| `home.connectExternal` | `url, token` | `null` | Checks `http(s)://`, verifies against `/api/config`, stores sealed |
| `home.advanced` | none | login of the managed Home Assistant | For the "avanzado" button |
| `home.snapshot` | none | `HomeSnapshot` | Empty one while the engine is not ready |
| `home.control` | `entityId, service, data?` | `null` | Calls a Home Assistant service |
| `home.thing.update` / `home.thing.remove` | `id`, `name?`, `areaId?` | | Rename or move / remove a device |
| `home.thing.address.info` | `id` | `{ available, current }` | Whether an ONVIF device of the managed house can change its address, and the address stored now (072) |
| `home.thing.address` | `id`, `address` | `{ name, old, address }` | Changes only that device's address; restarts the managed house for about a minute (072 BR-7) |
| `home.cameras.find` | — | `FoundCamera[]` | Where every ONVIF camera of the managed house is now, found by MAC on the PC's network; writes nothing (080) |
| `home.cameras.move` | `cameras: { deviceId, address }[]` | `{ moved, back }` | Moves those cameras in one restart; the ones that do not answer get their old address back (080 BR-7) |
| `home.integrations` / `home.entries` | none | lists | Available integrations / configured entries |
| `home.flow.start` / `step` / `abort` | `domain` / `flowId, data?, menu?` / `flowId` | `FlowStep` / `null` | Add-a-device config flow |
| `home.entry.remove` | `entryId` | `null` | |
| `home.plan.get` / `set` / `fromDrawing` | none / `plan` / `path, floorId?` | `HomePlan` | Floor plan; `fromDrawing` builds rooms from an Excalidraw file in the vault |
| `home.camera.snapshot` | `entityId` | JPEG data URL | |
| `home.rules` | none | `HomeRulesView` | |
| `home.rule.toggle` / `home.rule.delete` | `kind, id, enabled?` | `null` | `kind`: `ha`, `judgment` (and `watch` for delete) |

### Calendars (spec 050)

| method | payload | answer |
|---|---|---|
| `calendar.list` | none | `CalendarView[]` (no address) |
| `calendar.add` | `address`, optional `label` | `{ ok: true, id, sessionOnly? }` or `{ ok: false, error }` |
| `calendar.update` | `id`, optional `label`, `color`, `enabled` | `{ ok: true }` or `{ ok: false, error }` |
| `calendar.replaceAddress` | `id`, `address` | same as add |
| `calendar.remove` | `id` | null |
| `calendar.setSource` | `on` | null |
| `calendar.google.saveClient` | `clientId`, `clientSecret` (typed once, never returned) | `{ ok: true, sessionOnly? }` or `{ ok: false, error }` |
| `calendar.google.connect` / `reconnect` | `access` (`read` or `edit`); reconnect also `account` | `{ ok: true, account, calendars, sessionOnly? }` or `{ ok: false, error }` |
| `calendar.google.choose` | `account`, `picks` | `{ ok: true }` or `{ ok: false, error }` |
| `calendar.google.refreshList` / `disconnect` | `account` | the list / `{ ok, revoked }` |
| `calendar.google.cancel` | none | null |

Event `calendar.needsReconnect` (`address`): once per account until reconnect or removal.

The address goes from the window to the coordinator once, when typed. Host request `credential.persistent` tells whether the sealed store writes to disk.

### Audio stream

| Message | Payload | Direction | What it does |
|---|---|---|---|
| `AudioEnvelope` `{ kind: 'audio', pcm }` | 80 ms of mono 16 kHz Int16 PCM | renderer to coordinator | `VoiceAssistant.audio(pcm)`. No response. Handled before the request check in `attachClient` |

## 4. Coordinator protocol: events (coordinator to renderer)

`EventEnvelope = { kind: 'event', event: LiveEvent }`, sent by `broadcast()` to every connected port; the same events reach in-process listeners (`onEvent` taps: Telegram, WhatsApp, voice). `scope` is `{ threadId, subagentId? }`. All unvalidated.

| `type` | Payload | Emitted by | Meaning |
|---|---|---|---|
| `run.started` | `threadId` | `src/coordinator/index.ts` | A run began |
| `run.finished` | `threadId, error?` | `index.ts` | A run ended (no `error` when cancelled) |
| `stream.text` / `stream.thinking` | `scope, text` | `agent.ts` | Streaming deltas |
| `stream.tool` | `scope, id, name` | `agent.ts` | The model started a tool call |
| `message` | `scope, message: ChatMessage` | `agent.ts`, `index.ts` | A finished message |
| `tool.state` | `threadId, toolUseId, state: ToolState` | `agent.ts` | Tool progress: `pending-approval`, `reviewing`, `running`, `done`, `denied`, `error` |
| `subagent.started` | `threadId, run: SubagentRun` | `agent.ts` | A delegated run began |
| `subagent.finished` | `threadId, subagentId, status` | `agent.ts` | It ended |
| `approval.request` | `approval: PendingApproval` | `approval.ts` | Asks the person; also triggers a desktop notification |
| `approval.resolved` | `approvalId` | `approval.ts` | Closed (answered, aborted, or `expired: true` when an unattended approval waited 24 hours, spec 035) |
| `thread.updated` | `summary: ThreadSummary` | `index.ts` | Title, agent or time changed, or created |
| `mcp.status` | `servers: McpServerStatus[]` | `index.ts` (from `McpManager`) | |
| `routines.state` | `state` | `index.ts` (from `RoutineRunner`) | |
| `vault.changed` | none | `index.ts` | Files in the active vault changed (editor, tool, or another app) |
| `knowledge.status` | `status: KnowledgeStatus \| null` | `index.ts` | Index progress; `null` with no vault |
| `telegram.status` | `status: TelegramStatus` | `index.ts` | |
| `whatsapp.status` | `status: WhatsAppStatus` | `index.ts` | QR data URL while linking |
| `company.whatsapp` | `companyId, status` | `index.ts` | |
| `company.changed` | `companyId` | `company/engine.ts` | The window reloads the snapshot |
| `company.simulation` | `companyId, simulation` | `company/simulation.ts` via `index.ts` | The Simulations tab replaces that run whole (spec 076) |
| `voice.status` | `status: VoiceStatus` | `voice/assistant.ts` | |
| `voice.play` | `playback: VoicePlayback, last` | `voice/assistant.ts` | Audio for the window to play (`pcm`, `encoded` or `system`); on `last` the window answers `voice.played` |
| `voice.stop` | none | `voice/assistant.ts` | Stop playing now (barge-in) |
| `home.engine` | `status` | `home/index.ts` | Engine install and start progress |
| `home.snapshot` | `snapshot` | `home/index.ts` | Devices state |
| `home.plan` | `plan` | `home/index.ts` | Floor plan changed |
| `home.rules` | `rules: HomeRulesView` | `home/index.ts` | |
| `home.flow` | `step: FlowStep` | `home/index.ts` | A step of adding a device needs the window (QR, external page) |
| `dream.status` | `status: DreamStatusView` | `dream/service.ts` (through `index.ts`) | The dream's state changed: a dream started or ended, a failure, the switch, a saved state (spec 033) |
| `initiative.status` | `status: InitiativeStatusView` | `initiative/service.ts` (through `index.ts`) | The engine's counts, silenced topics or paused channels changed (spec 035) |
| `followup.list` | `items: FollowupView[]` | `followup/service.ts` (through `index.ts`) | A follow-up was created, cancelled or ended (spec 035) |

## 5. Main and coordinator

Over the utility process `parentPort`. Types in `src/shared/types.ts`. Unvalidated.

### Main to coordinator (`ParentToCoordinator`)

| `type` | Payload | Sent when | Coordinator does |
|---|---|---|---|
| `init` | `dataDir, settings, packaged, defaultVaultPath` | Right after fork | Stores settings; opens audit, thread store, routines, vault, Telegram, voice, WhatsApp, companies, home; applies retention |
| `settings` | `settings` (full, decrypted) | After every save | Replaces settings; re-syncs retention, MCP, vault, Telegram, voice, WhatsApp, company channels, home |
| `client` | a `MessagePort` | When a window connects | `attachClient(port)`: starts listening for requests and audio |
| `host.result` | `reqId, ok, message` | Answer to a host request | Resolves the waiting promise |
| `home.connect` | `reqId, url, token` | `settings.apply` applied a Home Assistant token the person typed on a settings card (spec 041 AC-4.3) | Runs the same `home.connectExternal` as the Home settings button and answers `home.connected` |
| `voice.trigger` | none | The global hotkey was pressed | `voice.trigger()` |
| `activity` | `locked: boolean`, `idleSec: number` (spec 035 T58) | The once-a-minute idle poll that main already runs | Kept in coordinator memory with its arrival time, never stored; ignored while initiatives are off; read as `away` (locked or idle over 10 minutes; stale after 3 minutes) that holds back only the desktop delivery |
| `presence` | `event`: `{ kind: 'unlock' \| 'resume' \| 'idle-return', absenceMs: number \| null }`, `{ kind: 'start' }` or `{ kind: 'active' }` (spec 034) | Windows reported `unlock-screen` or `resume`; the once-a-minute idle poll saw a return after a period without input (`idle-return`) or input in the last minute (`active`); `start` once per app process, right after the first `init` | `presence?.receive(event)`: validated with Zod (a malformed one is dropped and logged without its payload), then the once-a-day rule. Dropped when there is no coordinator or it has not had `init` yet; main never queues or replays it |
| `landing.used` | `threadId` | The window opened on the greeting conversation it was told to land in (spec 033 BR-29) | `dream.landingUsed(threadId)`: the desktop landing is consumed; later openings behave as today |
| `input.answered` | `requestId, outcome: 'given' | 'cancelled'` | A request for input was answered on the desktop (spec 054); never carries the value | `InputBroker.answerFromDesktop`: closes it and the Telegram message |

### Coordinator to main (`CoordinatorToParent`)

| `type` | Payload | Main does |
|---|---|---|
| `alwaysAllow` | `toolName` | If not listed, appends to `alwaysAllowTools`, audits `always-allow.add`, pushes settings, sends `settings:changed` |
| `settings.patch` | `patch: Partial<Omit<Settings, 'providers'>>` | `settings.update(patch)` with no confirmation dialog, pushes back, sends `settings:changed`. Used for routines, bound Telegram chat, channel thread ids |
| `notify` | `title, body, threadId?, always?` | System notification when the window is not focused (always with `always`; then also `app:reminder` and a taskbar flash). Click shows the window and sends `app:openThread` |
| `host.request` | `reqId, request: HostRequest` | See below; answers with `host.result` |
| `home.connected` | `reqId, ok` | The answer to `home.connect`: whether the engine connected, never its error text (it can hold the address) | Resolves the waiting `settings.apply`, which replies `;home:connected` or `;home:failed` |
| `landing` | `threadId` | Keeps it as the pending landing (spec 033 BR-29). At the window's next opening (shown from hidden, minimized or not yet created, the first show at start included; `show` and `restore` events) or a click on the greeting's notification, sends `app:openThread` and posts `landing.used`. A window already visible keeps it for its next opening. Posted when the greeting is delivered and again after `init` while the state still holds a desktop landing |
| `input.request` | `request: InputRequestView` | Forwards it to the window as `input:request` (spec 054) |
| `input.closed` | `requestId, why` | Drops the staged sink unless it was given, and forwards `input:closed` to the window |

### Phone API: the greeting landing (spec 033)

The phone's `GET /api/status` answer (`StatusView`, `src/shared/remote/wire.ts`) has an optional `landing: string`: the id of the morning greeting's conversation, sent once per paired device after delivery (`DreamService.phoneLanding`, injected into the remote channel as `landing(deviceId)`). The first status call after delivery consumes it whatever the scopes; it is included only when the History scope is on, so with History off that opening is the landing and the app opens as today. The phone app opens that conversation's screen once. The greeting push carries no text: an `aes128gcm` body whose plaintext is the fixed code `g`, which the service worker maps to `remote.pwa.push.greeting`.

### Host requests (`HostRequest`, coordinator to main)

The coordinator wraps these in `host.request(...)` (`Host` in `src/coordinator/tools/types.ts`), which allocates `reqId` and waits for `host.result`. There is no timeout. Handler: `handleHostRequest()` in `src/main/index.ts`.

| `action` | Payload | Caller | Main does | Check in main |
|---|---|---|---|---|
| `instagram.publish` | `imagePath, caption, testMode` | `instagram_publish` tool (`tools/media.ts`) | Drives the Instagram web page in the app browser (`publishToInstagram`); audits `instagram.publish` | none beyond the coordinator's own checks |
| `image.render` | `svg, width, height, outPath` | `compose_image` tool (`tools/media.ts`) | Rasterizes the SVG to PNG (`renderSvgToPng`, `src/main/render.ts`) | none: trusts that `outPath` is inside the workspace |
| `trash` | `path` | Vault delete (`src/coordinator/index.ts`, for the active vault and company vaults) | Moves to the recycle bin; audits `vault.trash` | Refuses a path outside the active vault or the vault root ("Ruta fuera del vault.") |
| `secret.seal` | `text` | Home engine (`home/index.ts`) | `encrypt(text)` with `safeStorage` (empty string without a secure store, unless plaintext is allowed) | none |
| `secret.open` | `text` | Home engine | `decrypt(text)` | none |
| `settings.apply` | `patch: { mcpServers }`, `origin: { tool, threadId }` | `connect_mcp` tool (`tools/mcp-connect.ts`, spec 052) | Validates the patch again (`decideAgentChange`), adds the values typed on the card (`fillSecrets`), runs the same guard as `settings:update` with actor `agent` plus a native dialog for a remote address; replies `applied` (or `applied:<empty slot names>`), `cancelled`, `invalid` or `noWindow` | Only `mcpServers` entries; never `remote`; merged over the current servers, so it cannot remove one |
| `settings.apply` (spec 041) | `changes: { changes: { setting, value?, remove? }[] }`, `origin: { tool, threadId }` | `update_settings` tool (`tools/settings.ts`) | Takes the values typed in the card's password fields from the stage, validates again against the settings of that moment (`decideSettingsChange`), opens one native dialog for each change that widens what agents may do (`settingsOwedLines`), applies with `updateSettings(…, 'agent')` (which asks the program, remote-address and always-allow dialogs itself) and stores each typed secret with `setApiKey`; replies the fixed words of `settingsReply` (`applied`, `applied:<empty slot names>`, with `;home:connected` or `;home:failed` after a typed Home Assistant token), `cancelled`, `invalid` or `noWindow`. Spec 041 additions (2026-12-03): the xAI base URL goes through the public-shaped `providers` patch, mail edits go through `saveMailAccount`, `setMailDefault` and `setMailPassword`, and the token is sent to the coordinator with `home.connect` (below). The stage `mcp:stageSecrets` under `<threadId>\|settings` accepts the slot names `homeToken` and `email:<accountId>` | Never `remote`, companies, routines, vaults, the stored mail passwords or adding or removing a mail account; never an interface preference; a secret carries no value |
| `ui.prefs` (spec 041) | `patch: { sounds?, music?, volume?, motion?, theme? }` | `update_settings` tool | Sends `ui:prefs.apply` to the window and waits up to 3 seconds for `ui:prefs.applied`; replies the previous values as JSON, or `noWindow` | Zod `UiPrefsPatchSchema` (volume 0 to 100 in steps of 5) |
| `attachment.open` | `path` | `attachments.open` (`attachments/service.ts`) | Opens a stored chat attachment with the system app; audits `attachment.open` | Re-checks that the real path (links resolved) is `inbox/attachments/<id>/<name>` and that the extension is on the open list; the coordinator checked the same |
| `oauth.listen` | `loginId, port: 'any' \| number` | OAuth login (`mcp-oauth.ts`, spec 051) | Binds the loopback listener on `127.0.0.1`; replies JSON `{ redirectUrl }` or `{ reason: 'port-busy' }` | none |
| `oauth.authorize` | `loginId, url, state, serverUrl` | OAuth login | Re-checks the address (`isAllowedOAuthUrl`), opens the system browser, waits for one valid callback or 5 minutes; replies `{ code }` or `{ reason: denied \| timed-out \| cancelled \| browser-failed \| bad-url }` | the address guard |
| `oauth.cancel` | `loginId` | OAuth login | Closes that listener and ends a waiting `oauth.authorize` as `cancelled` | none |
| `credential.get` / `credential.set` / `credential.delete` | `slot` (and `value`) | OAuth login, token refresh | Reads, seals and writes, or deletes one slot of `oauth-credentials.json`; `get` replies the opened JSON text in `message` | none |
| `credential.deleteWhere` | `prefix` | `McpManager.sync` | Deletes every slot that starts with the prefix (`mcp:<name>@`) | none |
| `input.supply` (spec 054) | `requestId, value` | `InputBroker` (a secret typed on Telegram, or the option of a choice) | Gives the value once to the sink the consumer registered (`deliver`); `ok` says whether the sink accepted it | none; the value is never logged, and an error from the sink is not returned |
| `youtube.open` (spec 046) | `url` | `play_on_youtube` fallback (`tools/youtube.ts`) | Opens the address in the default browser (`openYoutube`); audits `youtube.open` | Only exactly `https://www.youtube.com/results?search_query=<encoded words>` (`isYoutubeSearchUrl`) |
| `youtube.play` (spec 046) | `query, run: BrowserRun` | `play_on_youtube` (`tools/youtube.ts`) | Runs the fixed flow in Alma's browser (`playOnYoutube`, `src/main/browser/youtube-play.ts`); reply `message` is the JSON `{ ok, playing, title? } \| { ok: false, reason }`; audits `youtube.play` | Zod again on the words and the run; only the search and watch address forms are loaded; never presses «Skip ads» |
| `youtube.play.cancel` (spec 046) | none | `play_on_youtube` when the run is aborted | Aborts the flow that runs now | none |
| `spotify.launch` (spec 046) | none | `spotify_play` with no active device (`spotify/port.ts`) | Hands the constant `spotify:` to the system (`launchSpotify`); audits `spotify.launch` | none needed: no payload |
| `spotify.state` (spec 046) | none | `spotify_play`, `install_spotify` | Read-only check; `message` is the JSON `{ install: 'installed' \| 'not-installed' \| 'unknown', winget }` (`readInstallState`) | none needed: no payload |
| `spotify.install` (spec 046) | none | `install_spotify` after its card was allowed | Runs `winget` with `SPOTIFY_INSTALL_ARGS` (`installSpotify`, no shell, 5-minute kill, one at a time); `message` is empty on success or a reason code (`offline`, `not-found`, `blocked`, `cancelled`, `timeout`, `other`); audits `spotify.install` | none beyond the coordinator's approval: no payload |
| `spotify.install.cancel` (spec 046) | none | `install_spotify` when the run is aborted | Aborts the winget process that runs now | none |

Reply: `{ ok: boolean, message: string }`; for `secret.*` the result text is in `message`, so an error text and a secret travel in the same field.

## Known limits

- No schema validation on any IPC, request, parent or host message, although `docs/architecture.md` describes validation at the border. `settings:update` accepts any key and shape.
- An unknown request method answers success with no result (outside `home.*`).
- `coordinator:connect` rejects untrusted senders silently, with no audit.
- `settings.patch` from the coordinator bypasses the native confirmation, so a patch with an MCP command or `approvalMode` would not ask. The coordinator today sends only routines and channel bindings (read from the code; the type allows more).
- No timeout on renderer requests or on host requests.
- Text inputs in Mail and Voice call `settings:update` on every keystroke.

See also: [settings.md](settings.md), [data.md](data.md), [docs/modules/settings.md](../modules/settings.md), [docs/modules/approvals.md](../modules/approvals.md), [docs/modules/voice.md](../modules/voice.md), [docs/modules/home.md](../modules/home.md), [docs/modules/companies.md](../modules/companies.md), [docs/modules/vault-and-knowledge.md](../modules/vault-and-knowledge.md).

Written by hand from the code; when you add a row, verify the name in the code

Browser (spec 036): `HostRequest` gains `browser.open`, `browser.read`, `browser.find`, `browser.look`, `browser.scroll` and `browser.close` (each with a `BrowserRun`; the reply `message` is the JSON of `browserReply`, validated in the coordinator), and `ParentToCoordinator` gains `run.stop` (Stop pressed in the browser window). The window's bar has its own channels, `browserbar:state` (invoke and push), `browserbar:stop` and `browserbar:answer`, each checked against the bar's own `webContents`; the main window's `isTrusted` does not apply to them.

### Spec 043

Requests: `contacts.inbox` (returns the entries), `contacts.inbox.clear`, `contacts.bindCode` (returns `{ code, expiresAt }`, shown once). Event: `contacts.inbox` (the whole view).

### Spec 056

Requests: `skills.list` (the entries of the skills folder), `prompt.preview` (`{ agentId, channel? }`, the sections of the prompt), `chat.send` takes an optional `skill` (a name the window chose with `/name`). Host request: `skills.apply` (a `SkillChange` from a skill tool; main shows the card result, writes and audits). `init` carries `catalog` (the bundled entries). Window channels (`window.desktop`): `skills:set-enabled`, `skills:review`, `skills:confirm-import`, `skills:discard-review`, `skills:restore-starters`, `skills:restore-original`, `skills:show-new-version`, `skills:delete`; `catalog:list` (the window sends the live MCP statuses), `catalog:switch-on`, `catalog:switch-off`, `catalog:remove`.

Part B adds the requests `contacts.invite` (`{ name }`, returns the code once), `contacts.inbox.promote` and `contacts.inbox.block` (`{ id }`), `contacts.requests` and `contacts.request.answer` (`{ id, answer }`), and the event `contacts.requests` (the whole list).

### Spec 057 (recommended tasks)

Requests: `recommendation.list` (answers the panel view), `recommendation.do` (`{ id }`), `recommendation.stop`, `recommendation.markDone`, `recommendation.answer` (`{ id, answer: 'dismiss' | 'notNow' | 'never' }`) and `recommendation.open` (`{ threadId | null }`, the conversation on screen). Live event: `recommendation.panel` (`{ view }`). Host request: `browser.approval` (`{ threadId, pending }`) pauses a Do run's browser idle timer.
