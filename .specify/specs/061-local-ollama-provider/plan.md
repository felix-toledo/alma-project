# 061 — Plan

<!-- Written on 2026-12-20, once spec.md became `ready` (no open question). Contracts and signatures, never logic. The facts that the spec left to "verify in the plan" were read from the publisher's repository docs and from the release v0.40.25 (listed assets, the signature of `ollama.exe`, the zip's central directory); what could not be run is named in section 9 and has a task marked [manual] or live. -->

## 1. Approach
Copy the shape of the managed Home Assistant engine (spec 013, `coordinator/home/engine.ts`): a class in the coordinator that owns one downloaded program, a status that is pushed to the window as an event, `exclusive` heavy operations, an abortable install, and a card that talks to it through `request({ method })`. Differences, each forced by the spec: the program is one signed `.exe` run directly (no WSL); the archive is 1.8 GB so the download streams to a file with an incremental SHA-256 instead of `arrayBuffer()`; there is a native confirmation before the download (BR-2), asked through a new narrow host action that `main` re-validates; the server is started on demand, hash-checked at every start, stopped on idle and on quit, and never restarted after a crash (BR-13).

The provider is a thin **decorator** over the existing OpenAI-compatible client (`XaiProvider`, BR-6): the decorator starts the server, checks the model, decides tool support from `/api/show`, strips the tools when the model cannot use them, and adds a one-line notice; the agent loop gets one generic new field (`TurnResult.notice`) and no Ollama code (AC-4.2). The text of `TurnResult.notice` is already translated, like `ChatMessage.notice` today.

Alternatives rejected: `OllamaSetup.exe` and bundling (spec Q1, ADR 0032); a model-driven install tool (spec BR-9); starting the server from `main` (the coordinator already owns long-running engines and their status events); a second OpenAI client class (the flavor mechanism of `xai.ts` already covers DeepSeek, Vercel and Meta); a JSON catalog file for three curated models (ADR 0029 is for a long list; here a typed constant in `shared` is enough, and still "data shipped with each release").

Decisions the plan takes. None is a business rule the spec leaves open; each is a reading or an implementation choice, listed so a human can glance at them (the first four touch security or a spec sentence, so they are also in the final report):

- **D1 Environment of the server.** Alma builds the environment from nothing (`shared/ollama/env.ts`), never from `process.env`, so a person's own `OLLAMA_HOST`, `OLLAMA_MODELS`, `OLLAMA_ORIGINS` or cloud settings never reach Alma's copy, and Alma's copy never reads or writes the person's `~/.ollama` (spec Q7, AC-2.5). It sets `OLLAMA_HOST=127.0.0.1:21434`, `OLLAMA_MODELS=<data>/ollama/models`, `OLLAMA_NO_CLOUD=1`, `OLLAMA_CONTEXT_LENGTH=<BR-16>`, plus `USERPROFILE` and `HOME` pointing at `<data>/ollama/home` and the few Windows variables the program needs (`SystemRoot`, `TEMP`, `TMP`, `PATH` of System32 only). `OLLAMA_ORIGINS` is not set (defaults only). `OLLAMA_KEEP_ALIVE` is not set: the spec has no rule for it, the program's own default (5 minutes) applies, and the idle stop of 10 minutes (AC-2.7) is separate. Whether `USERPROFILE` is what the program uses for its home on Windows is a live check (T47).
- **D2 What the start re-hashes.** AC-2.8 says "its hash". The plan reads "the program" as `ollama.exe` (44 MB, hashed in well under a second). The 80 files of `lib/ollama/` (2.44 GB in total) are covered by the archive hash at install only. Residual risk in `docs/security/RISKS.md`. If the owner wants every file re-hashed at each start, it is a bounded change (a per-file manifest pinned with the version).
- **D3 An installed version other than the pinned one cannot start.** Literal reading of AC-2.8 (hash against the pinned value) plus AC-1.9 (the card offers an update): the running Alma knows only the pinned hashes of its own version. The card shows "update" and start is refused with a plain message that points to it; an agent run fails like "not installed" (AC-4.3). Nothing is downloaded by the run.
- **D4 Update that is cancelled or fails.** AC-1.6 says "returns to not installed", true only for a first install. An update unzips into `program.new` and swaps at the end, so cancelling or failing leaves the old program and the state `stopped` with the update still offered; a first install returns to `not installed`.
- **D5 One pull at a time.** The spec describes "a model being pulled" (AC-3.2); the card draws one bar. A second pull is refused while one runs (the button is disabled). Not a rule about the person's data.
- **D6 What counts as activity for the idle stop** (AC-2.7): every call Alma itself makes to the server except the card's status reads, plus runs and pulls in progress. A request made by another program of the person's user is not observable by Alma and does not extend the idle time (listed in `RISKS.md`).
- **D7 Free-space check for a typed model name** (AC-1.8). The server does not report a model's size before it downloads. A curated model carries its size in the bundled data, so its check is up front; for a typed name the check runs on the first progress lines (each layer announces its `total`) and the pull is cancelled at the first violation, keeping the partial per AC-3.3. This can start writing before it refuses; if the owner wants "nothing written ever" for typed names, the only source is the registry manifest, which is a second call to a second host. Flagged.
- **D8 No graphics-card warning** (spec table, decided there by the plan: section 9, F8).
- **D9 Two provider id types.** `ProviderId` gains `'ollama'`; `CloudProviderId = Exclude<ProviderId, 'ollama'>` is used by everything that needs a key or that AC-4.9 excludes (auto-review, vision, onboarding, dream, heartbeat, recommended tasks, contacts, `SecretProviderId`, `Settings.providers`). The compiler then enforces AC-4.9; a test pins the lists as well.
- **D10 Orphan server.** The coordinator is ended by `utilityProcess.kill()` on quit, which on Windows does not run its `SIGTERM` handler, so the coordinator's own `stop()` cannot be relied on for AC-2.4. `main` stops the server itself: at `before-quit` and at launch it reads `<data>/ollama/server.json` (pid, executable path), checks that the process with that pid is the Alma-owned executable, and ends its tree. Best effort: a hard kill of Alma (Task Manager) is covered at the next launch, not instantly.
- **D11 `ModelPicker` and the "no key" banner of `App.tsx`** are not in the spec and are left as they are (a person with only Ollama still sees the banner; flagged to the owner in the final report as a possible follow-up).

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | new `shared/ollama/constants.ts`, `artifact.ts`, `env.ts`, `requirements.ts`, `status.ts`, `progress.ts`, `capability.ts`, `model-name.ts`, `models.ts`, `context.ts`, `idle.ts`, `reap.ts`, `view.ts`, `copy-guard.ts`, `types.ts`; new `shared/i18n/{en,es}/ollama.ts` (registered in `en.ts` / `es.ts`); changed `shared/types.ts` (`ProviderId`, `CloudProviderId`, `Settings.ollama`, `PublicSettings`, `CoordinatorRequest` and event unions, `HostRequest` `ollama.confirm`), `shared/defaults.ts` (`PROVIDER_NAMES`, `ollama` default), `shared/company.ts` (`PRICES.ollama`), `shared/settings-registry.ts` (`ollama: 'excluded'`, agent provider enum gets `ollama`, other provider enums stay), `shared/i18n/{en,es}/settings.ts` (`providers.name.ollama`, `providers.option.ollama`, `agents.modelHint.ollama`) | Rules and vocabulary used by `main`, `coordinator` and `renderer`; every rule is a pure function with a test (BR-8) |
| coordinator | new `coordinator/managed/{run,port,disk,download,unpack,tree-kill}.ts` (helpers lifted from `home/engine.ts` where they already exist: `run`, `portBusy`, free space; new: streaming download with hash, `tar.exe` unzip, process-tree kill); new `coordinator/ollama/{server,api,pull,signature,machine}.ts`; new `coordinator/providers/ollama.ts`; changed `coordinator/home/engine.ts` (imports the lifted helpers, no behavior change), `providers/xai.ts` (an `OLLAMA` flavor, keyless), `providers/index.ts` (`ollama` case, `useLocalServer`), `providers/types.ts` (`TurnResult.notice`), `agent.ts` (merges `turn.notice`), `coordinator/index.ts` (builds `OllamaServer`, routes `ollama.*`, `shutdown`, reconcile at start) | Everything that does I/O for an agent; the process, the download and the HTTP are behind injected ports |
| main | new `main/ollama-confirm.ts` (re-validates the request, builds and shows the native dialog), `main/ollama-reap.ts` (stops a server recorded by Alma); changed `main/index.ts` (the `ollama.confirm` case, `before-quit` and launch hooks), `main/settings.ts` (`ollama` section sanitized on load, refused from the window, accepted from the coordinator) | `main` owns the native dialog and quitting (Constitution V, `guard.ts` precedent) |
| renderer | new `renderer/src/components/OllamaCard.tsx` (+ `OllamaPullDialog` in the same file); changed `components/SettingsDialog.tsx` (`ProvidersTab` renders the card, `CHAT_PROVIDERS` gains `ollama`, `AgentsTab` model list and tool warning), `companies/TeamsSettings.tsx` (reads `PROVIDER_NAMES`, no change if it iterates the keys) | The Providers tab and the agent editor; no rules in it, the decisions are in `shared/ollama/view.ts` |

Arrows: renderer asks the coordinator through `request` and never imports coordinator code; `main/ollama-confirm.ts` imports `shared/ollama/artifact.ts` (a leaf) to re-derive host and file, never `coordinator`; `coordinator/ollama/*` imports `coordinator/managed/*` and `coordinator/providers/*` imports `coordinator/ollama/api.ts` types only through an interface in `providers/ollama.ts` (no import cycle). `electron` appears in `main/` only. No new arrow breaks `docs/architecture.md`; `tests/architecture.test.ts` keeps passing (T52 runs it).

## 3. Contracts

### 3.1 Constants and pinned data (`shared/ollama`)
```ts
export const OLLAMA_PORT = 21434
export const OLLAMA_LOOPBACK = '127.0.0.1'
export const ollamaBaseUrl: () => string                 // http://127.0.0.1:21434/v1
export const OLLAMA_MODEL_DISK_MARGIN_GIB = 2
export const OLLAMA_WARN_BELOW_RAM_GIB = 8
export const OLLAMA_WARN_BELOW_VRAM_GIB = 4              // kept, unused in 1.0.0 (spec table)
export const OLLAMA_START_TIMEOUT_SECONDS = 90
export const OLLAMA_IDLE_STOP_MINUTES = 10
export const OLLAMA_CONTEXT_TOKENS = { small: 16384, medium: 32768, large: 65536 } as const
export const OLLAMA_CONTEXT_NOTICE_PERCENT = 90

export type OllamaArch = 'x64' | 'arm64'
export interface PinnedProgram {
  version: string              // exact, e.g. '0.40.25'; no 'latest'
  file: string                 // 'ollama-windows-amd64.zip' | 'ollama-windows-arm64.zip'
  zipSha256: string            // from the release's sha256sum.txt
  zipBytes: number             // x64: 1_808_745_969 (measured 2026-12-20); used only for the pre-click disk check
  exeSha256: string            // of the unzipped ollama.exe, measured when pinned
  unzippedBytes: number        // x64: 2_443_300_046 (measured 2026-12-20); arm64: measured when pinned
  signer: { cn: 'Ollama Inc.' }
}
export const PINNED: Record<OllamaArch, PinnedProgram>
export function pickArtifact(arch: string): PinnedProgram | null      // 'x64' | 'arm64' only; never the installer, never a GPU zip (AC-1.10)
export function releaseApiUrl(version: string): string                // https://api.github.com/repos/ollama/ollama/releases/tags/v<version>
export function releaseAssetUrl(program: PinnedProgram): string        // https://github.com/ollama/ollama/releases/download/v<version>/<file>
export function isAllowedDownloadHost(url: string): boolean            // https only: github.com, api.github.com, *.githubusercontent.com; checked on every redirect hop
export const OLLAMA_PROGRAM_DISK_NEED: (archiveBytes: number, program: PinnedProgram) => number   // archiveBytes + unzippedBytes
```
`PINNED` values (hashes, ARM64 unzipped size) are filled by T4 from the release and the zips, not by this plan.

### 3.2 Status, machine report and view (`shared/ollama/types.ts`, `status.ts`, `requirements.ts`, `view.ts`)
```ts
export type OllamaState = 'not-installed' | 'installing' | 'stopped' | 'starting' | 'running' | 'error'
export type OllamaFailure = 'offline' | 'download' | 'sizeUnreadable' | 'untrusted' | 'noDisk' | 'unzip' | 'portTakenOllama' | 'portTakenOther'
  | 'startTimeout' | 'crashed' | 'notPinned' | 'missingFiles' | 'unsupported'
export interface MachineReport {
  arch: string
  artifact: PinnedProgram | null
  ramBytes: number
  freeBytes: number
  blockers: Array<{ kind: 'arch' } | { kind: 'disk'; needBytes: number; freeBytes: number }>
  warnings: Array<{ kind: 'ram'; ramBytes: number }>
}
export interface OllamaStatus {
  state: OllamaState
  step?: string                  // already translated, as HomeEngineStatus.step
  progress?: number              // 0..1 while installing
  error?: string                 // already translated
  failure?: OllamaFailure
  version?: string               // the server's, once it answers
  installedVersion?: string
  pinnedVersion: string
  updateAvailable: boolean       // installedVersion !== pinnedVersion (D3)
  machine: MachineReport
}
export type OllamaEvent =
  | { type: 'install' } | { type: 'confirmed' } | { type: 'declined' } | { type: 'installed' } | { type: 'installFailed'; failure: OllamaFailure } | { type: 'cancelled'; hadProgram: boolean }
  | { type: 'start' } | { type: 'healthy' } | { type: 'startFailed'; failure: OllamaFailure } | { type: 'stop' } | { type: 'died' } | { type: 'uninstalled' }
export function nextState(state: OllamaState, event: OllamaEvent): OllamaState
export function buttonsFor(status: Pick<OllamaStatus, 'state' | 'updateAvailable'>, machine: MachineReport): { install: boolean; update: boolean; start: boolean; stop: boolean; retry: boolean; uninstall: boolean; cancel: boolean }
export function checkMachine(input: { arch: string; ramBytes: number; freeBytes: number; archiveBytes: number | null }): MachineReport
export function modelDiskNeed(modelBytes: number): number                // + margin
export function diskShortfall(needBytes: number, freeBytes: number): { needBytes: number; freeBytes: number } | null
```
`archiveBytes: null` is what the card passes before the click: the disk blocker is then evaluated with the pinned `zipBytes` (the size measured when the version was pinned), so the card can say "not enough disk" without a network call. The card never prints a size as the download size; the dialog does, read from the release (AC-1.2). At the click the check runs again with the size read.

### 3.3 Models, capability, names, progress, context (pure)
```ts
export type ToolSupport = 'able' | 'not' | 'unknown'
export function toolSupport(show: unknown): ToolSupport                  // from /api/show `capabilities`; missing or malformed = 'unknown'
export interface OllamaModelView { name: string; sizeBytes: number; tools: ToolSupport; maxContext?: number }
export function pickEmptyModel(input: { defaultModel: string; installed: OllamaModelView[] }): string | null   // AC-4.5

export type NameVerdict = { ok: true } | { ok: false; reason: 'empty' | 'otherRegistry' | 'path' | 'cloud' | 'malformed' }
export function checkModelName(name: string, curated: readonly string[]): NameVerdict                          // BR-15

export type Tier = 'small' | 'medium' | 'large'
export interface CuratedModel { tier: Tier; name: string; approxBytes: number; verifiedOn: string }
export const CURATED_MODELS: readonly CuratedModel[]                     // candidates qwen3:4b, qwen3:8b, qwen3:14b; sizes read from the library page by T27
export function tierFor(ramBytes: number): Tier                           // <16 GiB small, 16..<32 medium, >=32 large
export function recommendedFor(ramBytes: number): CuratedModel

export const PullLine: z.ZodType<{ status?: string; digest?: string; total?: number; completed?: number; error?: string }>
export function splitNdjson(buffer: string, chunk: string): { lines: unknown[]; rest: string }
export interface PullState { step: string; totals: Record<string, number>; done: Record<string, number> }
export function foldPull(state: PullState, line: unknown): PullState
export function pullFraction(state: PullState): number | null             // null = indeterminate (AC-3.2)
export type PullFailure = 'offline' | 'notFound' | 'noDisk' | 'serverStopped' | 'cancelled' | 'other'
export function classifyPullError(message: string): PullFailure
export function pullDiskViolation(input: { totalsSeen: number; freeBytes: number }): { needBytes: number; freeBytes: number } | null  // D7

export function contextTokensFor(ramBytes: number, modelMaxContext?: number): { tokens: number; tooSmall: boolean }   // BR-16
export function contextNotice(inputTokens: number, contextTokens: number): boolean                                      // >= 90 %
export function isIdle(input: { nowMs: number; lastActivityMs: number; runs: number; pulls: number }): boolean          // AC-2.7
export function serverEnv(input: { base: Record<string, string | undefined>; modelsDir: string; homeDir: string; contextTokens: number }): Record<string, string>   // D1
export function shouldReap(record: { pid: number; exe: string } | null, running: { pid: number; exe: string } | null): boolean  // D10
export const PROMISE_WORDS: readonly RegExp[]                              // AC-5.7: "everything", "todo", "all stays", "nothing leaves", ...
export function claimsTooMuch(text: string): boolean
```

### 3.4 Settings
```ts
export interface OllamaSettings { installed: boolean; defaultModel: string }   // BR-14: the minimum. defaultModel '' = none chosen
// Settings.ollama: OllamaSettings; default { installed: false, defaultModel: '' }
// SECTION_STATUS.ollama = 'excluded' (a chat never starts, downloads or picks a model; AC-5.6)
```
Only the coordinator writes `ollama` (`patchSettings`); `main/settings.ts` refuses it from the window and sanitizes it on load (a malformed value becomes the default). The version, the hash record and the server pid are not settings: they live next to the program (section 4).

### 3.5 Messages
```ts
// CoordinatorRequest additions (window -> coordinator; main forwards every request generically, as for home.* and spotify.*)
| { method: 'ollama.status' }                                  // -> OllamaStatus
| { method: 'ollama.install' } | { method: 'ollama.update' }   // -> null; progress by event; the native dialog is asked inside
| { method: 'ollama.cancel' }
| { method: 'ollama.start' } | { method: 'ollama.stop' }
| { method: 'ollama.test' }                                    // -> { ok: true; models: number } | { ok: false; error: string }
| { method: 'ollama.models' }                                  // -> OllamaModelView[]
| { method: 'ollama.pull'; model: string }                     // -> { ok: true } | { ok: false; reason: NameVerdict reason }
| { method: 'ollama.pullCancel' }
| { method: 'ollama.remove'; model: string }
| { method: 'ollama.setDefault'; model: string }              // '' clears it
| { method: 'ollama.uninstall'; deleteModels: boolean }
// CoordinatorMessage additions (coordinator -> window)
| { type: 'ollama.status'; status: OllamaStatus }
| { type: 'ollama.pull'; pull: { model: string; step: string; fraction: number | null; failure?: PullFailure; message?: string } | null }
// HostRequest addition (coordinator -> main). Main derives host, file and version itself from `shared/ollama/artifact`;
// the coordinator sends only the kind, the architecture and the size it read. Reply `ok` = the person pressed Allow.
| { action: 'ollama.confirm'; kind: 'install' | 'update'; arch: OllamaArch; bytes: number }
```
`models.list` (existing) answers for provider `ollama` from the server's `/api/tags`, or an error naming the state when the server is not running (AC-4.6: "Probar conexión" never starts it).

### 3.6 Provider
```ts
// providers/xai.ts: a fourth flavor beside DEEPSEEK, VERCEL and META
export const OLLAMA: Flavor   // id 'ollama', keyless (a fixed placeholder key the SDK needs and the server ignores), sends max_tokens, no reasoning_effort
// providers/ollama.ts
export interface LocalServerPort {
  ensureRunning(options: { model: string; signal: AbortSignal }): Promise<void>     // starts on demand (AC-4.3); throws ProviderConfigError with the plain message
  api(): OllamaApiPort
  settings(): OllamaSettings
  contextTokens(): number | null                                                       // the one the running server was started with
  beginRun(): () => void                                                               // the returned fn ends it (idle accounting)
  touch(): void
}
export interface OllamaApiPort {
  tags(signal: AbortSignal): Promise<OllamaModelView[]>
  show(model: string, signal: AbortSignal): Promise<unknown>                          // validated by toolSupport / context parsing
}
export class OllamaProvider implements Provider {
  constructor(server: LocalServerPort, language: Language, inner?: XaiProvider)       // inner is built on ollamaBaseUrl()
}
// providers/index.ts
export function useLocalServer(server: LocalServerPort): void                          // called once by coordinator/index.ts; the only module-level state, because getProvider has 13 callers; tests call it with a fake
// providers/types.ts
interface TurnResult { /* … */ notice?: string }                                       // generic: already translated; agent.ts appends it to the assistant message's notice
```

### 3.7 Tools
None (BR-9, AC-6.3). No `ToolDefinition`, no `ToolRisk`.

## 4. Data and persistence
Under `<data>` (`%APPDATA%\Alma`):
```
ollama/
  program/            the unzipped program (ollama.exe, lib/ollama/...). Replaced atomically through program.new
  models/             OLLAMA_MODELS (BR-7: a sibling of program/, never in the vault or a working folder)
  home/               USERPROFILE and HOME of the server (D1)
  downloads/          archive.part while downloading; emptied on cancel, failure and after the unzip
  install.json        { version, arch, installedAt }  written after the checks pass
  server.json         { pid, exe, startedAt } while Alma's server runs (D10)
```
- `settings.json` gains `ollama: { installed, defaultModel }` (BR-14), nothing else. Migration: absent means the default; no earlier file to convert.
- `«Exportar mis datos»` and `«Borrar mi historial»` are untouched: `EXPORTED` in `coordinator/privacy.ts` is a fixed list that does not name `ollama`, and the erase removes named stores (BR-7, AC-6.4). The test fails if either list ever names the folder.
- Uninstall removes `program/`, `home/`, `downloads/`, `install.json`, `server.json`; `models/` only when the person answered yes to the second question (AC-3.8); it sets `installed: false`. Agent profiles are not edited (BR-18).
- Disk use: about 4.25 GB while installing (archive + unzipped), about 2.44 GB afterwards, plus the models.

## 5. Dependency injection
`OllamaServer` (coordinator) receives, and the tests fake:
```ts
export interface OllamaDeps {
  dataDir: string
  settings(): Settings                                     // language, ollama
  patchSettings(patch: { ollama: OllamaSettings }): void
  host: { request(request: HostRequest): Promise<{ ok: boolean; message: string }> }   // ollama.confirm
  emit(message: { type: 'ollama.status'; status: OllamaStatus } | { type: 'ollama.pull'; pull: unknown }): void
  platform: { arch(): string; totalmem(): number; freeBytes(dir: string): number }
  http: { fetch: typeof fetch }                            // release size, downloads, the server; guarded by isAllowedDownloadHost for the former
  files: ManagedFiles                                      // exists, mkdir, rename, rm, readJson, writeJson, dirSize
  download: (url: string, dest: string, o: { signal: AbortSignal; onBytes(n: number): void }) => Promise<{ sha256: string; bytes: number }>
  hashFile: (path: string) => Promise<string>
  unzip: (zip: string, into: string, signal: AbortSignal) => Promise<void>
  signature: (exe: string) => Promise<{ valid: boolean; subject: string }>
  spawn: (exe: string, args: string[], o: { cwd: string; env: Record<string, string> }) => ServerProcess
  killTree: (pid: number) => Promise<void>
  probe: (port: number) => Promise<'free' | 'ollama' | 'other'>
  clock: { now(): number; setInterval(fn: () => void, ms: number): () => void }
}
```
`OllamaProvider` receives a `LocalServerPort` and the language. The real `LocalServerPort` is `OllamaServer` itself; the fake in tests is a plain object. `main/ollama-confirm.ts` receives `{ showMessageBox, language, audit }`; `main/ollama-reap.ts` receives `{ readJson, processPath(pid), killTree, remove }`.

## 6. Test strategy
Every AC is named in a test (`it('AC-x.y …')`). Pure rules are tested in `tests/ollama-rules.test.ts`; the server and the provider with fakes; no test touches the real internet (Constitution III, `docs/architecture.md` section 5).

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | [manual] Settings → Providers on a clean user data folder | card text, "experimental" badge, one button |
| AC-1.2 | `tests/ollama-install.test.ts` → `AC-1.2 asks the native dialog with the real size, then downloads, unzips, verifies and starts` | the dialog receives the size read from the release, not the pinned one; states and progress go 0..1 to `running`; the size unreadable (offline, asset missing, no `Content-Length`) means no dialog and `error` |
| AC-1.3 | `tests/ollama-install.test.ts` → `AC-1.3 a declined dialog writes nothing` | no file, no settings patch, status unchanged |
| AC-1.4 | `tests/ollama-install.test.ts` → `AC-1.4 offline or a cut download ends in error with retry and nothing runs` | fetch rejects; stream ends early; no `.part` left; no process spawned |
| AC-1.5 | `tests/ollama-install.test.ts` → `AC-1.5 a wrong hash or a bad signature deletes the file and never runs it` | wrong zip hash; right zip but wrong exe hash; signature `valid: false`; signer subject not `Ollama Inc.`; a redirect to a non-allowed host |
| AC-1.6 | `tests/ollama-install.test.ts` → `AC-1.6 cancel, feature off and quit abort the download and clean up` | abort mid-download and mid-unzip; first install returns to `not-installed`, an update keeps the old program (D4) |
| AC-1.7 | `tests/ollama-rules.test.ts` → `AC-1.7 requirements: blockers and warnings` | arch `ia32`/`ppc` blocks; ARM64 does not; disk exactly equal to the need passes, one byte less blocks; RAM 7.9 GiB warns and allows; no GPU warning exists (D8) |
| AC-1.8 | `tests/ollama-rules.test.ts` → `AC-1.8 disk need for the program and for a model` and `tests/ollama-install.test.ts` → `AC-1.8 install fails before downloading when the disk is short` | need = archive read + pinned unzipped; message carries need and free; curated model checked up front; typed model checked at the first layer totals (D7) |
| AC-1.9 | `tests/ollama-install.test.ts` → `AC-1.9 an update is offered, asks the dialog again and swaps atomically` | installed older than pinned: `updateAvailable`, start refused (D3); declined dialog leaves everything; failed update keeps the old program |
| AC-1.10 | `tests/ollama-rules.test.ts` → `AC-1.10 picks the base zip by architecture` | `x64`, `arm64`, `ia32`, `''`; never the installer name or a `-rocm` / `-mlx` file |
| AC-2.1 | `tests/ollama-rules.test.ts` → `AC-2.1 status transitions and the buttons that follow` | every state × event; impossible events leave the state unchanged; `error` offers retry and uninstall (amended 2026-12-20: a broken install must be removable) |
| AC-2.2 | `tests/ollama-server.test.ts` → `AC-2.2 stop ends the whole tree and frees the port` | child that ignores the polite kill; `killTree` called with the pid; port probe `free` afterwards |
| AC-2.3 | `tests/ollama-server.test.ts` → `AC-2.3 a server that dies is reported, a pull fails, and nothing restarts` | exit code 1 mid-pull; no second spawn |
| AC-2.4 | `tests/ollama-server.test.ts` → `AC-2.4 shutdown stops the server` and `tests/ollama-main.test.ts` → `AC-2.4 before-quit and launch reap a recorded server` | tray close is not quit; recorded pid whose path differs from the Alma exe is left alone; stale record with no process is just removed |
| AC-2.5 | `tests/ollama-server.test.ts` → `AC-2.5 a busy port ends in error and ends nobody` | probe `ollama` and `other` give different messages; no spawn, no fallback port, `killTree` never called |
| AC-2.6 | `tests/ollama-server.test.ts` → `AC-2.6 a server that never answers is killed after the start timeout` | fake clock; health never true; process killed; state `error` |
| AC-2.7 | `tests/ollama-rules.test.ts` → `AC-2.7 idle rule` and `tests/ollama-server.test.ts` → `AC-2.7 the idle stop fires and the next run starts it again` | a run in progress, a pull in progress, a status read (does not count), activity exactly at the limit |
| AC-2.8 | `tests/ollama-server.test.ts` → `AC-2.8 the executable is hashed before every start and no dialog is shown` | tampered exe: not spawned, message of AC-1.5; version differs from pinned (D3); files missing |
| AC-3.1 | `tests/ollama-models.test.ts` → `AC-3.1 lists installed models with size` | empty list; malformed `/api/tags` body |
| AC-3.2 | `tests/ollama-rules.test.ts` → `AC-3.2 pull progress folds NDJSON` and `tests/ollama-models.test.ts` → `AC-3.2 the pull continues while the window is closed and can be cancelled` | `completed` absent (indeterminate); lines split across chunks; `error` line; several layers |
| AC-3.3 | `tests/ollama-models.test.ts` → `AC-3.3 a failed or cancelled pull lists nothing new and keeps the partial` | offline, not found, no disk, server stopped, cancelled; message names the cause; second pull of the same name resumes (fake server keeps the partial) |
| AC-3.4 | `tests/ollama-rules.test.ts` → `AC-3.4 model-name rule` | `hf.co/x/y`, `registry.example.com/a/b:1`, `C:\m.gguf`, `\\srv\m`, `../m`, `x:cloud`, `x-cloud`, empty, 300 characters, unicode look-alikes; `user/model:tag` allowed |
| AC-3.5 | `tests/ollama-rules.test.ts` → `AC-3.5 tool support from the reported capabilities` | `capabilities` missing, `null`, a string, `[]`, `['completion']`, `['completion','tools']`; a model named like a tool model but without the capability is `not`; `unknown` is never the suggested default |
| AC-3.6 | `tests/ollama-models.test.ts` → `AC-3.6 removing a model frees it and leaves profiles alone` | deleting a model that is the default clears `defaultModel`; a profile naming it fails with AC-4.4's message at the next run |
| AC-3.7 | `tests/ollama-rules.test.ts` → `AC-3.7 the recommended model by memory` | 7.9 / 8 / 15.99 / 16 / 31.99 / 32 / 64 GiB boundaries |
| AC-3.8 | `tests/ollama-install.test.ts` → `AC-3.8 uninstall stops first, removes the program, and removes models only when asked` | models kept; models removed; profiles unchanged |
| AC-4.1 | [manual] Agents tab: Ollama listed, no key field, warning for `not` and `unknown` | with and without the server running |
| AC-4.2 | `tests/ollama-provider.test.ts` → `AC-4.2 a turn goes through the compatible client to the local /v1 address` | text, tool calls, stop reasons and usage arrive in the neutral shape; no Ollama branch in `agent.ts` (the test greps it) |
| AC-4.3 | `tests/ollama-provider.test.ts` → `AC-4.3 a run starts a stopped server, or fails with a pointer, and never installs` | stopped: `ensureRunning` called; start fails; not installed: fails at once; nothing downloaded |
| AC-4.4 | `tests/ollama-provider.test.ts` → `AC-4.4 a missing model fails naming it` | `/api/tags` empty; name with different tag |
| AC-4.5 | `tests/ollama-rules.test.ts` → `AC-4.5 which model an empty field uses` | default chosen and installed; default chosen but gone; no default and two able models (alphabetical); only `not` and `unknown`; none installed |
| AC-4.6 | `tests/ollama-models.test.ts` → `AC-4.6 test connection reports the count or the error and never starts the server` | stopped server; malformed answer |
| AC-4.7 | `tests/ollama-provider.test.ts` → `AC-4.7 a model without tools runs text-only with a one-line notice` | `not` and `unknown` both strip the tools; `able` keeps them; the notice is translated; no tools requested means no notice |
| AC-4.8 | `tests/ollama-provider.test.ts` → `AC-4.8 history switched from another provider converts as in 005` | tool results from Claude history; thinking blocks dropped |
| AC-4.9 | `tests/ollama-isolation.test.ts` → `AC-4.9 no other model call lists Ollama` | each list (reviewer, vision `SEE_PROVIDERS`, `ONBOARDING_PROVIDERS`, dream `ECONOMY_MODELS`, heartbeat, recommended tasks, contacts) has no `ollama`; the settings schema for those fields rejects it; a source-level check that `CloudProviderId` is what those modules import |
| AC-4.10 | `tests/ollama-isolation.test.ts` → `AC-4.10 a company agent on Ollama costs zero` | `costOf('ollama', usage) === 0`; budget unchanged |
| AC-5.1 | `tests/ollama-provider.test.ts` → `AC-5.1 requests go only to the loopback server and carry no secret` | the fake fetch records host and headers; `Authorization` is the fixed placeholder; a `*-cloud` model name is refused before any request |
| AC-5.2 | `tests/ollama-rules.test.ts` → `AC-5.2 the server environment binds loopback only` | `OLLAMA_HOST` is exactly `127.0.0.1:21434`; a person's `OLLAMA_HOST=0.0.0.0` in the base is ignored; `OLLAMA_NO_CLOUD=1` always present |
| AC-5.3 | `tests/ollama-install.test.ts` → `AC-5.3 nothing is requested at start-up` | constructing the server and reconciling make no fetch and no spawn |
| AC-5.4 | [manual] review of `docs/security/CONTROLS.md`, `RISKS.md`, `PRIVACY.md` in the PR | the four items of the AC |
| AC-5.5 | `tests/ollama-isolation.test.ts` → `AC-5.5 the web tools still refuse loopback and the renderer never names the server` | `isPrivateHost('127.0.0.1')` still true; the port and `/api/` never appear in `src/renderer` or the renderer's CSP |
| AC-5.6 | `tests/ollama-isolation.test.ts` → `AC-5.6 the settings tool cannot reach the feature` | `SECTION_STATUS.ollama === 'excluded'`; no `ollama.*` id in `SETTINGS_REGISTRY`; main refuses `ollama` from the window |
| AC-5.7 | `tests/ollama-i18n.test.ts` → `AC-5.7 the dictionary never promises more than the model call` | every `settings.ollama.*` entry in both languages against `PROMISE_WORDS`; negative fixture: "todo queda en tu PC" and "everything stays on your PC" fail; the first-read sentence mentions web search, pages, voice, mail, Telegram, WhatsApp and the other providers |
| AC-6.1 | `tests/ollama-i18n.test.ts` → `AC-6.1 es/en parity and plain wording` | the existing parity and jargon guards run over the new file; the first text a person meets explains what Ollama is |
| AC-6.2 | `tests/ollama-rules.test.ts` → one `describe` per rule | the failure cases of AC-1.4 to 1.8, 2.3, 2.5, 3.3 appear as named cases |
| AC-6.3 | `tests/architecture.test.ts` (unchanged) and `tests/ollama-isolation.test.ts` → `AC-6.3 adds no tool` | `BUILTIN_TOOLS` and the app tools are unchanged by name list |
| AC-6.4 | `tests/ollama-isolation.test.ts` → `AC-6.4 export and erase never name the ollama folders` | `EXPORTED` and the erase list read from `privacy.ts`; a negative fixture that adds `'ollama'` fails |

Live and manual checks (spec 013 AC-2.5 precedent: opt-in, never in `check`): `tests/ollama-live.test.ts`, skipped unless `ALMA_OLLAMA_LIVE=1`, covers the one fact the docs do not demonstrate: **a streamed tool call over `/v1`** (T48). The ARM64 build and the install on a real PC are [manual] (T49, T50). See section 9.

## 7. Security and privacy impact
- **ToolRisk:** no tool, no new risk class (BR-9). A model cannot reach any of this feature: not through a tool, not through the settings tool (`ollama: 'excluded'`), not through `update_settings`.
- **New attack surface and mitigations.** Alma downloads a 1.8 GB executable and runs it. Checks, in order: host allowlist on every redirect hop (HTTPS, GitHub hosts only), SHA-256 of the archive against a pin that comes from the publisher's `sha256sum.txt`, unzip with Windows' own `System32\tar.exe`, SHA-256 of `ollama.exe` against a pin, Authenticode `Valid` with subject `CN=Ollama Inc.` (verified on 2026-12-20 on the x64 build; ARM64 to be verified in T4), the native dialog before any of it (ADR 0032), the executable re-hashed before every start (D2), loopback only (AC-5.2), an environment built from nothing (D1), `OLLAMA_NO_CLOUD=1`.
- **Residual, written in `RISKS.md`:** the server has no authentication: any program of the person's user can call it; a web page can only reach it subject to browser cross-origin rules and the program's own origin and host checks, which Alma does not weaken (no `OLLAMA_ORIGINS`) and did not verify. Alma's own calls come from Node (the coordinator's `fetch` and the OpenAI SDK), which send no `Origin` header, so Alma does not depend on the program's allowed origins (`localhost`, `127.0.0.1`, `0.0.0.0`, `app://*`, `file://*`); the renderer and `main` never call the server at all (AC-5.5). The libraries under `lib/ollama/` are checked at install only (D2). A hard kill of Alma can leave the server running until the next launch (D10). Requests by other programs are not counted for the idle stop (D6).
- **Privacy:** no new secret (the placeholder key the SDK needs is a constant, not a credential), no new stored personal data (models are public files). New third parties, download traffic only: GitHub (the release, its size, the CDN that serves the asset, whose host the live check records) for the program, and the publisher's model registry for models (contacted by the program, named in the dialog of AC-1.2 and in `PRIVACY.md`). The promise is exactly the one of AC-5.7 and BR-20: the model call of an Ollama agent goes to loopback; web search, pages, voice, mail, Telegram, WhatsApp, MCP and the other providers are unchanged and said to be so, on the card where it is first read and in `PRIVACY.md`.
- **Documents updated in the same PR (T44 to T46):** `docs/security/CONTROLS.md` (executable run, integrity chain, loopback, environment), `RISKS.md` (the residuals above), `PRIVACY.md` (hosts, local data and size, the exact wording of the promise), `docs/context.md` (the **Local model server** entry, already written), ADR 0032 (written, `proposed` until the code lands), specs 005 and 006 (their amendments).

## 8. Rollout
- No flag. `settings.ollama.installed` is `false` by default, so nothing about the feature runs until the person presses the button: no download, no process, no network at start-up (AC-5.3). The provider appears in the agent editor always (so a profile can name it), and a run with the program missing fails with a pointer to Settings → Providers (AC-4.3).
- Turning it off is uninstall (AC-3.8); the only global switch Alma needs is that nothing starts by itself.
- First run: the card carries the "experimental" label (BR-21) and the one-sentence scope of the promise (AC-5.7). The release notes of 1.0.0 say the same, and say that a later Alma release that moves the program version asks for the update click again (BR-17).

## 9. Facts settled, and what is still open
Read on 2026-12-20 from the publisher's docs (`faq`, `windows`, `gpu`, `context-length`, `api`, `openai-compatibility`, `tool-calling`, `envconfig`, `capability.go`), the release v0.40.25 and its zip's central directory. "Open" means a task checks it on a real PC; none of them is a business rule.

| # | Fact the spec left to verify | Settled as | Still open |
|---|---|---|---|
| F1 | Standalone Windows archive exists | `ollama-windows-amd64.zip` 1,808,745,969 bytes, `ollama-windows-arm64.zip` about 0.5 GB, base zips carry CUDA 12, CUDA 13 and Vulkan libraries; extra zips (`-rocm`, `-mlx`) are separate and not offered (BR-22 assumption holds on the docs) | GPU use on real hardware (T50); the ARM64 build running the server and the models (T49) |
| F2 | Signed | `ollama.exe` x64: Authenticode `Valid`, `CN=Ollama Inc.`, `O=Ollama Inc.`, serial 2713355, DigiCert G5 CS ECC SHA384 2021 CA1, valid 2026-11-02 to 2029-02-13, timestamped. The check pins the subject, not the thumbprint (it rotates; the hash already pins the exact file) | the `lib/ollama/*.dll` were not checked (covered by the archive hash only); the ARM64 `ollama.exe` signature (T4) |
| F3 | Disk constant | archive + unzipped = 4,252,046,015 bytes for x64 (spec table updated: `OLLAMA_PROGRAM_DISK_NEED`) | ARM64 unzipped size (T4) |
| F4 | Unzipper | `System32\tar.exe` (bsdtar) reads zips; progress comes from the unzipped folder size against `unzippedBytes` | that it reads this particular 80-entry zip and non-ASCII user names (T47) |
| F5 | How it starts and stops | `ollama.exe serve`; no separate runners folder in this version; stopping ends the process tree with `taskkill /T /F` | that nothing else survives (T47) |
| F6 | Environment | `OLLAMA_HOST`, `OLLAMA_MODELS`, `OLLAMA_CONTEXT_LENGTH`, `OLLAMA_NO_CLOUD=1` (cloud inference and web search off), documented; `OLLAMA_KEEP_ALIVE` left alone (D1) | that `USERPROFILE` redirects its home; that a `-cloud` model is refused with the variable on (T47) |
| F7 | Tool capability | `POST /api/show` returns `capabilities`; a tool model lists `"tools"` (value defined in `capability.go`; the docs example does not show it) | confirmed per tag at runtime; a tag that does not report it is `not` (AC-3.5) |
| F8 | Graphics memory reading | Windows has no reliable source from Alma's side (`Win32_VideoController.AdapterRAM` is 32 bits); only the memory warning applies; spec table and AC-1.7 updated | none |
| F9 | Context through `/v1` | cannot be set per request; set at server start with `OLLAMA_CONTEXT_LENGTH` (BR-16). The docs recommend 64000 or more for agents; the table keeps 16384 / 32768 / 65536 by memory, because the cache grows with the context and 65536 only fits 32 GiB or more. The values stay provisional until the owner approves them | how much memory each costs, and that a model whose maximum is below the value clamps (T47) |
| F10 | Default browser origins | defaults allow `localhost`, `127.0.0.1`, `0.0.0.0` (any port) and `app://*`, `file://*`, `tauri://*`, `vscode-*`; nothing documented listens beyond loopback. Alma depends on none of them (section 7) | what the program does with a foreign `Origin` or `Host` (not verified, written as residual) |
| F11 | Pull stream | NDJSON `{status, digest?, total?, completed?}`, then `success`; resumable; an `{error}` line on failure; sizes arrive per layer, not up front (D7) | the exact error texts for offline, not found and no disk (T27 samples them); the classifier falls back to `other` with the server's text |
| F12 | Tier models | candidates `qwen3:4b`, `qwen3:8b`, `qwen3:14b`: the library page tags the family `tools` (read at family level, not per tag) | per tag at runtime through `/api/show`; a tag that does not report `tools` is dropped from `CURATED_MODELS` (T27); sizes are read from the library page by T27, not typed here |
| F13 | Streaming tool calls over `/v1` | documented as supported (`tools` and `stream`); **never run** | `tests/ollama-live.test.ts` (T48): a streamed `tool_calls` delta with `qwen3`, usage in the last chunk with `stream_options`, and whether thinking arrives as `reasoning_content`, `reasoning` or inline (decides whether `XaiProvider` reads another field: T48) |
| F14 | ARM64 | zip exists | the whole path on an ARM64 PC (T49) |

## 10. Rules the code forced (for the human to review)
Found while typing group B; none is in the spec. All follow D9 and D11.
- Vision fallback (`resolveVision`): an agent whose provider is `ollama` is skipped; with no cloud agent at all the fallback is `meta` with an empty model (the product default).
- Attachment notice (`threadReaders`): an agent on `ollama` adds no provider to the notice, because the attachment goes nowhere.
- `hasKey` is `false` for `ollama`, so the first-run "no key" banner still shows for a person with only Ollama (D11).
- A saved `ollama.defaultModel` that fails the model-name rule (including any cloud name) reads as none.
- The phone app cache name moved to `alma-shell-v16` because `shared/attach` and `shared/remote` changed.
- The context length is set once at server start from the memory tier (BR-16). Alma does not restart the server per model: the server is expected to clamp to the model's own maximum. T47 checks that on a real PC.
- AC-2.7 (owner's decision after verification): the idle clock moves only for work made for a run: an agent turn or review, a pull, and the calls they make. The settings card (model list, test connection, list refresh) and status reads do not reset it; a server left open on the Providers tab still stops after 10 minutes. `OllamaServer.models()` is the card path and does not touch; the provider reaches the server through `api()`, which does.
- The provider is a process-wide singleton (`useLocalServer`, one `OllamaServer` per coordinator), accepted for 1.0.0 (M5): the coordinator is one process with one data folder, so there is one server and one port by construction, and tests inject the port. Upgrade path: pass the server through `ToolContext`-style construction of `getProvider` when a second local engine or a per-company server exists.
- Authenticode (AC-1.5, BR-3): only an executable whose status is exactly `NotSigned` and whose pinned hash matches is accepted without the signer check. `Valid` must carry the whole subject `CN=Ollama Inc.`; `HashMismatch`, `NotTrusted` and every other status fail.
- A recorded problem that is not shown to the person (a failed kill, an unremovable `program.old`, an unpack error) goes to the audit as `ollama.problem` with the step name and a cut message, never a path or a secret.
