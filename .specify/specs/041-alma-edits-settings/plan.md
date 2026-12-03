# 041 — Plan

<!-- Written 2026-12-02, spec `ready` (all 13 questions decided). Contracts and signatures, never logic. Builds on spec 052 slice 1 (see §2 "Reused from 052").
Amended 2026-12-03 for Q14 to Q17 (the owner's answers after the built slice, commit 3ce0d22): §1 (two new rejected options), §2 (rows), §3.1 and §3.2 (registry and policy additions), §3.6 (more staged secrets), new §3.7 (theme and the light Umbra tokens) and §3.8 (address settings and mail accounts), §4, §6 (rows for AC-1.3, 2.14 to 2.16, 3.6, 3.7, 4.3 to 4.5, 5.7, 5.9 to 5.12), §7, §8 (slices 8 to 10). What was built stays as it is; each amended point says what it changes in the built code. -->

## 1. Approach
Two app tools backed by one registry of settings in `shared`. `get_settings` (risk `read`) returns the public view minus the excluded sections. `update_settings` (risk `write`) takes a closed list of `{ setting, value }` changes, validates all of them with the registry's Zod schemas (all or nothing), previews old → new on the approval card, and applies through the host request `settings.apply` that 052 adds, so main runs the same guard as the window. "Always allow" (owner's Q1) is safe because a pure function, `sensitiveReasons(before, after)`, marks the sensitive changes: the tool declares it to the approval policy, which gets one new step (`alwaysAsk`) that forces a card with no "Siempre permitir" before the mode, `auto-review`, `alwaysAllowTools` and `autoApproveTools` are consulted. Main decides sensitivity again and shows the native dialog. Secrets never pass through the tool: the card holds a password field and the window talks to main directly. The four interface preferences are applied by an event from main to every open window.
Rejected: `publish` (the owner wants "Always allow"); a free-form `settings.patch` from the model (no schema, skips the dialog); moving the interface preferences into `settings.json` (a storage change with no visible effect, not decided; if wanted later it needs its own ADR). No ADR now: the registry and the new policy step are reversible.

**Amendment 2026-12-03.** Address settings and mail accounts reuse the same three pieces (registry ids, `sensitiveReasons`, the staged secret on the card); they add four sensitive reasons, a mail branch in main that calls the store functions the Mail tab calls, and a closed mail rule widened in `shared/mail`. The theme becomes a fifth field of `umbra.prefs`, not a wiring of `lib/ambience.ts` and `components/Ambience.tsx`.
Rejected for 2026-12-03: (a) wiring `lib/ambience.ts` and `Ambience.tsx` as they are (a second preferences key `ambience`, a second sound and music engine that would play over `useUISound`'s, and `data-motion` written as `on`/`off` against the umbra layer's `''`/`reduced`); the two files stay unused and their removal is a chore for after this spec, outside it; (b) a generic "mail patch" through `settings.update` (it would skip the label, limit and port rules that `SettingsStore.saveMailAccount` already runs); (c) sending the Home Assistant token to the coordinator with the tool call (it must come from the card through main). No ADR: no new dependency, format or provider; the theme key is one more field of an existing local store.

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | `src/shared/settings-registry.ts` (new: setting id → label key, Zod schema, section, secret slot, kind), `src/shared/settings-policy.ts` (from 052: gains `sensitiveReasons`, the Q2 and Q3 exclusions, the `agent` and `ui` kinds, the inverse change), `src/shared/settings-change.ts` (new: `SettingsChangeInput`, `applyChanges`, `changeView`, `inverseOf`), `src/shared/types.ts` (`PendingApproval.preview.settings`, `HostRequest` `ui.prefs`), dictionaries | pure rules used by coordinator, main and renderer (Constitution IV) |
| coordinator | `src/coordinator/tools/settings.ts` (new: both tools, `offersSettingsTools`), `src/coordinator/approval.ts` (`AuthorizationRequest.alwaysAsk`, a new step), `src/coordinator/tools/types.ts` (`ToolDefinition.alwaysAsk`), `src/coordinator/agent.ts` (passes it; offers the tools) | the tools and the one policy step |
| main | `src/main/index.ts` (`settings.apply` handler gains the full list, `ui.prefs` request, `settings:setApiKey` stays), `src/main/settings.ts` (Zod acceptors for the sections `update` does not validate), `src/main/messages.ts` (dialog kinds for the Q5 list) | owns settings, dialogs, audit |
| renderer | `ToolCard.tsx` (settings preview, secret field, always-allow note), `umbra/useUISound.ts` (a `applyPrefs` entry point used by the event), preload (`ui:prefs` channel) | the card and the preferences |

**Added 2026-12-03 (Q14 to Q17):**
| Layer | Files (changed unless marked new) | Why it lives there |
|---|---|---|
| shared | `settings-registry.ts` (the four address ids leave `EXCLUDED_IDS`, `mailAccounts` and `mailDefaultId` leave `excluded`, `mailSecrets` and `chat` stay; `ui.theme`; the URL schemas), `settings-change.ts` (targets `address`, `mailField`, `mailDefault`, the new `ChangeIssue` codes, mail slots in `secretSlotsOf`), `settings-policy.ts` (four reasons, four owed kinds, the split decision of `decideSettingsChange`), `settings-view.ts` (the address mask, the public mail list, the xAI base URL), `mail/accounts.ts` (`chatMayChange` widened, see §3.8), `ui-prefs.ts` and `UiPrefsPatch` (the `theme` field), dictionaries | pure rules used by coordinator, main and renderer |
| coordinator | `tools/settings.ts` (tool description: the new settings and what is not possible, the new issue keys; the staged-secret slots; `mustAsk` unchanged in shape) | the tool only; no new file, no new import of the mail module beyond `shared` |
| main | `index.ts` (`applySettingsChanges`: the address, mail and token branches and the owed dialog lines), `messages.ts` (four dialog texts), `settings.ts` (no new method expected: it calls `saveMailAccount`, `setMailDefault`, `setMailPassword` and the dialog's providers patch shape) | owns settings, dialogs, audit and the sealed store |
| renderer | `ToolCard.tsx` (password fields for the two new slot families), `umbra/useUISound.ts` (the `theme` preference and `data-theme`), `umbra/AmbienceControls.tsx` (the theme control), `umbra/tokens.css` and `umbra/plain-app.css` (light values, §3.7), the renderer entry (`useUISound.ts` already runs `apply()` when it is imported, so `data-theme` is set before React's first render as long as the entry imports it first; AC-5.10), dictionaries | the card, the tab and the look |

**Reused from 052 slice 1:** `HostRequest` `settings.apply`, `ToolContext.mcp`, `settings-policy.ts` (`confirmationsOwed`, `agentMayTouch`), `pinnedNpx` (AC-3.5), the remote-server dialog, `updateSettings`'s actor argument. 041 tasks that need them start after those 052 tasks.

## 3. Contracts
Signatures only.

### 3.1 Registry and changes (shared)
*(the block below is the 2026-12-02 plan; what the built code does differently is listed in the "Amended 2026-12-03" paragraph after it)*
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

**Amended 2026-12-03.** Facts about the built code that this amendment changes: the registry is the table `SETTINGS_REGISTRY` plus patterns for agents, MCP servers and `secret.<slot>`; `SECTION_STATUS` classifies each key of `Settings` as `registry`, `secret` or `excluded`; `EXCLUDED_IDS` lists the four address ids; `mailAccounts`, `mailDefaultId`, `mailSecrets` and `chat` are `excluded`. Changes:
```ts
// settings-registry.ts
export const EXCLUDED_IDS: readonly string[]            // becomes empty (Q14); delete it if nothing else uses it
// SECTION_STATUS: mailAccounts and mailDefaultId -> 'registry'-like, addressed only by the patterns below; mailSecrets, chat -> 'excluded' (Q15, Q16)
// new value ids (kind 'value'): providers.xai.baseUrl (http/https URL, not empty), home.externalUrl (http/https URL or ''), home.mode ('managed'|'external'), home.mirrored (boolean)
// new ui id: ui.theme  (z.enum(['dark','light']))
// new patterns, resolved like agents and servers:  mailAccounts.<accountId>.<field> with field in label|address|imapHost|imapPort|smtpHost|smtpPort ; mailDefaultId (value = an account id) ; secret.email:<accountId> ; secret.homeToken
// settings-change.ts
export type ChangeIssue = /* the nine above */ | { code: 'addAccount' | 'removeAccount'; setting: string }   // AC-2.15; the other new refusals reuse 'unknown' | 'excluded' | 'type' | 'bounds'
// An account that does not exist, a label failing 049's rule, a port outside 1..65535, a default naming no account, a malformed address -> 'unknown' | 'bounds' | 'type' as AC-2.14 says
```
`applyChanges` rebuilds `mailAccounts` whole (so the other accounts and fields keep their value) and sets `mailDefaultId`; for `providers.xai.baseUrl` it rebuilds `providers` in memory only so `sensitiveReasons` can compare; none of those two values is what main applies (§3.8). `changeView` shows the address with `maskAddress`, a mail field under the account's label, and `secret.email:<id>` and `secret.homeToken` as "will be replaced" lines like any slot. `inverseOf` returns the old value of an address, mail field or default, and nothing for a secret slot. The ids `agents.<id>...` and the rest are untouched.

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

**Amended 2026-12-03 (signatures; the exact id grammar is the implementer's, fixed by the tests below):**
```ts
export type SensitiveReason = /* the nine above */ | 'providerAddress' | 'homeAddress' | 'homeEngine' | 'mailConnection'
// ConfirmationOwed gains the same four kinds, for origin 'agent' only; `names` carry "<setting or account>: <old> -> <new>" with credentials inside an address masked
export const maskAddress: (address: string) => string          // user name and password inside a URL replaced by the fixed mask; used by the read tool, the card and the dialog (AC-1.3)
export type UiPrefsPatch = { sounds?: boolean; music?: boolean; volume?: number; motion?: boolean; theme?: 'dark' | 'light' }   // UiPrefsPatchSchema stays strict
```
`sensitiveDetails` also compares: `providers.xai.baseUrl` (reason `providerAddress`), `home.externalUrl` (`homeAddress`), `home.mode` and `home.mirrored` (`homeEngine`), and per account id the five connection fields address, `imapHost`, `imapPort`, `smtpHost`, `smtpPort` between the stored and the proposed `mailAccounts` (`mailConnection`); label and `mailDefaultId` are not compared (AC-3.7). A value written equal to the stored one is no change (AC-3.6).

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

**Amended 2026-12-03.** The built code does it through the stage that 052 added, not through `settings:setApiKey` directly: the card puts what the person typed in main's in-memory stage under `<threadId>|settings` (channel `mcp:stageSecrets`), keyed by slot name, and main takes it when it applies the change, so a refusal at the dialog drops it. Two slot families join the nine-plus-three provider slots, and the stage's input schema must accept their names: `email:<accountId>` (a mail password, stored with `SettingsStore.setMailPassword`, audit `secret.set` target `email:<id>` exactly as the Mail tab's own channel records it) and `homeToken` (the Home Assistant token, §3.8: it is not stored by main; main hands it to the home engine, which seals it through main as today). The audit of every slot stays the slot name or account id only (AC-4.5).

### 3.7 Theme and the light Umbra tokens (renderer and shared; Q17, AC-5.7, AC-5.9 to AC-5.11)
Skills loaded: `console-ui` (dark by default, light as an option, every motion or sound can be turned off, `data-theme` on `<html>`, preferences in `localStorage`) and `umbra-ui` (tokens are the source of truth, no loose hex in components, controls from the catalog).
- **Where the theme lives.** `umbra.prefs` gains `theme: 'dark' | 'light'` (default `dark`; anything else stored reads as `dark`). `useUISound.ts`'s `apply()` also sets `document.documentElement.dataset.theme`; the module already runs `apply()` on import, which is before React's first render. `WindowPrefs` and the two functions of `shared/ui-prefs.ts` carry the field (the patch maps `theme` to `theme`, the previous value answers the same way). The existing `data-motion` handling is not touched.
- **The tab control.** `AmbienceControls.tsx` (`AmbienceSettings`) gets a theme control in its «Apariencia» card above «Fondo en movimiento»: the same `Switch` row the file already defines (label `ambience.theme.label`, hint `ambience.theme.hint`; the two states are named by the existing `ambience.theme.dark` and `ambience.theme.light`), driven by a `setTheme` returned from `useUISound()`. It is a native button with `role="switch"` like its neighbours, so keyboard and gamepad focus, the `toggle-on`/`toggle-off` sound and the 44px (`--touch-min`) rule come from the existing styles. No new component, no color.
- **Light values of the Umbra tokens: an explicit extension of the design system.** Today `umbra/tokens.css` and `plain-app.css` have only dark values and `plain-app.css` pins `color-scheme: dark` and the lit button (`--btn-lit-bg`, `--btn-lit-fg`). Light values are added in `umbra/tokens.css` under `:root[data-theme='light']`, each taken from the light palette that `styles.css` already defines for `:root[data-theme='light']` (page `--bg #e9eef8`, text `--text #121a2e`, muted `--text-muted #5b6680`, accent `--accent #0068e0`, border `rgb(20 40 90 / .12)`, glass `rgb(255 255 255 / .4 to .7)`); the mapping is: `--bg-base`, `--text-primary`, `--text-secondary`, `--accent`, `--border-glass`, `--surface-glass*`; the lit button keeps its rule (it lights with the text color and its text is the page color, which is how the dark pair is built: `--btn-lit-bg` is the light theme's text value and `--btn-lit-fg` its page value) and `color-scheme` and the native `select` list follow the theme in `plain-app.css`. The implementer lists each token pair in the task and the owner's eye (AC-5.11) decides whether a pair is legible; where it is not, the value is adjusted in `tokens.css` only, never in a component. No loose hex in any component.
- **Not wired.** `lib/ambience.ts` and `components/Ambience.tsx` stay unused (rejected in §1); `DrawingEditor.tsx` and `vault/drawing.ts` already follow `data-theme`, so the Excalidraw canvas needs nothing. The Electron window `backgroundColor` stays dark; a light start may show a dark frame for an instant, which AC-5.10 checks and which is accepted unless the owner objects (main cannot read the window's `localStorage`).
- **Coordinator.** Never sees the theme (BR-14); `update_settings` reaches it through the same `ui.prefs` host request as the other four.

### 3.8 Address settings and mail accounts (shared, coordinator, main; Q14, Q15)
- **Reading (AC-1.3).** `settingsView` adds `baseUrl` to the xAI entry of `providers`, applies `maskAddress` to `home.externalUrl` and `baseUrl`, and adds `mailAccounts` as `{ id, label, address, imapHost, imapPort, smtpHost, smtpPort, isDefault, hasPassword }[]` (049's `PublicMailAccount`) built from `mailAccounts`, `mailDefaultId` and the presence (never the value) of `mailSecrets`. `readableSections()` lists `mailAccounts` (it carries the default) but never `mailSecrets` or `chat`. The tool description in `tools/settings.ts` stops saying that mail accounts and the address settings are not possible.
- **Deciding (BR-8, AC-3.3).** `decideSettingsChange` still returns `ok | invalid`, but its success shape is split so nothing with a key travels to `updateSettings`:
```ts
type SettingsDecision = { ok: true
  patch: Partial<Settings>                                    // registry sections only: no providers, no mail*
  providerAddress?: { xai: string }                           // the new base URL
  mail?: { edits: { id: string; fields: Partial<MailAccountInput> }[]; defaultId?: string }
  homeToken: boolean                                          // a token slot was listed: names only, the value is in the stage
  owed: ConfirmationOwed[]; secrets: string[] } | { ok: false; reason: 'invalid' }
```
- **Applying (main, `applySettingsChanges`).** In this order, each step a thin call: the native dialog for `owed` (one text per kind, `messages.ts`); `updateSettings(patch)`; for `providerAddress` the same public-shaped `providers` patch the dialog sends, built from `settings.getPublic()`, never from full settings; for `mail.edits` the full account input is rebuilt from the stored account plus the changed fields and handed to `SettingsStore.saveMailAccount(id, input)`, which re-runs 049's label, limit and unknown-id rules (a refusal there answers `invalid`) with the audit `settings.update` target `mailAccounts` and ids only; `setMailDefault`; for each slot in `secrets` the typed value from the stage to `setApiKey` (provider slots) or `setMailPassword` (`email:<id>`); for `homeToken` the typed value to the home engine through the request message the window's `home.connectExternal` becomes, with the stored `home.externalUrl` of that moment. The reply words stay fixed: `applied`, `applied:<empty slots>`, and for the token `home:connected` or `home:failed` appended; the explained error stays in the Home settings status and never reaches the model (the engine's own error text can hold the address).
- **Reply words (pure).** `settingsReply(emptySlots: string[], home?: 'connected' | 'failed'): string` in `settings-policy.ts` builds the fixed reply string main sends (`applied`, `applied:<slots>` with `;home:connected` or `;home:failed` appended); `tools/settings.ts` parses it with the same module, so the vocabulary lives once.
- **Mail rule.** `shared/mail/accounts.ts`'s `ChatAccountChange` and `chatMayChange` widen to `{ kind: 'field'; id; field: 'label' | 'address' | 'imapHost' | 'imapPort' | 'smtpHost' | 'smtpPort' } | { kind: 'default'; id } | { kind: 'add' | 'remove' | 'other'; setting }`, returning `{ ok: true, sensitive: boolean }` for the first two (`sensitive` true for every field but `label`) and `forbidden` for add, remove and any `other`. `changeIssues` and `sensitiveDetails` both call it, so the list lives once (049 AC-7.7). 049's test of the old rule (`chatMayChange`) changes in the task that widens it.
- **Mail's other rules** are reused, not copied: `validateLabel` for the label against the other accounts (self excluded), the port schema of `mail-channels.ts` (move the shared `port` schema to `shared/mail/accounts.ts` if both need it), `isComplete` unchanged.

## 4. Data and persistence
`settings.json` as today; `update` replaces whole top-level keys, so `applyChanges` returns whole rebuilt sections. Interface preferences stay in `localStorage` key `umbra.prefs`; no migration. The registry adds no stored data. Zod acceptors for `voice`, `email`, `telegram`, `whatsapp`, `background`, `privacy`, `chat`, `search`, `initiatives`, `instagram` are added to `SettingsStore.update` in the tasks that first need each section; a failure applies nothing.
**Amended 2026-12-03.** `settings.json` gains nothing: the address settings are fields it already has, and the mail accounts change through the store functions that already write them. `umbra.prefs` gains the `theme` field (§3.7), with no migration: a value that is missing or not `dark`/`light` reads as `dark`. The two old fields of `lib/ambience.ts` (key `ambience`) are never read. The window path's acceptors are not tightened by this amendment (that would change what the dialog accepts, which nobody asked for); the stricter address rules of AC-2.14 apply to the chat path through the registry schemas, which main runs again in `decideSettingsChange`.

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
| AC-5.7 | `tests/settings-change.test.ts` → `AC-5.7 ui.theme is a setting with the values dark and light` + `tests/settings-tools.test.ts` → `AC-5.7 the theme goes to the window and no window answers: nothing changes` (rewrites the built test `AC-5.7 there is no theme setting`, which no longer holds) | `light`, `dark`; `blue`, `''`, `1`; ordinary, so no forced card; the previous value comes back |
| AC-5.8 | `[manual]` | the walk of the spec |

**Added 2026-12-03 (the built tests above stay; rows below are new or rewritten):**
| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.3 | `tests/settings-tools.test.ts` → `AC-1.3 get_settings shows addresses and the mail list without a secret` | `http://user:pass@host` in `home.externalUrl` and in the xAI base URL (masked); a planted mail password and Home Assistant token (absent); `chat` absent; `section: 'chat'` and `'mailSecrets'` refused |
| AC-2.14 | `tests/settings-change.test.ts` → `AC-2.14 a malformed address, label, port or account id applies nothing` | `ftp://x`, `not a url`, `''` for the xAI base URL (refused) and for the Home Assistant address (accepted); label empty, 41 characters, a duplicate with other case and spaces, the account's own label (accepted); port 0, 65536, 993.5; unknown id; default naming no account |
| AC-2.15 | same → `AC-2.15 adding or removing a mail account is refused` | `mailAccounts.<new id>.address`, `remove: true` on an account, a sixth account |
| AC-2.16 | `tests/settings-change.test.ts` → `AC-2.16 the tool-activity switch is refused` + the existing `tests/chat-display-only.test.ts` › `AC-2.10 (040) …` stays green | `chat.showToolActivity`, `chat` whole; no `showToolActivity` outside the files 040's test allows |
| AC-3.6 | `tests/settings-policy.test.ts` → `AC-3.6 an address setting owes a native dialog` | each of the four; the same value written again owes none; credentials in the address are masked in the dialog line; origin `window` owes none (BR-10); a mixed ordinary and address call is sensitive (AC-2.11); the tool's `alwaysAsk` is true in `always-allow`, with a stored rule and with an agent's auto-approve (`tests/agent.test.ts` → `AC-2.10 …` gains the case) |
| AC-3.7 | same → `AC-3.7 mail connection fields owe a native dialog, label and default do not` | each of address, IMAP host and port, SMTP host and port; label alone and default alone are ordinary and may be always allowed; main decides again from the stored accounts (an account whose host changed while the card waited) |
| AC-4.3 | `tests/settings-tools.test.ts` → `AC-4.3 the Home Assistant token is a slot with no value and always shows the card` + `tests/settings-policy.test.ts` → `AC-4.3 the decision names the token slot and the reply is fixed words` (`decideSettingsChange` sets `homeToken` without any value; the pure `settingsReply` in §3.8 builds the words; the send to the engine is a shell, covered by AC-5.12) | a `value` on the slot (refused); empty field (address saved, `home:connected` absent); engine failure (`home:failed`, no address or token in the reply); stored "Always allow" present |
| AC-4.4 | `tests/settings-change.test.ts` → `AC-4.4 a mail password is a slot with no value` + `tests/settings-policy.test.ts` → `AC-4.4 the decision routes a mail password slot by account id and carries no value` (the call to `setMailPassword` and its audit line are the shell's, same as the Mail tab's channel, covered by AC-5.12) | unknown account id (stores nothing, 049 AC-7.5); empty field; a password in `value` (refused); a stored "Always allow" present |
| AC-4.5 | `tests/settings-tools.test.ts` → `AC-4.5 a typed secret appears nowhere` | a planted password, token and key through: success, dialog cancelled, failed connection, refused change; scanned in the tool input and result, the thread file, the approval record, the audit, the log and an error |
| AC-5.9 | `tests/ui-prefs.test.ts` → `AC-5.9 the theme is a field of the preferences with dark as the default` | missing, `'blue'`, `null` read as `dark`; `patchFromPrefs` answers only the keys asked; the volume and the other three keep their rules |
| AC-5.10 | `[manual]` | both languages; restart; the first frame; keyboard and gamepad focus on the control |
| AC-5.11 | `[manual]` | a screenshot of each listed screen in both themes, with an approval card and a modal open |
| AC-5.12 | `[manual]` | the walk of the spec, once in each language |

The renderer pieces (the card's password fields, the tab control, the token values) are thin shells checked by typecheck, lint and the manual rows; the decisions are the pure functions above.

Pure logic is in `shared` and tested there; the handler in `main`, `ToolCard.tsx` and the window event are thin shells checked by typecheck, lint and the manual criteria.

## 7. Security and privacy impact
`get_settings` is `read` and sends agent prompts, MCP commands, channel identifiers to the provider (a new disclosure: `docs/security/PRIVACY.md`). `update_settings` is `write` with a forced ask for sensitive changes (BR-8); a stored "Siempre permitir" therefore covers ordinary changes only, which is the residual risk recorded in the spec's note and §7. Two layers decide sensitivity (coordinator, main) from stored settings, never from the model's words; main's native dialog cannot be clicked by the page. No secret is an input, result, card text, log or audit field. Excluded sections are refused, not filtered. Docs to update in the implementation PR: `docs/security/RISKS.md` (a model can reconfigure the app; mitigations; the ordinary-change residual), `CONTROLS.md` (forced ask, native dialogs for model-originated changes), `PRIVACY.md`, `docs/modules/settings.md` (the "Asking Alma in chat does not change settings" line, tools for agents), `approvals.md` (new step), `docs/references/tools.md`, `ipc-messages.md`, `settings.md`.

**Amended 2026-12-03.** The new door is wider: a model can now ask to move where three kinds of stored secret go (the xAI key to another base URL, the Home Assistant token to another address, a mail password to other servers). Controls, all from stored values and never from the model's words: the forced card with no "Siempre permitir" (BR-8, decided in the coordinator and again in main); a native dialog that names the old and new value and that the page cannot click (AC-3.6, AC-3.7), which is the control that actually stops a hostile text; values typed on the card only, staged in main's memory and dropped on any refusal (AC-4.3 to AC-4.5); the read tool masking the user name and password inside an address (AC-1.3); fixed words only from main to the model, so an engine error holding an address does not reach it; label and default are the only mail fields that can change without the dialog, and neither moves a secret. Residual, to document: a person who allows the dialog without reading it. The window's own edits of these settings stay without a dialog (BR-10), as today. Docs for the implementation PR (added to the list above): `RISKS.md` (the three secret destinations and the controls), `CONTROLS.md`, `PRIVACY.md` (labels, addresses and hosts of mail accounts reach the provider through `get_settings`), `docs/modules/settings.md`, `docs/modules/app-shell.md` (the theme and its storage), `docs/references/ipc-messages.md` (the stage slots, the fixed reply words), `docs/references/tools.md` (tool description). The theme change touches no security document.

## 8. Rollout
No flag. The tools are offered per §3.3 once released; "Always allow" is offered on the first ordinary change card, with its note. Nothing changes for a person who never asks Alma to change a setting. The slices: (1) shared registry, policy and change functions with the forced-ask step; (2) the read tool; (3) the change tool for plain value settings with card and apply; (4) agents and MCP edits; (5) interface preferences; (6) secrets; (7) docs and manual walks. **Added 2026-12-03, after slice 7's code (slices 1 to 6 are built):** (8) the theme: preference, patch mapping, the tab control, `data-theme` at start; (9) the light values of the Umbra tokens and their manual check (AC-5.11); (10) address settings: registry, policy, dialog texts, the Home Assistant token; (11) mail accounts: the widened rule, the read view, the apply branch, the password slot; (12) the new docs and the manual walks AC-5.10 to AC-5.12. The order is 8, 9 first (nothing depends on the others and the owner can look at it), then 10, then 11. Nothing is offered differently to someone who never asks: the new settings only appear in the tool when asked and always on a card.
