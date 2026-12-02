# 041 — Plan

<!-- Written 2026-12-02, spec `ready` (all 13 questions decided). Contracts and signatures, never logic. Builds on spec 052 slice 1 (see §2 "Reused from 052"). -->

## 1. Approach
Two app tools backed by one registry of settings in `shared`. `get_settings` (risk `read`) returns the public view minus the excluded sections. `update_settings` (risk `write`) takes a closed list of `{ setting, value }` changes, validates all of them with the registry's Zod schemas (all or nothing), previews old → new on the approval card, and applies through the host request `settings.apply` that 052 adds, so main runs the same guard as the window. "Always allow" (owner's Q1) is safe because a pure function, `sensitiveReasons(before, after)`, marks the sensitive changes: the tool declares it to the approval policy, which gets one new step (`alwaysAsk`) that forces a card with no "Siempre permitir" before the mode, `auto-review`, `alwaysAllowTools` and `autoApproveTools` are consulted. Main decides sensitivity again and shows the native dialog. Secrets never pass through the tool: the card holds a password field and the window talks to main directly. The four interface preferences are applied by an event from main to every open window.
Rejected: `publish` (the owner wants "Always allow"); a free-form `settings.patch` from the model (no schema, skips the dialog); moving the interface preferences into `settings.json` (a storage change with no visible effect, not decided; if wanted later it needs its own ADR). No ADR now: the registry and the new policy step are reversible.

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | `src/shared/settings-registry.ts` (new: setting id → label key, Zod schema, section, secret slot, kind), `src/shared/settings-policy.ts` (from 052: gains `sensitiveReasons`, the Q2 and Q3 exclusions, the `agent` and `ui` kinds, the inverse change), `src/shared/settings-change.ts` (new: `SettingsChangeInput`, `applyChanges`, `changeView`, `inverseOf`), `src/shared/types.ts` (`PendingApproval.preview.settings`, `HostRequest` `ui.prefs`), dictionaries | pure rules used by coordinator, main and renderer (Constitution IV) |
| coordinator | `src/coordinator/tools/settings.ts` (new: both tools, `offersSettingsTools`), `src/coordinator/approval.ts` (`AuthorizationRequest.alwaysAsk`, a new step), `src/coordinator/tools/types.ts` (`ToolDefinition.alwaysAsk`), `src/coordinator/agent.ts` (passes it; offers the tools) | the tools and the one policy step |
| main | `src/main/index.ts` (`settings.apply` handler gains the full list, `ui.prefs` request, `settings:setApiKey` stays), `src/main/settings.ts` (Zod acceptors for the sections `update` does not validate), `src/main/messages.ts` (dialog kinds for the Q5 list) | owns settings, dialogs, audit |
| renderer | `ToolCard.tsx` (settings preview, secret field, always-allow note), `umbra/useUISound.ts` (a `applyPrefs` entry point used by the event), preload (`ui:prefs` channel) | the card and the preferences |

**Reused from 052 slice 1:** `HostRequest` `settings.apply`, `ToolContext.mcp`, `settings-policy.ts` (`confirmationsOwed`, `agentMayTouch`), `pinnedNpx` (AC-3.5), the remote-server dialog, `updateSettings`'s actor argument. 041 tasks that need them start after those 052 tasks.

## 3. Contracts
Signatures only.

### 3.1 Registry and changes (shared)
```ts
export type SettingId = string   // dotted: 'voice.enabled', 'language', 'agents.programador.model', 'mcpServers.chrome-devtools', 'ui.music'
export interface SettingDef { id: SettingId; labelKey: MessageKey; schema: z.ZodType; section: keyof Settings | 'ui'; kind: 'value' | 'agent' | 'mcp' | 'ui' | 'secret'; secretSlot?: SecretSlot }
export const SETTINGS_REGISTRY: readonly SettingDef[]        // one entry per setting the dialog changes, minus Q2 and Q3
export const SECRET_SLOTS: readonly ['anthropic','xai','deepseek','vercel','meta','openai','telegram','elevenlabs','email']
export const EXCLUDED: readonly string[]                      // Q2 and Q3: remote, companies, companySecrets, routines, vaults, activeVault, attachments.noticeAcknowledged, migration markers

export const SettingsChangeInput: z.ZodType<{ changes: { setting: SettingId; value?: unknown; remove?: true }[]; reason?: string }> // `value` absent for a secret
export type ChangeIssue = { code: 'unknown' | 'excluded' | 'type' | 'bounds' | 'addServer' | 'npx' | 'lastAgent' | 'defaultAgent' | 'secretValue'; setting: string }
export function changeIssues(settings: Settings, input: SettingsChangeInput): ChangeIssue[]   // AC-2.5, 2.13, 3.4, 3.5; all or nothing
export function applyChanges(settings: Settings, input: SettingsChangeInput): Partial<Settings>  // whole sections rebuilt so other fields keep their value (AC-2.4)
export interface ChangeView { setting: SettingId; labelKey: MessageKey; before?: string; after: string; secret: boolean; long?: boolean }
export function changeView(settings: Settings, input: SettingsChangeInput): ChangeView[]       // never a secret, truncates long text (spec §7)
export function inverseOf(settings: Settings, input: SettingsChangeInput): SettingsChangeInput  // AC-5.1, from the old values
```

### 3.2 Policy (shared)
```ts
export type SensitiveReason = 'stdio' | 'mcpRemote' | 'alwaysAllowMode' | 'alwaysAllowTools' | 'autoApprove' | 'runCommand' | 'allowMcp' | 'autoReview' | 'leaveReadOnly'
export function sensitiveReasons(before: Settings, after: Settings): SensitiveReason[]        // AC-3.1, 3.2; BR-8; empty = ordinary
export function confirmationsOwed(before: Settings, after: Settings, origin: 'agent' | 'window'): ConfirmationOwed[] // 052; gains the kinds below for origin 'agent'
// ConfirmationOwed adds: 'alwaysAllowMode' | 'alwaysAllowTools' | 'autoApprove' | 'runCommand' | 'allowMcp' | 'autoReview' | 'leaveReadOnly' (names the change)
export interface UiPrefsPatch { sounds?: boolean; music?: boolean; volume?: number /* 0..100, multiple of 5 */; motion?: boolean }
export const UiPrefsPatchSchema: z.ZodType<UiPrefsPatch>
```
The window keeps `origin: 'window'` and today's two dialogs (BR-10).

### 3.3 Tools (coordinator)
| Tool | Risk | Input | Preview | Audit |
|---|---|---|---|---|
| `get_settings` | `read` | `{ section?: string }` | none | generic `tool.run` |
| `update_settings` | `write` | `SettingsChangeInput` | `previewRequired: true`, `{ settings: ChangeView[]; sensitive: boolean; alwaysNote: boolean }` | `settings.update` by main with actor `agent`; the tool's own `auditAction: 'settings.change'` carries only counts and key names |

`update_settings` declares `alwaysAsk(input, ctx): boolean` = `sensitiveReasons(ctx.settings, applyChanges(...)).length > 0 || input touches a secret`. It runs `changeIssues` in `validate`; on `run` it re-reads the settings of that moment (they may have changed while the card waited), re-runs `changeIssues`, then `host.request({ action: 'settings.apply', ... })` for settings or `{ action: 'ui.prefs', patch }` for interface preferences. Offered by `offersSettingsTools(run: { depth: number; hasSeat: boolean; channel?: ThreadChannel; unattended?: boolean })`: desktop, attended, depth 0, no company seat (change tool); the read tool by `offersGetSettings` (every run of an agent).

### 3.4 Approval (coordinator)
```ts
// AuthorizationRequest gains:
alwaysAsk?: boolean   // set from ToolDefinition.alwaysAsk; the tool says the call must ask
```
New step in `authorize`, after the `blocked` check and before `memory`, `home`, `publish`, the agent's `autoApprove`, `alwaysAllowTools` and the mode: if `alwaysAsk`, ask the person with `allowAlways: false` and the reason `settingsTool.sensitiveNote` (never the reviewer). A call that does not set it takes the old path unchanged. Order of 004 BR-1 is amended in the implementation PR.

### 3.5 Host requests
```ts
// from 052:  { action: 'settings.apply'; patch; origin }  -> { ok, message: 'applied' | 'cancelled' | 'invalid' | 'noWindow' }
| { action: 'ui.prefs'; patch: UiPrefsPatch }   // -> { ok, message: 'noWindow' | JSON of the previous values (UiPrefsPatch), validated by the tool }
```
Main sends `ui:prefs.apply { id, patch }` to the window and waits (with a timeout) for `ui:prefs.applied { id, previous }`.

### 3.6 Secrets
The change tool lists `{ setting: 'secret.<slot>' }` with no value. The card renders one password field per slot from the preview; on Permitir the window calls `settings:setApiKey` itself (existing channel, audit `secret.set` with the slot), then answers the approval. The coordinator never receives the value. If the person allows with an empty field, the tool result says nothing was set.

## 4. Data and persistence
`settings.json` as today; `update` replaces whole top-level keys, so `applyChanges` returns whole rebuilt sections. Interface preferences stay in `localStorage` key `umbra.prefs`; no migration. The registry adds no stored data. Zod acceptors for `voice`, `email`, `telegram`, `whatsapp`, `background`, `privacy`, `chat`, `search`, `initiatives`, `instagram` are added to `SettingsStore.update` in the tasks that first need each section; a failure applies nothing.

## 5. Dependency injection
The tools receive `Host`, `ToolContext.settings` and the run's channel and depth; the approval policy receives `alwaysAsk` as data; main receives the settings store, `dialog`, `audit` and the window as it does today. Tests fake `Host` (records the action and answers `applied` or `cancelled`) and use `authorize` with a fake broker.

## 6. Test strategy
| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `tests/settings-tools.test.ts` → `AC-1.1 get_settings returns the public view without excluded sections` | planted MCP header, env value, key-shaped string, company password, `remote` |
| AC-1.2 | same → `AC-1.2 a planted secret appears nowhere` | thread, audit, log, result |
| AC-2.1 | same → `AC-2.1 the card lists each change old to new by label` | secret shown as "will be replaced"; long instructions truncated |
| AC-2.2 | same → `AC-2.2 an allowed change is applied and listed by name` | settings changed while the card waited |
| AC-2.3 | `tests/agent.test.ts` → `AC-2.3 a refused change applies nothing` | abort |
| AC-2.4 | `tests/settings-change.test.ts` → `AC-2.4 one field keeps the rest of its section` | every section of `Settings` |
| AC-2.5 | same → `AC-2.5 an invalid change applies nothing and names the setting` | unknown, wrong type, `language: 'fr'`, dream cap, port, excluded setting, volume 33 |
| AC-2.6 | `tests/agent.test.ts` → `AC-2.6 update_settings is denied in read-only mode; get_settings works` | |
| AC-2.7 | `tests/settings-tools.test.ts` → `AC-2.7 audits key names and approvalMode, never a secret` | |
| AC-2.8 | `tests/agent.test.ts` → `AC-2.8 an ordinary change asks and offers Siempre permitir` | `rememberAlwaysAllow` called with `update_settings` |
| AC-2.9 | same → `AC-2.9 an ordinary change runs without a card when already allowed` | each of: rule, agent auto-approve, `always-allow`, auto-review `allow` |
| AC-2.10 | same → `AC-2.10 a sensitive change always asks with no Siempre permitir` | in `always-allow`, in auto-review (reviewer not called), rule present, agent auto-approve present |
| AC-2.11 | `tests/settings-policy.test.ts` → `AC-2.11 a mixed change is sensitive as a whole` | |
| AC-2.12 | `tests/agent.test.ts` → `AC-2.12 after Quitar the next ordinary change asks again` | |
| AC-2.13 | `tests/settings-change.test.ts` → `AC-2.13 adding an MCP server is refused, editing and removing are accepted` | |
| AC-3.1 | `tests/settings-policy.test.ts` → `AC-3.1 stdio and always-allow owe the native dialog` | new, changed, re-enabled; moving away from `always-allow` owes none |
| AC-3.2 | same → `AC-3.2 each Q5 change is sensitive and owes a dialog` | one case per `SensitiveReason`; removing from `alwaysAllowTools` is ordinary |
| AC-3.3 | `tests/settings-tools.test.ts` → `AC-3.3 the tool uses settings.apply and never settings.patch` + `tests/settings-policy.test.ts` → `main decides again` | settings changed meanwhile |
| AC-3.4 | `tests/settings-change.test.ts` → `AC-3.4 remote access is refused` | `remote.enabled`, pairing, devices, `remote` as a whole |
| AC-3.5 | same → `AC-3.5 an unpinned npx edit is refused` | `@latest`, range |
| AC-4.1 | `tests/settings-tools.test.ts` → `AC-4.1 a secret is never an input and always shows the card` | extra `value` field refused; stored "Always allow" present |
| AC-4.2 | same → `AC-4.2 a key pasted in the text is not stored` | the model passes the pasted key as a value: refused |
| AC-5.1 | `tests/settings-change.test.ts` → `AC-5.1 inverseOf restores the old values` | a secret has no inverse; a list; a removed server |
| AC-5.2 | `tests/settings-tools.test.ts` → `AC-5.2 the change tool is not offered outside the desktop` | telegram, remote, voice, whatsapp, unattended |
| AC-5.3 | same → `AC-5.3 not offered to a company agent or a subagent; read tool still is` | |
| AC-5.4 | `tests/settings-change.test.ts` → `AC-5.4 interface preferences map to the window patch` + `tests/settings-tools.test.ts` → `no window answers: nothing changes` | volume 33, 105, -5; ambiguous "sound" |
| AC-5.5 | `tests/settings-policy.test.ts` → `AC-5.5 every section of Settings is classified` (a test fails when `Settings` gains a key the registry or the exclusions do not name) | |
| AC-5.6 | `[manual]` | one change of each kind in both languages |
| AC-5.7 | `tests/settings-tools.test.ts` → `AC-5.7 there is no theme setting` | `ui.theme` is unknown |
| AC-5.8 | `[manual]` | the walk of the spec |

Pure logic is in `shared` and tested there; the handler in `main`, `ToolCard.tsx` and the window event are thin shells checked by typecheck, lint and the manual criteria.

## 7. Security and privacy impact
`get_settings` is `read` and sends agent prompts, MCP commands, channel identifiers to the provider (a new disclosure: `docs/security/PRIVACY.md`). `update_settings` is `write` with a forced ask for sensitive changes (BR-8); a stored "Siempre permitir" therefore covers ordinary changes only, which is the residual risk recorded in the spec's note and §7. Two layers decide sensitivity (coordinator, main) from stored settings, never from the model's words; main's native dialog cannot be clicked by the page. No secret is an input, result, card text, log or audit field. Excluded sections are refused, not filtered. Docs to update in the implementation PR: `docs/security/RISKS.md` (a model can reconfigure the app; mitigations; the ordinary-change residual), `CONTROLS.md` (forced ask, native dialogs for model-originated changes), `PRIVACY.md`, `docs/modules/settings.md` (the "Asking Alma in chat does not change settings" line, tools for agents), `approvals.md` (new step), `docs/references/tools.md`, `ipc-messages.md`, `settings.md`.

## 8. Rollout
No flag. The tools are offered per §3.3 once released; "Always allow" is offered on the first ordinary change card, with its note. Nothing changes for a person who never asks Alma to change a setting. The slices: (1) shared registry, policy and change functions with the forced-ask step; (2) the read tool; (3) the change tool for plain value settings with card and apply; (4) agents and MCP edits; (5) interface preferences; (6) secrets; (7) docs and manual walks.
