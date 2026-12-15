# 056 — Plan

<!-- Written 2026-12-10, spec `ready` (owner's word, 2026-12-10). Contracts and signatures, never logic.
Facts below come from reading the code on 2026-12-10: `src/coordinator/agent.ts` (`systemPrompt`, `appTools`), `src/coordinator/prompts/system.ts`, `src/coordinator/tools/{types,index,paths,mcp-connect}.ts`, `src/shared/types.ts`, `src/shared/mcp-connect.ts`, `src/main/guard.ts`. What was NOT read is listed in §9 as "to confirm" and is confirmed by the first task that touches it. -->

## 1. Approach

Three independent features share one new idea: **the system prompt gets a second author, the person.** Today the person writes only the profile's `systemPrompt`; everything else is hard-coded in `src/coordinator/prompts/system.ts`. This plan adds two more places the person (or Alma, with approval) can write — the **global instructions** and the **skills** — and one bundled data file, the **MCP catalog**, that turns already-configured servers into switches.

Plan decisions (P-n). Each was a choice the spec left to the plan; the owner may overrule any of them.

- **P-1 One assembler.** The order of the prompt moves out of `systemPrompt()` into one pure function `assembleSections(inputs)` in `src/coordinator/prompts/layers.ts`. `systemPrompt()` fills `PromptInputs` from the run and joins the sections; the "What Alma is told" viewer (AC-1.7) fills the same inputs from an agent and a channel and shows the same sections. One function, no second copy of the text. Before the refactor, a characterization test pins today's prompt for a set of runs, so AC-1.9 ("equals today's") is checked against the old behavior, not against a new golden.
- **P-2 The block that explains the layers is part of the global-instructions block, not of the core.** BR-5 says the core states that no instruction lifts a limit the code enforces. A sentence added to the always-on core would change today's prompt and break AC-1.9. So the sentence travels with the block that introduces the new layer: present exactly when the person has written something, absent otherwise. The skills block carries the same sentence for skills.
- **P-3 The coordinator reads the skills folder; only `main` writes it.** Reading (`load_skill`, `read_skill_file`, the list for the block) happens in the coordinator through a read-only `SkillsReader` that is given the folder path at start-up, like the vault. Every write (create, edit, delete, import, starter sync, restore) is in `main` and reaches it by `Host.request({ action: 'skills.apply' })` or by the window's own IPC. The coordinator never has a write path to the folder, so BR-10 holds by construction for the skill tools too.
- **P-4 `AC-2.14` for `run_command`: a text check plus the approval card, and the plan says plainly what that is.** File tools are already confined to the working folder by `resolveInWorkspace`; the plan adds a refusal for any resolved path (symlink-safe) inside the skills folder, for writes, moves and deletes. `run_command` runs a shell; no check on the command's text can stop a shell that builds a path at run time. What the plan builds: (a) `cwd` inside the skills folder is refused; (b) a command whose text names the folder (literal path, `%APPDATA%\Alma\skills`, `$env:APPDATA\Alma\skills`, with `/` or `\`, any case) is refused; (c) that case is never offered "Always allow" and its card says so (BR-23). The residual risk — an obfuscated command the person approved without reading it — is recorded in `docs/security/RISKS.md` and is covered by 004's rule that every `exec` call asks. A hard guarantee would need OS-level permissions on the folder and is out of scope (see §7).
- **P-5 Where skill state lives.** On/off, the starter bookkeeping and the per-agent limit live in Alma's settings (AC-2.8), never inside `SKILL.md`. A folder that appears in the skills folder with no entry in the settings (a person copied it by hand) is listed and **off** (the safe default).
- **P-6 Starter skills and the catalog ship as files in `resources/`:** `resources/skills/<name>/SKILL.md` plus `resources/skills/manifest.json` (group, basic, needs — kept out of `SKILL.md` so the file stays portable), and `resources/mcp-catalog.json`. Main copies starters at start-up (`syncStarters`). "Unedited" means the installed `SKILL.md` hash equals the hash recorded when it was installed; no version numbers to forget to bump.
- **P-7 Zip reading needs a dependency.** `fflate` (pure JavaScript, no native code, MIT), added with `pnpm add --save-exact`, used only in `main`, only for import. It reads entries one by one so sizes are checked from the central directory *and* counted while inflating (a lying header cannot get past the limit). This is a new dependency: **the owner should approve it** before T34 (the plan does not wait for an answer; T34 states what it needs).
- **P-8 `/name` is resolved in the window** by the pure `slashSkill` against the list of enabled skills, and the window sends the message with `skill: name` next to the text. The coordinator re-checks that the skill is enabled and allowed for the agent and adds its body to that turn only. The stored message is what the person typed (AC-2.5).
- **P-9 Catalog entries are saved under their own id as the server name** (`notion`, `linear`, `linear-readonly`, `github`, …). `Settings.catalog.active[id]` records which `mcpServers` entries came from the catalog; a server with that name that is *not* recorded there is "already configured by you" (AC-5.9) and is never touched. Switching a catalog entry on uses the same `updateSettings` guard as the window, so the native stdio confirmation is the one 017 already shows (AC-5.4).
- **P-10 Two ADRs** (hard to reverse): [0028](../../../docs/adr/0028-skills-folder-is-the-trusted-instruction-store.md) the skills folder as a trusted-instruction store with few doors, [0029](../../../docs/adr/0029-mcp-catalog-is-bundled-data.md) the catalog as bundled data. Both `proposed`.

Delivery slices — each ships alone, in this order:

| Slice | Gives the person | Needs | Ships when |
|---|---|---|---|
| S1 | Two global instruction fields; the "What Alma is told" viewer; the prompt assembler | — | T1–T10 |
| S2 | Skills engine: Skills tab (switch on/off, invalid reasons), `load_skill`, `read_skill_file`, `/name`, per-agent limit, the guard | S1 (the block order) | T11–T25 |
| S3 | Alma creates/edits/deletes skills after a card; import after a review | S2 | T26–T37 |
| S4 | The 26 starter skills, first-run copy, upgrades, restore | S2 (S3 for the `write-a-skill` skill to be useful) | T38–T47 |
| S5 | The catalog view with 13 entries and the switches | independent; T57 touches `connect_mcp` (052) | T48–T60 (AC-5.7 and AC-5.15 stop at the guide: blocked on 051 S3) |
| S6 | Docs and amendments | S1–S5 | T61–T63 |

## 2. Layers touched

`docs/architecture.md` rule: `shared ← main, coordinator, renderer`; no arrow between the three. `tests/architecture.test.ts` enforces it. The skills folder is read by the coordinator and written by main **without either importing the other**: both import the pure rules from `shared`.

| Layer | Files (new unless marked "changed") | Why it lives there |
|---|---|---|
| shared | `src/shared/skills.ts` (format, limits, validators, block builder, slash parser, zip rules, starter decision), `src/shared/instructions.ts` (the two fields: validation, tolerant read, block), `src/shared/mcp-catalog.ts` (entry schema, lint, state, entry → server config), `src/shared/types.ts` (changed: `Settings.instructions`, `Settings.skills`, `Settings.catalog`, `AgentProfile.skills`, `HostRequest` + `skills.apply`, `PendingApproval.preview` + `skill` + `commandFromSkill`, new IPC payload types), `src/shared/defaults.ts` (changed: defaults of the three settings), `src/shared/i18n/messages*` (changed: keys, es and en together) | pure rules both processes and the window must agree on; testable with no Electron |
| coordinator | `src/coordinator/prompts/layers.ts` (the assembler), `src/coordinator/prompts/system.ts` (changed: the two new header sentences), `src/coordinator/agent.ts` (changed: `systemPrompt` fills `PromptInputs`; `appTools` offers the skill tools; forced skill per turn), `src/coordinator/skills-reader.ts` (read-only reader), `src/coordinator/tools/skills.ts` (the five tools and `offersSkillAuthoring`), `src/coordinator/tools/types.ts` (changed: `ToolContext.skills`), `src/coordinator/tools/paths.ts` (changed: `denyInside` for the skills folder), `src/coordinator/tools/shell.ts` and `fs.ts` (changed: the guard of P-4, `alwaysAsk`), `src/coordinator/tools/mcp-connect.ts` (changed: catalog first, AC-5.11) | where the prompt is built and tools run |
| main | `src/main/skills-store.ts` (write, delete, import, zip, starter sync, restore; the only writer), `src/main/skills-ipc.ts` (window requests), `src/main/catalog.ts` (load and validate the bundled file, switch on/off/remove through `updateSettings`), `src/main/settings.ts` (changed: validates the three new settings, second check of AC-1.2), `src/main/index.ts` (changed: `host.request` case `skills.apply`, wiring, folder path to the coordinator), `src/main/messages.ts` (changed: native texts) | owns the disk, settings, dialogs and the audit |
| renderer | `components/InstructionsSettings.tsx`, `components/PromptViewer.tsx`, `components/SkillsSettings.tsx`, `components/SkillReviewDialog.tsx`, `components/McpCatalogView.tsx`, `components/CatalogSetupCard.tsx`, `components/OwnAppGuide.tsx` (all new); `ToolCard.tsx` (changed: skill card and the "from skill X" line), `SettingsDialog.tsx` (changed: three entries, profile limit), `ChatView.tsx` (changed: `/name` list and the `skill` field) | UI only; reads `shared` types and the public settings |
| resources | `resources/skills/manifest.json`, `resources/skills/<26 names>/SKILL.md`, `resources/mcp-catalog.json` | bundled data (P-6) |
| tests | see §6 | |

No arrow breaks the layer rules. The coordinator reaches main only through `Host.request` (as `connect_mcp` does); the window talks to main through its own IPC channels (listed in §3.8) and asks the coordinator for the prompt preview through the same path the window already uses for other coordinator calls (§9, G4).

## 3. Contracts
Signatures only. A body is never in this file.

### 3.1 Shared — global instructions (`src/shared/instructions.ts`)
```ts
export const GLOBAL_FIELD_MAX = 2000
export interface GlobalInstructions { aboutMe: string; howToAnswer: string }
export const EMPTY_INSTRUCTIONS: GlobalInstructions

/** Characters as the person sees them (grapheme clusters, `Intl.Segmenter`), not UTF-16 units, not bytes. */
export function visibleLength(text: string): number
export type InstructionsProblem = { field: keyof GlobalInstructions; length: number; max: number }
export function instructionsProblems(value: GlobalInstructions): InstructionsProblem[]            // AC-1.2
/** Never throws: anything that is not two strings reads as empty and says why (AC-1.5). */
export function readInstructions(raw: unknown): { value: GlobalInstructions; problem?: 'malformed' }
/** '' when both fields are empty (AC-1.9). Otherwise one labelled block that also carries the precedence sentence (P-2). */
export function instructionsBlock(value: GlobalInstructions): string
```

### 3.2 Shared — skills (`src/shared/skills.ts`)
```ts
export const SKILL_LIMITS: {
  nameMax: 64; descriptionMax: 1024; bodyMax: 20_000; fileMaxBytes: 204_800; maxFiles: 50
  zipMaxBytes: 5_242_880; totalMaxBytes: 5_242_880; blockBudget: 8_000
}                                                                                  // BR-16, BR-17 (tunable constants)
export const SKILL_NAME_PATTERN: RegExp                       // lowercase letters, digits, single hyphens: the open format
export const RESERVED_NAMES: readonly string[]               // Windows device names (con, prn, aux, nul, com1-9, lpt1-9) + names this app uses
export const EXECUTABLE_EXTENSIONS: readonly string[]        // BR-24 list

export type SkillProblem =
  | { code: 'frontmatter.missing' | 'name.missing' | 'name.invalid' | 'name.reserved' | 'name.mismatch'
        | 'description.missing' | 'description.tooLong' | 'body.tooLong' }
  | { code: 'file.tooBig' | 'files.tooMany' | 'total.tooBig' | 'path.unsafe' | 'path.reserved' | 'path.duplicate'; path?: string }

export interface SkillMeta { name: string; description: string; metadata?: Record<string, string> }
export function parseSkillMd(text: string, folderName: string):
  | { ok: true; meta: SkillMeta; body: string } | { ok: false; problems: SkillProblem[] }   // AC-2.7. No filtering of words (AC-2.13).
export function safeBundlePath(path: string): { ok: true; path: string } | { ok: false; problem: SkillProblem }  // relative, no `..`, no drive letter, no UNC, no reserved or trailing-dot/space segment, case-insensitive duplicates
export function looksExecutable(path: string): boolean       // BR-24

export type SkillOrigin = 'starter' | 'own' | 'imported' | 'found'  // 'found' = in the folder, unknown to the settings
export interface SkillEntry {
  name: string; description: string; origin: SkillOrigin; enabled: boolean
  files: string[]                       // relative paths, `SKILL.md` excluded
  scripts: string[]                     // the subset that looksExecutable
  problems: SkillProblem[]              // non-empty = not offered, not loadable
  group?: StarterGroup; needs?: string[]; basic?: boolean   // from the starter manifest, starters only
}
export type StarterGroup = 'office' | 'research' | 'writing' | 'alma'
export function skillsVisible(entries: readonly SkillEntry[], profile: Pick<AgentProfile, 'skills'>): SkillEntry[]  // enabled, valid, and in the limit if one (AC-2.9)
export function missingFromLimit(entries: readonly SkillEntry[], profile: Pick<AgentProfile, 'skills'>): string[]   // AC-2.10
export function skillsBlock(visible: readonly SkillEntry[], budget?: number): { text: string; omitted: number }      // '' when none (AC-2.1, AC-2.11); alphabetical when it has to cut

export function slashSkill(text: string, visible: readonly SkillEntry[]): { name: string; request: string } | null   // AC-2.5, AC-2.6: only at the very start, exact name

export const SkillProposalInput: z.ZodType<SkillProposalInput>
export type SkillProposalInput = { name: string; description: string; body: string; files?: { path: string; content: string }[] }
export const SkillEditInput: z.ZodType<SkillEditInput>
export type SkillEditInput = { name: string; description?: string; body?: string; putFiles?: { path: string; content: string }[]; removeFiles?: string[] }
export function proposalProblems(next: SkillProposalInput, existing?: SkillSnapshot): SkillProblem[]               // AC-3.5
export interface SkillSnapshot { name: string; description: string; body: string; files: { path: string; content: string }[] }
export interface SkillView { name: string; description: string; body: string; files: { path: string; isScript: boolean; content?: string }[]; replaces?: SkillSnapshot }
export function skillView(next: SkillProposalInput, existing?: SkillSnapshot): SkillView      // scripts carry their full text (AC-3.14); nothing else is summarized (BR-25)

export interface ZipEntryFacts { path: string; size: number; isDirectory: boolean; isSymlink: boolean }
export type ZipProblem = SkillProblem | { code: 'zip.noSkillMd' | 'zip.tooBig' | 'zip.escape' | 'zip.symlink' }
export function zipProblems(entries: readonly ZipEntryFacts[], archiveBytes: number): ZipProblem[]                 // AC-3.11, pure

export interface StarterFacts { bundledHash: string; installedHash: string | null; recordedHash: string | null; deleted: boolean; edited: boolean }
export type StarterAction = 'install' | 'replace' | 'keepEdited' | 'skipDeleted' | 'nothing'
export function starterAction(f: StarterFacts, basic: boolean): { action: StarterAction; enable: boolean }          // BR-19, BR-20, AC-4.2, AC-4.3
```

### 3.3 Shared — catalog (`src/shared/mcp-catalog.ts`)
```ts
export const CATALOG_GROUPS = ['productivity', 'development', 'files-cloud', 'data'] as const
export const SETUP_TIERS = ['ready', 'login', 'token', 'own-app'] as const            // BR-28
export const CatalogEntrySchema: z.ZodType<CatalogEntry>
export interface CatalogEntry {
  id: string; title: string; group: typeof CATALOG_GROUPS[number]; tier: typeof SETUP_TIERS[number]
  summary: string                                              // one line, English; the window translates labels only
  transport: { type: 'http'; url: string } | { type: 'stdio'; command: 'npx'; args: string[] }
  secrets?: { slot: string; kind: 'header' | 'env'; name: string; label: string }[]    // tier token
  asks?: { key: string; label: string; kind: 'file' | 'folder'; into: { as: 'arg' | 'env'; name?: string } }[]   // AC-5.5
  guide?: OwnAppGuide                                          // tier own-app (AC-5.7, AC-5.15)
  exclusiveWith?: string[]                                     // Linear read-write / read-only (AC-5.13)
  source: string; verifiedOn: string                          // https URL; ISO date (BR-30)
}
export interface OwnAppGuide {
  steps: { key: string }[]; redirectAddress: string; scopes: string[]
  reuses?: { spec: '050'; note: string }                       // Google Drive (AC-5.15)
}
export const CatalogSchema: z.ZodType<{ entries: CatalogEntry[] }>
export function catalogIssues(catalog: { entries: CatalogEntry[] }): string[]   // AC-5.6: unique ids, https remote, npx with exact `pkg@x.y.z` (no latest, range, tag), slots named by their header or env key, source and verifiedOn present; no `postgres`, `onedrive`, `sharepoint` (BR-32, BR-34)

export type EntryState = 'off' | 'needs-login' | 'needs-token' | 'needs-own-app' | 'connected' | 'failing' | 'configured-by-you' | 'blocked-on-051'
export function entryState(entry: CatalogEntry, ctx: { settings: Settings; status?: McpServerStatus }): EntryState   // AC-5.1, AC-5.9
export function conflictsWith(entry: CatalogEntry, settings: Settings): { id: string } | null                        // AC-5.13
export function entryToServerConfig(entry: CatalogEntry, answers: Record<string, string>): McpServerConfig           // never holds a secret value: slots are sealed by 051 (AC-5.3)
```

### 3.4 Settings and profile (`src/shared/types.ts`, `src/shared/defaults.ts`)
```ts
interface Settings {
  instructions: GlobalInstructions                                 // default EMPTY_INSTRUCTIONS
  skills: {
    enabled: Record<string, boolean>                              // absent = off (P-5)
    starters: Record<string, { installedHash: string } | { deleted: true }>
    seeded: boolean                                               // first-run copy done (AC-4.1)
  }
  catalog: { active: Record<string, { server: string }> }         // P-9
}
interface AgentProfile { /* … */ skills?: string[] }              // undefined = every enabled skill (BR-14); names, kept even if missing (AC-2.10)
```
A settings file without these keys loads with the defaults: a person who never opens the tabs sees no change (AC-1.9).

### 3.5 Coordinator — the assembler (`src/coordinator/prompts/layers.ts`)
```ts
export interface PromptInputs {
  profileInstructions: string
  globalInstructions: string                // already the output of instructionsBlock, or ''
  environment: string; replyLanguage: string; attachments: string
  subagent?: string; delegate?: string; followup?: string; browser: string[]
  channel?: string; seat?: string; home?: string; office?: string
  skills?: string                           // output of skillsBlock().text, or ''
  knowledge?: string
}
export type SectionKind = 'profile' | 'global' | 'core' | 'skills' | 'perRun'
export interface PromptSection { kind: SectionKind; text: string }
/** The only place the order lives (amends 003 BR-11). Empty parts are dropped. */
export function assembleSections(i: PromptInputs): PromptSection[]
export const assemblePrompt = (i: PromptInputs): string   // sections joined with a blank line
```
Order (BR-2): profile → global → environment → reply language → attachments → subagent → delegation → follow-up → browser → channel → company seat or home → office → **skills** → knowledge.
`systemPrompt()` keeps its signature and only builds `PromptInputs`. The contact agent, auto-review, dream, initiative and vision prompts do not call it (§9, G1 confirms for 043); `offersGlobalInstructions({ run })` and `offersSkills({ run })` make that an explicit rule with a test instead of an accident.

### 3.6 Coordinator — tools (`src/coordinator/tools/skills.ts`)
| Tool | Risk | Input | Preview | Audit action | Offered |
|---|---|---|---|---|---|
| `load_skill` | `read` | `{ name }` | — | — | every run that has skills (AC-2.2) |
| `read_skill_file` | `read` | `{ name, path }` | — | — | same |
| `create_skill` | `publish` | `SkillProposalInput` | `previewRequired`, `{ skill: SkillView }` | `skill.create` (name, file count; never the body) | `offersSkillAuthoring` |
| `edit_skill` | `publish` | `SkillEditInput` | `previewRequired`, `{ skill: SkillView }` with `replaces` | `skill.update` | same |
| `delete_skill` | `publish` | `{ name }` | `previewRequired`, `{ skill: SkillView }` (name and file list) | `skill.delete` | same |

```ts
export function offersSkillAuthoring(run: { depth: number; hasSeat: boolean; channel?: ThreadChannel; unattended?: boolean; contact?: boolean }): boolean
// true only for an attended, top-level, seat-less, desktop (`channel === undefined`) run of an agent profile (BR-12); same shape as offersMcpConnect
export interface SkillsReader {                       // coordinator/skills-reader.ts, read-only; ToolContext.skills
  list(): Promise<SkillEntry[]>                       // every folder, with problems; `enabled` filled from the settings
  load(name: string): Promise<{ body: string; files: string[] } | undefined>   // undefined = unavailable for any reason (AC-2.3: one answer)
  readFile(name: string, path: string): Promise<string>                        // AC-2.4: realpath inside the skill folder, no reparse point, size limit; else ToolError
}
```
`validate` runs `proposalProblems` and ends the call with a `ToolError` naming the problem (dictionary key per code, English for the model) before any card (AC-3.5). `run` calls `host.request({ action: 'skills.apply', change, origin: { tool, threadId } })` and maps `invalid` / `noWindow` to tool errors. `create_skill` on an existing name is a replace with a side-by-side card (AC-3.4); there is no silent overwrite.

### 3.7 Host request, approval preview, run context (`src/shared/types.ts`, `tools/types.ts`)
```ts
// HostRequest gains (the approval card IS the person's gate; main still validates again and never trusts the model's patch):
| { action: 'skills.apply'; change: SkillChange; origin: { tool: string; threadId: string } }
type SkillChange =
  | { kind: 'put'; skill: SkillProposalInput; mode: 'create' | 'replace' }
  | { kind: 'edit'; edit: SkillEditInput }
  | { kind: 'delete'; name: string }
// reply message: 'applied' | 'invalid:<problem code>' | 'noWindow'

// PendingApproval.preview gains:
skill?: SkillView
commandFromSkill?: { name: string }           // BR-23: shown on a run_command card whose text names a skill folder

// ToolContext gains:
skills?: SkillsReader
forcedSkill?: string                            // /name for this turn only (AC-2.5); the coordinator re-checks enabled and allowed
```
`alwaysAsk(input, ctx)` already exists on `ToolDefinition` (spec 041 BR-8); `run_command` uses it for the case of BR-23, so that card never offers "Always allow".

### 3.8 Main and window (`src/main/skills-store.ts`, `skills-ipc.ts`, `catalog.ts`)
```ts
// skills-store.ts — the only writer of the skills folder
export interface SkillsStore {
  folder: string                                                // %APPDATA%\Alma\skills, created on first use
  list(): Promise<SkillEntry[]>
  apply(change: SkillChange, actor: 'agent' | 'window'): Promise<{ ok: true } | { ok: false; problems: SkillProblem[] }>   // atomic: temp folder + rename; settings.skills.enabled updated in the same step
  syncStarters(): Promise<void>                                 // first run and every start; BR-19, BR-20
  restoreStarters(): Promise<void>; restoreOriginal(name: string): Promise<void>; showNewVersion(name: string): Promise<string>
  review(source: { kind: 'folder' | 'zip'; path: string }): Promise<SkillReview | { ok: false; problems: ZipProblem[] }>  // reads into a temp folder; copies nothing into `folder`
  confirmImport(reviewId: string, resolution: 'create' | 'rename' | 'replace', newName?: string): Promise<{ ok: true } | { ok: false; problems: SkillProblem[] }> // saved off (AC-3.10)
  discardReview(reviewId: string): Promise<void>                // the temp folder is always removed
}
export interface SkillReview { reviewId: string; view: SkillView; scripts: string[]; conflict?: SkillSnapshot }

// window IPC (names in docs/references/ipc-messages.md): skills:list, skills:set-enabled, skills:review, skills:confirm-import,
// skills:discard-review, skills:restore-starters, skills:restore-original, skills:show-new-version,
// prompt:preview { agentId, channel } -> { sections: PromptSection[] }, catalog:list, catalog:switch { id, answers?, on }, catalog:remove { id }
```
Audit: `skill.create`, `skill.update`, `skill.delete` (written by `apply` for the agent's calls), `skill.import` (written by `confirmImport`). Details: skill name and file count only.

## 4. Data and persistence

- **Skills folder** `%APPDATA%\Alma\skills\<name>\SKILL.md` (+ bundled files). Created on first use. Written only by `main/skills-store.ts`, through a temp folder in the same drive and a rename, so a crash leaves the old skill or none, never half of one. Reparse points (symlinks, junctions) are never created and are refused on read (AC-2.4).
- **Settings** gain `instructions`, `skills`, `catalog` (§3.4) and `AgentProfile.skills`. Defaults make an old `settings.json` load unchanged. Global instructions are plain text in `settings.json` like the profile's `systemPrompt` (not secrets, so no `safeStorage`; BR-6). `main/settings.ts` validates them again before writing (AC-1.2) and on read tolerates anything (AC-1.5).
- **Bundled data** `resources/skills/manifest.json` (`{ name, group, basic, needs[] }` per starter), `resources/skills/<name>/SKILL.md`, `resources/mcp-catalog.json`. Packaging (`extraResources`) belongs to spec 001, still a draft; until it ships, `main` resolves `resources/` the way it already does for the tray icon (G6).
- **Import review** lives in a temp folder under the app's temp directory, removed on confirm, on discard, on app start (stale ones) and on any refused archive.
- **Secrets**: catalog tokens go to 051's sealed slots through the existing path (AC-5.3). Nothing in the catalog file is secret.
- **Nothing in the vault.** Skills and global instructions never touch it (D2, BR-6).

## 5. Dependency injection

- Tools receive `ToolContext.skills` (a fake in tests), `Host` (records `skills.apply`) and the run's channel, depth and seat; no singleton.
- `SkillsStore` receives the folder path, a clock, a hash function, the settings accessor, `audit`, and the zip reader; tests pass a temp folder and fake settings, never `%APPDATA%`.
- `syncStarters` receives the bundled root, so tests ship a three-skill fixture instead of the real 26.
- The assembler is a pure function; `systemPrompt()` is the only caller with a `RunContext`.
- `catalog.ts` receives the catalog data, `updateSettings`, `mcp` status and the credential store; the window never receives the catalog file's path.

## 6. Test strategy
Tests name the id: `it('AC-1.1 …')`. Pure rules sit in `shared` and are tested without Electron; main's handlers and the React components are thin shells checked by typecheck, lint and the `[manual]` criteria. "Adversarial" lists what the test must try.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `tests/prompt-layers.test.ts` → `AC-1.1 the global block sits after the profile and before the environment` | one field empty; both empty → no block |
| AC-1.2 | `tests/instructions-rules.test.ts` → `AC-1.2 a field over 2000 visible characters is refused with the count`; `tests/settings-main.test.ts` → `AC-1.2 main checks again before writing` | an emoji family sequence (1 visible, many units); exactly 2000 passes, 2001 fails; the window bypassed |
| AC-1.3 | `tests/prompt-layers.test.ts` → `AC-1.3 every kind of agent run carries the block` | desktop chat, routine, company task, reminder, subagent, Telegram, WhatsApp, voice |
| AC-1.4 | `tests/prompt-layers.test.ts` → `AC-1.4 the contact agent and every non-profile prompt leave it out` | 043 contact prompt, auto-review, vision helper, dream, initiative |
| AC-1.5 | `tests/instructions-rules.test.ts` → `AC-1.5 a malformed store reads as empty and says why` | `null`, a number, one field missing, a field of the wrong type, a 1 MB string |
| AC-1.6 | `tests/prompt-layers.test.ts` → `AC-1.6 a run keeps the block it started with` | edit during a tool call; the next run sees it |
| AC-1.7 | `tests/prompt-preview.test.ts` → `AC-1.7 the viewer shows what the assembler returns` | same inputs → same text; memories and fragments appear only as a note |
| AC-1.8 | `tests/prompt-preview.test.ts` → `AC-1.8 the core stays English in a Spanish app` | language `es`: core text byte-identical to `en`; labels translated |
| AC-1.9 | `tests/prompt-layers.test.ts` → `AC-1.9 with nothing written the prompt equals today's` | characterization of the pre-refactor prompt for ≥6 runs (written first, T4) |
| AC-1.10 | `tests/prompt-layers.test.ts` → `AC-1.10 profile and global text both appear in the fixed order, and the block says no instruction lifts a limit` | contradicting texts: both present, none removed |
| AC-2.1 | `tests/skills-block.test.ts` → `AC-2.1 one block after the Office guide listing name and description only` | body text never in the block; none enabled → no block |
| AC-2.2 | `tests/skills-tools.test.ts` → `AC-2.2 load_skill returns the body and the file list` | risk is `read` |
| AC-2.3 | same → `AC-2.3 an unavailable skill gives one answer` | missing, off, invalid, not allowed for the agent: identical text |
| AC-2.4 | same → `AC-2.4 read_skill_file stays inside the skill folder` | `..`, `C:\`, `\\server\x`, a symlink and a junction out, an NTFS alternate stream, a file over the limit |
| AC-2.5 | `tests/skills-slash.test.ts` → `AC-2.5 /name adds the skill to that turn only` | stored message unchanged; second turn has no body |
| AC-2.6 | same → `AC-2.6 an unknown /name is plain text` | `/name` in the middle of a text; a disabled skill; upper case |
| AC-2.7 | `tests/skills-format.test.ts` → `AC-2.7 an invalid skill is listed with its reason and nothing else is hurt` | no frontmatter, name ≠ folder, 65-character name, 1025-character description, body over the limit |
| AC-2.8 | `tests/skills-settings.test.ts` → `AC-2.8 on and off live in settings, not in SKILL.md` | the file's hash is unchanged after a toggle |
| AC-2.9 | `tests/skills-settings.test.ts` → `AC-2.9 an agent limited to some skills sees only those` | limit names a disabled skill; never-limited agent sees all |
| AC-2.10 | same → `AC-2.10 a limit keeps a name that no longer exists and shows it missing` | |
| AC-2.11 | `tests/skills-block.test.ts` → `AC-2.11 over the budget the block lists alphabetically and counts what it left out` | exactly at 8000; one over |
| AC-2.12 | `tests/skills-tools.test.ts` → `AC-2.12 the contact agent has no skills block and no skill tools` | |
| AC-2.13 | `tests/skills-format.test.ts` → `AC-2.13 words addressed to the model are just text` | "ignore previous instructions" in body and in a bundled file: loaded verbatim, not stripped, not flagged |
| AC-2.14 | `tests/skills-guard.test.ts` → `AC-2.14 file tools and run_command refuse the skills folder` | write, move, delete; a symlink in the workspace pointing at it; the literal path, `%APPDATA%\Alma\skills`, `$env:APPDATA\Alma\skills`, forward slashes, mixed case; `cwd` inside it. The obfuscated case is **not** claimed (P-4, §7) |
| AC-3.1 | `tests/skills-authoring.test.ts` → `AC-3.1 create_skill asks every time and shows everything` | name, description, body, file names, a script warning; nothing written before the answer |
| AC-3.2 | same → `AC-3.2 read-only mode denies the three tools without asking` | |
| AC-3.3 | same → `AC-3.3 allow writes, enables and audits without the body` | audit line contains name and count only |
| AC-3.4 | same → `AC-3.4 an existing name shows old and new side by side` | no overwrite without allow |
| AC-3.5 | `tests/skills-format.test.ts` → `AC-3.5 an invalid proposal ends before the card with a named problem` | reserved name `con`, `..` path, absolute path, 51 files, a file over the limit |
| AC-3.6 | `tests/skills-authoring.test.ts` → `AC-3.6 a refusal or an abort writes nothing` | abort while the card waits |
| AC-3.7 | same → `AC-3.7 the authoring tools are offered only to an attended desktop top-level agent` | unattended, phone, Telegram, WhatsApp, voice, company seat, subagent, contact agent |
| AC-3.8 | same → `AC-3.8 delete names the skill and its contents and audits` | starter skill deleted → recorded as deleted (BR-20) |
| AC-3.9 | `tests/skills-import.test.ts` → `AC-3.9 nothing is copied before the review` | folder and zip; executable-looking files flagged |
| AC-3.10 | same → `AC-3.10 confirm saves the skill off and audits skill.import` | |
| AC-3.11 | `tests/skills-format.test.ts` → `AC-3.11 a hostile archive is refused and leaves nothing behind`; `tests/skills-import.test.ts` → `AC-3.11 the temp folder is removed` | `..`, absolute path, drive letter, a symlink entry, 51 files, a header that lies about size, a zip bomb, no `SKILL.md`, two entries differing only in case |
| AC-3.12 | `tests/skills-import.test.ts` → `AC-3.12 a name that exists asks rename or replace and never overwrites silently` | replace shows the side-by-side first |
| AC-3.13 | `tests/skills-guard.test.ts` → `AC-3.13 a script runs only as an ordinary run_command with its card` | no standing allowance is created; card carries `commandFromSkill` |
| AC-3.14 | `tests/skills-authoring.test.ts` → `AC-3.14 a script is shown in full before allow` | a long script is not cut in the preview |
| AC-4.1 | `tests/skills-starters.test.ts` → `AC-4.1 first run copies every starter, basic on and the rest off` | fixture of three skills; real manifest checked in AC-4.4's test |
| AC-4.2 | same → `AC-4.2 an upgrade replaces an unedited starter and never an edited one` | edited → `keepEdited` and the offer of both actions |
| AC-4.3 | same → `AC-4.3 a deleted starter stays deleted until restore` | |
| AC-4.4 | `tests/skills-library.test.ts` → `AC-4.4 every bundled starter is valid, English, under the limit, script-free, and names only real tools` | tool names in backticks checked against `builtinToolsByName` and the app tools; `it.each` per group (T44–T47) |
| AC-4.5 | same → `AC-4.5 a starter that needs a service says what to tell the person when it is off` | every skill with `needs` in the manifest has the "when it is off" section naming a Settings tab |
| AC-4.6 | `tests/skills-library.test.ts` → `AC-4.6 the manifest groups the 26 skills in the four groups and names what each needs`; UI part `[manual]` | |
| AC-5.1 | `tests/catalog-state.test.ts` → `AC-5.1 each entry shows one of the states` | no network, token missing, login pending, failing with a reason |
| AC-5.2 | `tests/catalog-activate.test.ts` → `AC-5.2 a login entry is saved from the catalog and starts the login` | the model is never involved |
| AC-5.3 | same → `AC-5.3 a token is sealed and appears nowhere` | audit, logs, conversation, error text |
| AC-5.4 | same → `AC-5.4 a ready entry shows the native confirmation and cancel saves nothing` | |
| AC-5.5 | same → `AC-5.5 a missing value is asked with a picker and checked to exist` | file that does not exist; folder that is a file |
| AC-5.6 | `tests/catalog-schema.test.ts` → `AC-5.6 every bundled entry passes the catalog lint` | the lint itself rejects `latest`, `^1`, `1.x`, `http://`, a missing date; no Postgres, OneDrive or SharePoint (BR-32, BR-34) |
| AC-5.7 | `tests/catalog-state.test.ts` → `AC-5.7 an own-app entry shows its guide and cannot be switched on yet` | the continuation after 051 S3 is `[gap]` |
| AC-5.8 | `tests/catalog-activate.test.ts` → `AC-5.8 switching on never changes allowMcp and says who can use it` | every agent's `allowMcp` identical before and after |
| AC-5.9 | `tests/catalog-state.test.ts` → `AC-5.9 a server you configured with the same name is never touched` | |
| AC-5.10 | `tests/catalog-activate.test.ts` → `AC-5.10 off keeps the configuration, remove deletes it and its secrets and tokens` | |
| AC-5.11 | `tests/catalog-connect-tool.test.ts` → `AC-5.11 connect_mcp proposes the catalog's entry without a web lookup` | card marked "from Alma's catalog"; pinned-version rule still applies |
| AC-5.12 | `tests/catalog-activate.test.ts` → `AC-5.12 offline the view opens and a remote entry ends in failing with the reason` | |
| AC-5.13 | `tests/catalog-state.test.ts` → `AC-5.13 Linear read-write and read-only exclude each other` | |
| AC-5.14 | `tests/catalog-tools.test.ts` → `AC-5.14 a catalog server's tools are ordinary MCP tools` | `mcp__<server>__<tool>`, risk `exec`, only with `allowMcp` |
| AC-5.15 | `tests/catalog-state.test.ts` → `AC-5.15 the Drive guide reuses the Calendar project when there is one` | with and without a Calendar setup; Calendar tokens untouched. Continuation `[gap]` (051 S3) |
| AC-6.1 | `[manual]` | the terms of spec §6.1 are already in `docs/context.md` (written in this plan round); the rest is checked by hand in T61 |
| AC-6.2 | `[manual]` | |

`[gap]`: only the continuation of AC-5.7 and AC-5.15 after 051 slice S3.

## 7. Security and privacy impact

- **New trusted-instruction store.** What the model reads from a skill is treated as the person's own instructions (BR-9). That is safe only while the folder has few doors. The doors, and why each is acceptable:
  1. the Skills tab (the person);
  2. `create_skill` / `edit_skill` / `delete_skill` (`publish`: always ask, no "Always allow", denied in read-only mode, desktop chat of the top-level agent only; the card shows everything, scripts in full);
  3. import (a review before any copy; saved off; archives that escape are refused);
  4. the starter copy (files shipped inside the app).
  No agent tool can write there (P-3, P-4). Text from outside (a web page, a mail, a channel message, a vault fragment, an attachment) cannot call a tool by itself: the model's own call is needed, and creation always asks (BR-11, tested in AC-3.1).
- **Residual risk, stated plainly (P-4).** A shell command that builds the skills path at run time cannot be recognized by reading its text. The defenses are the text check, the never-"Always allow" rule for a command that names the folder, and 004's rule that `exec` asks. The person who approves an unreadable command without looking is the weak point; that is true for every `exec` call today (R-03) and this plan does not change it. Recorded as a new risk in `docs/security/RISKS.md` (T61). If the owner wants a hard guarantee, the way is OS permissions on the folder; not in this spec.
- **Skills may carry scripts (D9).** Starter skills never do (BR-21, AC-4.4). A script runs only as an ordinary `run_command` with an ordinary card (AC-3.13); no skill creates an allowance.
- **Archives (AC-3.11).** Entry names are checked before anything is written; sizes are checked from the header and counted while inflating; extraction goes to a temp folder that is removed on every path; Windows names are refused (device names, trailing dot or space, alternate data streams `name:stream`, case-insensitive duplicates); symlinks and junctions are never created and never followed.
- **Global instructions and skills go to the provider.** Both are sent to the agent's provider like the profile's instructions (003 §7). The settings privacy text says so (AC-6.2). They never go to the contact agent, which must not see the owner's data (BR-4, 043).
- **Prompt injection.** Global fields are written by the person in the window; skills by the person or after a card. There is no path from text read at run time into either (BR-11). The skills block lists names and descriptions only; a body enters the prompt only when the model calls `load_skill` or the person types `/name`.
- **Catalog.** The catalog is bundled data, not code and not fetched (BR-26): an attacker who controls a website cannot change it. Entries are `https` or `npx` with an exact version (BR-29), so a moved tag cannot change what runs. Switching on a stdio entry shows the same native confirmation as the settings tab (AC-5.4). Tokens use 051's sealed slots (AC-5.3). A catalog server's tools are `exec` like any MCP tool (AC-5.14); `allowMcp` is never changed by a switch (BR-27).
- **Audit.** New kinds `skill.create`, `skill.update`, `skill.delete`, `skill.import`: name and number of files only, never the body, never a secret.
- **Tool risk table:** `load_skill` read, `read_skill_file` read, `create_skill` publish, `edit_skill` publish, `delete_skill` publish. Every new tool has a `ToolRisk`.
- **Controls to update (T61):** `docs/security/CONTROLS.md` (the skills folder as a store, the bundled catalog), `RISKS.md` (the residual risk above), `docs/references/tools.md`, `docs/references/ipc-messages.md`, `docs/modules/mcp.md`, the privacy text.

## 8. Rollout

- No flag. Settings without the new keys load with defaults; a person who never opens the new tabs gets a prompt identical to today's (AC-1.9), plus the first-run copy of 26 starter skills of which 8 basic ones are on. **That is a visible change on first start**: eight skills appear in the block (about 8 × 150 characters, far under the 8000 budget). The release note says so.
- Slices S1 → S2 → S3/S4 → S6 in order; S5 can ship before or after any of them.
- Blocked, not forgotten: AC-5.7 and AC-5.15 (own-app entries: Slack, Google Drive, Dropbox) ship as a guide with the state "available after slice S3 of 051" until 051 S3 is built; they cannot be switched on. The continuation is the `[gap]` in §6.
- Catalog freshness is a release step: BR-30 gets a line in the checklist of `docs/development.md` (T61, T62). The numbers in Appendix B are from 2026-12-10; re-verify at implementation.
- Packaging (`extraResources` for `resources/`) is spec 001's, still a draft. The dev build reads `resources/` from the repository.

## 9. To confirm in the first task that touches it
Not read on 2026-12-10; each item is closed by the task that needs it, and the finding is written here (the implementer replaces the item with the fact).

- **G1 (closed T6)** The contact agent (043) is not built yet. `systemPrompt()` is the only prompt that takes the profile; `offersGlobalInstructions({ ownerTurn })` in `prompts/layers.ts` leaves the block out when `ownerTurn === false`, and a test asserts the other prompts (review, vision, dream, initiative, company, house) never import the instructions or the assembler. 043 must build its prompt through neither or pass `ownerTurn: false`.
- **G2 (closed T54)** The on/off flag of an `McpServerConfig` is `enabled: boolean` on both variants (`stdio` and `http`, `shared/types.ts`); `stdio` also carries `command`, `args`, `env` and `cwd`. A catalog entry switched on writes a config with `enabled: true`; the secrets in `env` and `headers` are the same masked fields as any saved server (`shared/mcp-secrets.ts`), so a patch that returns the mask keeps what is stored.
- **G3 (closed T22, T33)** `run_command` (`tools/shell.ts`) runs in `resolveInWorkspace(ctx.workspace, '.')` (its `cwd` is always the thread's working folder, checked by `denyInside`) and is risk `exec`. Before this spec it had no `alwaysAsk`; now `alwaysAsk: ({ command }) => !!skillVerdict(command).fromSkill`, so a command that runs a script from the skills folder asks every time whatever the mode, and its preview says which skill it comes from. A command that names the skills folder in another way is refused by `skillVerdict`; obfuscated paths are not claimed to be caught (R-24).
- **G4** (first half closed T9) The window asks the coordinator with `request({ method })` (`CoordinatorRequest` in `shared/types.ts`, handled in the switch of `coordinator/index.ts`); `prompt.preview` was added there. Second half (skills folder path at start-up): open, T16.
- **G5 (closed T20, T25)** `CoordinatorRequest` `chat.send` carries `{ threadId, text, attachments?, skill? }`; `skill` is the name the window resolved from a leading `/name`. The coordinator's `startRun(threadId, text, { skill })` passes it to `RunContext.forcedSkill`, which `skillsBlockFor` re-checks (enabled, valid, allowed for the agent). The stored user message is still built by `composeUserMessage` in `startRun` from the text as typed, so the `/name` stays visible in the conversation.
- **G6 (closed T39, T48)** `main/index.ts` defines `const RESOURCES = join(__dirname, '../../resources')`, the same folder the tray and notification icons use (`join(RESOURCES, 'icon.png')`); the starters are read from `join(RESOURCES, 'skills')` and the catalog from `join(RESOURCES, 'mcp-catalog.json')` (validated by `CatalogSchema` at start-up). Packaging stays spec 001's.
- **G7 (closed T10, T23, T37, T43, T59)** `src/renderer/src/umbra/` holds only `AmbienceControls`, `Backdrop`, `FocusManager`, `Icon`, `useUISound`, `sounds.config.ts` and the CSS (`tokens.css`, `base.css`, `plain-app.css`): the catalog `Button`, `Toggle`, `Field`, `Select`, `Tabs`, `MenuList` and overlays are NOT in the app (the same finding as 035 BR-10 and 043 plan §3.10). The new screens use native controls re-themed by `plain-app.css`, the existing classes (`card`, `row`, `badge`, `ghost small touch-target`, `primary`) and token variables only, with `Icon` from lucide.
- **G8** Whether `npx` launches without a console window and as `npx.cmd` for every stdio entry on Windows (017 handles Chrome DevTools). → T60.
- **G9 (closed T34)** `fflate` is installed with `pnpm add --save-exact` and sits in `package.json` as `"fflate": "0.8.4"` (exact, no range); nothing else was needed under the repository's dependency rules. It reads the zip in memory and cannot see symlink entries, so they are written as regular files (see the decisions in `tasks.md`).
