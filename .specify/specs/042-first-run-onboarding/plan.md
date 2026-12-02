# 042 — Plan

Spec 042 is `ready` (all nine questions decided by the owner on 2026-12-02; no unchecked Open Questions). This plan changes none of §1 to §8 and decides no business rule. Where the spec leaves a technical detail open, §10 states the reading this plan builds on; the readings and data the owner should look at are in §12. Task ids are in `tasks.md`. UI parts name the `console-ui` and `umbra-ui` components and tokens; nothing is invented (§2 lists the one explicit extension).

## 0. Coordination

- **Mail screens wait for 049.** 049 is `draft` with 13 open questions; BR-8 says the mail step uses its accounts model. Everything else in this plan is independent of 049. The mail slice (S9) is last and is blocked until 049 is `ready` and its account channels (add, test, sealed password per account) are built; until then the mail step is absent from the step list (a build-time flag in `shared`, §3.2). Its label input follows 049's Q2 answer.
- **Dream and initiatives settings exist in code** (`src/shared/dream/settings.ts`, `src/shared/initiative/settings.ts`, `DreamCard` and `InitiativeCard` in the General tab). The steps only switch `dream.enabled` and `initiatives.enabled` through the same settings patch the cards use; they build nothing of 033 or 035. Per 033's own status the economy-model table may hold only a Meta row, so a person with no Meta key sees the "key missing" line of `dream.noModel` (reused, §12 R-8).
- **Shippable slices** (each leaves `pnpm run check:fast` green): S1 pure core in `shared`, S2 copy and the plain-language guards, S3 `main` persistence, S4 coordinator profile writes, S5 the shell and core screens, S6 provider and vault screens, S7 optional screens (without mail), S8 summary, greeting and General entry, S9 mail screens (after 049), S10 docs and close-out. Order of value if time is short: S1 to S3, S5, S6 (a working first answer), then S8, S4, S7.

## 1. Approach

All decisions are pure functions in `src/shared/onboarding/` (what is the next screen, where to resume, what a reopening shows, which memory lines to write and which to forget, which agents change after a provider choice, which notice the first chat shows, which words may appear where). `main` stores a small `onboarding` settings section and decides first-run by the absence of `settings.json`. The renderer is a thin shell of fixed screens that applies the pure functions and calls the same channels Settings calls (`settings:setApiKey`, `settings:update`, `pickFolder`, `defaultVaultPath`, the coordinator's `vault.init`, `models.list`-style test). The coordinator gains one request that writes the two profile lines through `KnowledgeBase`, and a flush when a vault first opens.

The plain-language requirement (BR-7) is enforced by data and tests, not by review alone: the screens are a typed list in `shared` (title key, body key, one kind of input, help keys for secrets, link data for providers) and three guard tests read that list and the dictionaries (parity, jargon table, one idea per screen).

**Rejected alternatives:** a model that conducts the onboarding (the owner chose fixed screens, Q8; it also needs a working key first); storing the name and purpose only in the `profile` of a new prompt input (Q3 chose memory lines so recall and «Lo que sabe Alma» work with no new mechanism); a separate wizard window (the main window with the existing `Backdrop` keeps focus, sound and theme in one place); detecting first run from a flag in `localStorage` (it would disagree with `settings.json` after a profile move; the file is the truth, as 006's legacy-profile move already treats it).

**ADR:** none. A settings section, one request and renderer screens are all reversible. **Dependencies:** none new.

## 2. Layers touched

| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | new `src/shared/onboarding/{settings,screens,flow,profile,providers,notice,jargon}.ts`; changed `types.ts` (`Settings.onboarding`, `CoordinatorRequest` +1), `defaults.ts`, `i18n/{es,en}.ts` + new `i18n/{es,en}/onboarding.ts` | pure rules used by main (sanitize), coordinator (profile plan) and renderer (flow, notice, summary); `shared` imports nothing |
| main | changed `src/main/settings.ts` (load: fresh install vs update; patch check for `onboarding`) | settings on disk; owns the first-run detection (file existence) |
| coordinator | changed `src/coordinator/index.ts` (the `onboarding.writeProfile` request; the flush when a vault is first opened); new `src/coordinator/onboarding.ts` (thin shell: reads the plan from `shared`, writes through `KnowledgeBase`, returns what it wrote) | memory lives behind `KnowledgeBase` |
| renderer | new `src/renderer/src/onboarding/{OnboardingView,Screen,StepDots,Tile,screens/*}.tsx` and `onboarding.css`; changed `App.tsx` (gate before the chat, hidden-start wait), `components/SettingsDialog.tsx` (General entry, `initialTab` links), `components/ChatView.tsx` (greeting or hint in the empty state) | UI only; no disk, no network |

No new arrow breaks `docs/architecture.md`: `shared/onboarding/*` imports only `shared` and `zod`; the renderer imports it (allowed: pure `shared`); the coordinator never imports the renderer. No new privileged IPC channel: the key goes through `settings:setApiKey`, folders through `pickFolder`, switches through `settings:update`; the one new message is a coordinator request, like `knowledge.forget`.

**UI components (BR-6, decided here).** The app has `Backdrop`, `Icon` (Lucide, md 24, stroke 1.75), `FocusProvider`/`FocusScope`/`useBack`, `useUISound`/`playUISound`, and `plain-app.css` re-theming native controls (`button.primary`, `button.ghost`, `button.switch` with `role=switch`, `input`, `.card`, `.badge`, `.field`, `.row`). It does not have the catalog's `Tile`, `ProgressBar`, `ControlHints`, `Field`, `Toggle`. Explicit extension, small and local: `Tile` (a glass `button` with `role=checkbox`, 44 px minimum, focus halo from `base.css`) and `StepDots` (a row with `role=progressbar`, `aria-valuenow`) in `onboarding/`, styled in `onboarding.css` with token variables only (`--surface-glass`, `--border-glass`, `--accent-solid`, `--text-primary`, `--text-secondary`, radii `card`/`sm`, spacing 8/16/24/32, glow tokens); the text inputs, switches and primary buttons are the app's native re-themed ones, as the dream and initiatives cards use them. No new color, spacing or sound.

## 3. Contracts

Signatures and types only.

### 3.1 Settings (`shared/onboarding/settings.ts`, `types.ts`)

```ts
export type OnboardingStatus = 'pending' | 'done'
export interface OnboardingProfile { name: string; purposes: PurposeTile[]; purposeText: string }   // non-secret answers, kept for resuming and reopening
export interface OnboardingSettings {
  status: OnboardingStatus                 // new install: 'pending'; an existing file with no section: 'done' (AC-1.2)
  screen: ScreenId                         // where to resume (AC-1.3)
  skipped: StepId[]                        // steps the person skipped (summary, AC-4.1)
  profile: OnboardingProfile
  written: { name: string; purpose: string }   // the exact memory lines last written, '' when none (AC-2.9)
}
export function defaultOnboardingSettings(): OnboardingSettings                            // pending, first screen
export function sanitizeOnboardingSettings(stored: unknown, firstRun: boolean): OnboardingSettings
//   stored absent: firstRun ? default (pending) : done. stored present but corrupt: pending at the first screen, never throws (AC-5.1)
export function acceptOnboardingPatch(previous: OnboardingSettings, patch: unknown): OnboardingSettings   // invalid field keeps previous (AC-5.4)
```

The section never holds a key, token or password (AC-5.2); `PublicSettings` carries it unchanged.

### 3.2 Screens and flow (`shared/onboarding/{screens,flow}.ts`)

```ts
export type StepId = 'welcome' | 'name' | 'purpose' | 'language' | 'provider' | 'vault' | 'mail' | 'telegram' | 'voice' | 'dream' | 'initiatives' | 'remote' | 'summary'
export type ScreenId =
  | 'welcome' | 'name' | 'purpose' | 'language'
  | 'provider-intro' | 'provider-choose' | 'provider-key'
  | 'vault'
  | 'mail-address' | 'mail-password'
  | 'telegram-bot' | 'telegram-user'
  | 'voice' | 'dream' | 'initiatives' | 'remote' | 'summary'
export type AskKind = 'none' | 'text' | 'choice' | 'multi' | 'secret' | 'switch' | 'folder'     // one per screen (AC-6.2)
export interface ScreenSpec {
  id: ScreenId; step: StepId
  titleKey: string; bodyKey: string                    // plain-language title and what the screen is for (AC-6.2)
  ask: AskKind
  inputs: readonly string[]                            // the setting fields it writes; never a host or a port (AC-6.6)
  secret?: { privacyKey: string }                      // required when ask === 'secret' (AC-6.5)
  tab?: SettingsTabId                                  // where the summary link of a skipped step goes (AC-4.1)
}
export const SCREENS: readonly ScreenSpec[]            // in order; the 'mail' screens are listed only when MAIL_STEP_AVAILABLE (until 049 is built)
export const MAIL_STEP_AVAILABLE: boolean
export function screensOf(step: StepId): readonly ScreenSpec[]
export function resumeScreen(s: OnboardingSettings): ScreenId                                   // unknown id -> first screen
export function nextScreen(from: ScreenId): ScreenId | 'end'
export function previousScreen(from: ScreenId): ScreenId | null
export function skipStep(s: OnboardingSettings, step: StepId): OnboardingSettings              // records it, moves to the first screen of the next step
export function skipAll(s: OnboardingSettings): OnboardingSettings                              // status done, writes nothing else (AC-1.4)
export function finish(s: OnboardingSettings): OnboardingSettings
export function reopen(s: OnboardingSettings): OnboardingSettings                              // first screen, keeps profile and written (AC-1.5)
export interface SummaryFacts { hasKey: boolean; vaultActive: boolean; mailAccounts: number; telegramOn: boolean; voiceOn: boolean; dreamOn: boolean; initiativesOn: boolean; memoryNotSaved: boolean }
export interface SummaryItem { step: StepId; state: 'set' | 'skipped' | 'not-saved'; tab?: SettingsTabId }
export function summaryOf(s: OnboardingSettings, facts: SummaryFacts): SummaryItem[]
export type FirstChatNotice = 'greeting' | 'no-key' | 'none'
export function firstChatNotice(input: { name: string; defaultAgentProviderHasKey: boolean }): FirstChatNotice     // AC-4.2
```

### 3.3 Profile, providers, copy guards (`shared/onboarding/{profile,providers,jargon}.ts`)

```ts
export const PURPOSE_TILES: readonly ['work', 'programming', 'home', 'organization', 'messages', 'content']
export type PurposeTile = (typeof PURPOSE_TILES)[number]
export const NAME_MAX = 60
export const PURPOSE_TEXT_MAX = 300
export function validateName(raw: string): { ok: true; value: string } | { ok: false; reason: 'empty' | 'too-long' }     // trims (AC-2.1)
export function validatePurpose(tiles: readonly string[], text: string): { ok: true; tiles: PurposeTile[]; text: string } | { ok: false; reason: 'too-long' }   // unknown tiles dropped
export function profileLines(profile: OnboardingProfile, language: Language, label: (tile: PurposeTile) => string): { name: string; purpose: string }   // '' when nothing to write
export function planProfileWrite(desired: { name: string; purpose: string }, written: { name: string; purpose: string }): { forget: string[]; add: string[] }   // AC-2.9; no change -> both empty (AC-1.5)
export const ONBOARDING_PROVIDERS: readonly ['meta', 'anthropic', 'xai', 'deepseek', 'vercel']      // BR-10; Meta first
export const PROVIDER_KEY_PAGE: Record<(typeof ONBOARDING_PROVIDERS)[number], string>               // https addresses; §12 R-7
export function agentsAfterProviderChoice(settings: Settings, provider: (typeof ONBOARDING_PROVIDERS)[number], keyPassedTest: boolean): Pick<Settings, 'agents' | 'approvals'> | null   // AC-2.6; null = touch nothing
export const JARGON: readonly string[]                                                              // API, token, IMAP, SMTP, OAuth, JSON, MCP, prompt, vault, ...
export const JARGON_ALLOWED: Record<string, readonly string[]>                                    // word -> key prefixes of the screens that explain it (AC-6.4)
```

### 3.4 Coordinator request (`shared/types.ts`)

```ts
// CoordinatorRequest, added next to `knowledge.forget`; answers { written: { name: string; purpose: string }; failed: Array<'name' | 'purpose'> }
| { method: 'onboarding.writeProfile' }
```

The request carries nothing: the coordinator reads `settings.onboarding` (already pushed to it), computes `planProfileWrite(profileLines(...), written)`, calls `KnowledgeBase.forget` for each line to forget (a "no match" answer is ignored, 009 AC-6.6) and the memory write for each line to add (a small public method on `KnowledgeBase`, named `rememberLine` here, wrapping the private `rememberNow` so only the 4000-character total applies; task T17), then patches `onboarding.written`. With no active vault it does nothing and answers the current `written`. It is also called by the flush when a vault first opens (§4). No model call, no tool, no `ToolRisk` (§7).

### 3.5 Copy deck: the plain-language texts that carry the owner's requirement

The rest of the texts are written by `implementer` under the guards of §6 (the spec's §6 lists the key families). The texts below are the reference register: second person, short sentences, the thing explained before the thing asked, no jargon outside the screen that explains it. Spanish is rioplatense, English is US English.

- `onboarding.key.whatIs.title` — Primero, una clave / First, a key
- `onboarding.key.whatIs.body` — Para contestarte, Alma se conecta a un «modelo»: la inteligencia que piensa las respuestas. Cada empresa que ofrece uno te da una clave, un código largo que funciona como una contraseña y le dice que Alma tiene tu permiso. La conseguís en la página de esa empresa, con tu cuenta. Usarlo puede tener un costo, que te cobra esa empresa. La clave es tuya: no se la des a nadie. / To answer you, Alma connects to a “model”: the intelligence that thinks up the answers. Each company that offers one gives you a key, a long code that works like a password and tells it Alma has your permission. You get it on that company's website, with your account. Using it may cost something, billed to you by that company. The key is yours: do not share it with anyone.
- `onboarding.provider.where` — ¿Dónde la consigo? / Where do I get it?
- `onboarding.provider.openPage` — Abrir la página de {provider} / Open {provider}'s page
- `onboarding.provider.steps.<provider>` — 1. Entrá con tu cuenta, o creá una. 2. Buscá la sección «API keys» (claves). 3. Creá una clave nueva y copiala. 4. Volvé acá y pegala. / 1. Sign in with your account, or create one. 2. Look for the “API keys” section. 3. Create a new key and copy it. 4. Come back here and paste it. (generic form; refined per provider once §12 R-7 is checked)
- `onboarding.provider.key.privacy` — Se guarda cifrada en esta computadora y solo se usa para hablar con esa empresa. Podés saltear este paso y hacerlo después. / It is saved encrypted on this computer and only used to talk to that company. You can skip this step and do it later.
- `onboarding.provider.testFailed` — No pude comprobar esta clave. Fijate que la hayas copiado entera y que tengas internet. Si querés, guardala igual y probá después. / I could not check this key. Make sure you copied all of it and that you are online. If you like, save it anyway and try later.
- `onboarding.mail.password.title` — La contraseña para Alma / A password for Alma
- `onboarding.mail.password.body` — No uses tu contraseña de siempre. Tu proveedor de mail te deja crear una «contraseña de aplicación», una especial para que Alma lea y mande mails por vos. Buscala en la seguridad de tu cuenta, creala y pegala acá. / Do not use your usual password. Your mail provider lets you create an “app password”, a special one so Alma can read and send mail for you. Look for it in your account's security settings, create it and paste it here.
- `onboarding.mail.password.privacy` — Se guarda cifrada en esta computadora. Alma nunca manda un mail sin preguntarte antes. / It is saved encrypted on this computer. Alma never sends an email without asking you first.
- `onboarding.telegram.bot.body` — Para hablar con Alma desde Telegram necesitás crear un bot: abrí Telegram, escribile a «BotFather», pedile un bot nuevo y copiá el código (el «token») que te da. Pegalo acá. / To talk to Alma from Telegram you need to create a bot: open Telegram, message “BotFather”, ask for a new bot and copy the code (the “token”) it gives you. Paste it here.
- `onboarding.dream.body`, `onboarding.initiatives.body`, `onboarding.remote.body` — written from the facts of AC-3.2, AC-3.6 and AC-3.7, in the same register; the numbers (cap, quiet hours, daily limit) are placeholders filled from the settings defaults, never typed into the text.

## 4. Data and persistence

- **`settings.json`**: one new section `onboarding` (§3.1). `SettingsStore.load()` already returns the defaults when the file does not exist: that is the first-run signal. `sanitizeOnboardingSettings(stored, firstRun)` is called with `firstRun = !existsSync(settingsPath())`. An existing file with no `onboarding` key loads as `done` (AC-1.2). Progress is saved through `settings:update` after each screen (that write also creates the file on a fresh install, so a restart resumes).
- **Name and purpose** are non-secret personal data and are stored in the section (not encrypted, like every non-secret setting) and, once a vault exists, as two lines of `Alma/Recuerdos.md` (Q3). The section keeps them after the lines are written so a reopening can show the current values (§12 R-5).
- **Memory lines**: the exact text last written is in `written`, so a change forgets that line and adds the new one (AC-2.9). Nothing else in `Recuerdos.md` is read or touched.
- **Flush**: where the coordinator builds the `KnowledgeBase` for a newly active vault (`vault.init` and a changed `activeVault`; the exact place is located by T19), it runs the same write as `onboarding.writeProfile`, so a vault created later from the Vault view still receives the lines (AC-2.8).
- **Secrets**: unchanged slots; the onboarding writes them only through `settings:setApiKey` and, for mail, 049's account channel. Nothing is added to `ProviderSecrets`.
- **Migration**: none to run; old files load as `done`.

## 5. Dependency injection

- `shared` functions take plain data (settings, language, a `label(tile)` function, availability flags); no clock, no I/O.
- Coordinator shell `applyProfile(deps)` receives `{ settings: () => OnboardingSettings, knowledge: Pick<KnowledgeBase, 'forget' | 'rememberLine'>, patch: (next: OnboardingSettings) => void, audit }`; tests pass a fake knowledge base (an in-memory file) and a recorder.
- `SettingsStore` already receives `systemLocales`; tests build it on a temp `userData` (`mkdtempSync`) with and without a `settings.json`.
- The renderer shell receives `window.desktop` and `request`; there are no component tests (architecture §5), so every rule is in `shared`.

## 6. Test strategy

Tests name the id: `it('AC-1.1 …')`. Pure logic is in `src/shared/onboarding/` and tested there. The renderer has no component harness; its criteria are `[manual]` or covered through the pure functions they call.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `tests/onboarding-store.test.ts` → `AC-1.1 a new install loads pending`; `tests/onboarding-settings.test.ts` → `AC-1.1 first run is pending` | no file, empty file, file with `{}` |
| AC-1.2 | `tests/onboarding-store.test.ts` → `AC-1.2 an existing settings file loads done`; `tests/onboarding-settings.test.ts` → `AC-1.2 no section in an existing file is done` | file from an older version, a file with unrelated keys only |
| AC-1.3 | `tests/onboarding-flow.test.ts` → `AC-1.3 resume at the screen left, answers kept` | unknown screen id, screen of the unavailable mail step, `screen` of the wrong type |
| AC-1.4 | `tests/onboarding-flow.test.ts` → `AC-1.4 skip all marks done and keeps what was saved` | skip all on the first and last screen |
| AC-1.5 | `tests/onboarding-flow.test.ts` → `AC-1.5 reopen keeps the profile`; `tests/onboarding-profile.test.ts` → `AC-1.5 nothing changed writes nothing` | reopen while pending, reopen with an empty profile |
| AC-1.6 | [manual] (renderer glue: the gate waits for `window shown`); the pending or done decision it waits on is covered by AC-1.1 | `--hidden` start |
| AC-2.1 | `tests/onboarding-profile.test.ts` → `AC-2.1 name 1 to 60 after trimming` | empty, spaces only, 61 characters, 60 with surrounding spaces, emoji and accents, newline |
| AC-2.2 | `tests/onboarding-profile.test.ts` → `AC-2.2 purpose tiles and 300 characters`; `tests/onboarding-flow.test.ts` → `AC-2.2 a tile changes no setting and adds no screen` | unknown tile dropped, 301 characters, tiles only, text only, nothing |
| AC-2.3 | [manual] (`language` through the existing `settings:update`, 025 covers live change) | system locale `fr` |
| AC-2.4 | `tests/onboarding-providers.test.ts` → `AC-2.4 five chat providers, Meta first, no OpenAI`; `tests/onboarding-store.test.ts` → `AC-2.4 setApiKey during onboarding audits secret.set` | provider already has a key |
| AC-2.5 | `tests/onboarding-i18n.test.ts` → `AC-2.5 the failure text exists and is plain`; the retry and save-anyway behavior is [manual] | rejected key, offline |
| AC-2.6 | `tests/onboarding-providers.test.ts` → `AC-2.6 agentsAfterProviderChoice` | Meta chosen, key not tested, provider valid as reviewer, edited default agent, no default agent |
| AC-2.7 | [manual] (reuses `vault.init`, covered by 008); the default path text by `defaultVaultPath` | folder with files, cancelled picker |
| AC-2.8 | `tests/onboarding-memory.test.ts` → `AC-2.8 profile kept without a vault and written when one opens` | no vault, vault opened from the Vault view, name only |
| AC-2.9 | `tests/onboarding-profile.test.ts` → `AC-2.9 planProfileWrite replaces the previous line`; `tests/onboarding-memory.test.ts` → `AC-2.9 the line is written through KnowledgeBase, edited line tolerated, full file does not block` | line edited or deleted, dream replaced it, 4000 total full, purpose line of 300 characters plus prefix (no 300 limit) |
| AC-3.1 | `tests/onboarding-flow.test.ts` → `AC-3.1 every optional step can be skipped and none is on by default`; the same-confirmation part is [manual] | skip each step |
| AC-3.2 | `tests/onboarding-i18n.test.ts` → `AC-3.2 the dream text carries cap and model placeholders`; the switch starting off is covered by `tests/dream-settings.test.ts` | no key for any provider |
| AC-3.3 | [manual] (reuses `settings:setApiKey('telegram')`, 010) | skip |
| AC-3.4 | [manual] (reuses the Voice tab's patch and downloads, 019) | offline download |
| AC-3.5 | `tests/onboarding-flow.test.ts` → `AC-3.5 the mail step is unlisted until 049 is built`; the rest [manual] until 049 lands, then tests in 049's files cite 042 | unknown provider address, existing accounts, mail source untouched |
| AC-3.6 | `tests/onboarding-flow.test.ts` → `AC-3.6 turning initiatives on changes only enabled`; text by `tests/onboarding-i18n.test.ts` | |
| AC-3.7 | [manual] (a button that opens the tab) | |
| AC-4.1 | `tests/onboarding-flow.test.ts` → `AC-4.1 summary lists set, skipped and not saved with their tab` | everything skipped, vault skipped, memory not saved |
| AC-4.2 | `tests/onboarding-flow.test.ts` → `AC-4.2 first chat notice`; the display is [manual] | name without key, key without name, environment variable key |
| AC-5.1 | `tests/onboarding-settings.test.ts` → `AC-5.1 corrupted progress resumes at the first screen`; the other pure cases are the tests above | `null`, a string, a number, an array, a huge object |
| AC-5.2 | `tests/onboarding-store.test.ts` → `AC-5.2 a planted key and password appear nowhere` | scans saved `settings.json`, audit lines, captured logs |
| AC-5.3 | [manual] walk (keyboard only, mouse only, reduced motion, both languages, 1280×720 and maximized) via the `run` skill | |
| AC-5.4 | `tests/onboarding-settings.test.ts` → `AC-5.4 invalid fields keep previous`; `tests/onboarding-store.test.ts` → `AC-5.4 a patch cannot add keys` | unknown keys, secrets in the patch, wrong types |
| AC-6.1 | `tests/onboarding-i18n.test.ts` → `AC-6.1 every key in es and en with the same placeholders` | missing key, extra placeholder, English with `ñ` or accents |
| AC-6.2 | `tests/onboarding-screens.test.ts` → `AC-6.2 every screen has a title and a body key and one kind of input` | a screen with two kinds (negative fixture) |
| AC-6.3 | `tests/onboarding-providers.test.ts` → `AC-6.3 every provider has an https key page and steps`; `tests/onboarding-screens.test.ts` → `AC-6.3 the key explainer screen exists` | http address, empty address, missing steps key |
| AC-6.4 | `tests/onboarding-i18n.test.ts` → `AC-6.4 technical words appear only where they are explained` | a negative fixture text containing "IMAP" in a body |
| AC-6.5 | `tests/onboarding-screens.test.ts` → `AC-6.5 a secret screen has a privacy key` | negative fixture without it |
| AC-6.6 | `tests/onboarding-screens.test.ts` → `AC-6.6 no screen writes a host or a port` | negative fixture with `imapHost` |
| AC-6.7 | [manual] one run by a non-technical person, with the notes of where they hesitated | |

Negative fixtures follow the pattern of `tests/architecture.test.ts` so the three guards of group 6 are seen to fail.

## 7. Security and privacy impact

- **No new tool and no `ToolRisk`.** The onboarding adds no tool; the profile lines are written by code from the person's own typing, outside any model run, through `KnowledgeBase` (the same store `remember` writes). Nothing acts outward in the person's name.
- **Secrets.** Provider key, Telegram code and mail password go through the existing sealed channels; the section holds no secret (AC-5.2, test planted-secret scan). The screens use `type=password` and never put the value in state that is saved (the field is cleared after save).
- **New stored personal data:** name and purpose in `settings.json` (plain, like other settings) and as `Recuerdos.md` lines, which enter every system prompt and reach every provider the person uses. Update `docs/security/PRIVACY.md` in the same PR: what is stored, where, and that «Borrar mi historial» does not clear the profile (§12 R-5).
- **Audit:** `secret.set` for keys (existing); the profile write records counts only (no text) as an `onboarding.profile` entry of the same shape as other settings entries; the `settings.update` entry carries key names only (006 AC-3.7).
- **Weaker path?** Every switch the onboarding offers goes through the same settings patch and native confirmations as its tab (BR-3, AC-3.1); the remote step turns nothing on.
- **Links.** The provider key pages open in the system browser via the same `<a target=_blank rel=noreferrer>` pattern the search-key card uses; Alma sends nothing to them.
- `docs/security/CONTROLS.md` and `RISKS.md`: no change expected; T35 confirms.

## 8. Rollout

New installs see the onboarding at first open; updates see nothing new except "Show the welcome again" in Settings → General (Q1, Q2). The `onboarding` section has no off switch of its own: "Skip all" ends it. The mail screens appear when 049 is built (the flag `MAIL_STEP_AVAILABLE`, §3.2). First run after install: the window opens on the first screen in the system language (`es` or `en`, else `en`).

## 9. Slices and dependencies between tasks

S1 pure core → S2 copy and guards → S3 `main` persistence → S4 coordinator profile → S5 shell and core screens (needs S1 to S3) → S6 provider and vault screens → S7 optional screens → S8 summary, greeting, General entry → S9 mail (needs 049) → S10 docs and close-out. S4 can run beside S5. Details and test-first order in `tasks.md`.

## 10. Technical readings this plan builds on

- Screens vs steps: the person skips a step (a group of screens), goes back one screen, and the progress indicator counts steps (spec "Screen" and "step" in §5 header).
- `agentsAfterProviderChoice` patches the agent marked default (006 AC-5.1) and `approvals.reviewer.provider`, using the agents editor's provider-change reset (first Claude model for Anthropic, empty model otherwise, 006 AC-5.2).
- The step list builds from `SCREENS` and the flag, so a step can be added or hidden without touching the flow functions.
- Esc (or B) goes back one screen and does nothing on the first one.

## 11. Docs

`docs/security/PRIVACY.md` (the profile), `docs/references/settings.md` (the section), `docs/context.md` (term **Onboarding**, written with this plan), the specs of spec §7.1, `.specify/specs/README.md` (row updated with this plan).

## 12. Open items for the owner (none blocks the first slices; none is a business rule)

- **R-1 Five providers, not six (spec AC-2.4, BR-10).** The draft said "the six providers of the Proveedores tab". OpenAI cannot answer a chat (only images and transcription), so no default agent can use it and Q6's "switch the default agent" has no meaning for it. The spec now offers five. Veto: add OpenAI as a sixth card that only saves the key.
- **R-2 Reduced motion (AC-5.3).** The draft said the fade and shift stay under reduced motion; `umbra-ui` says every animation respects it. The spec now drops the shift and keeps a short opacity change.
- **R-3 "Working key" (AC-2.6, AC-4.2).** Switching the agents needs a key that passed the test (the test result is not saved). The greeting and the no-key hint use "the default agent's provider has a key (saved or from its environment variable)", since a key saved anyway is a saved key (AC-2.5) and a bad key is reported by the chat itself (005 AC-2.2).
- **R-4 The greeting is display only (AC-4.2).** It shows in the empty chat opened right after finishing and is not a message of any thread; it is gone after the first message and after a restart. Veto: store it as the first assistant message of a new thread.
- **R-5 The profile stays in the onboarding section.** Reopening needs the current name and purpose; reading them back from `Recuerdos.md` would break when the person edits the lines. «Borrar mi historial» does not clear them (it does not touch other settings either). Veto: clear them on erase.
- **R-6 Order.** The spec's order is kept (language after purpose). Moving the language screen right after the welcome would suit people whose system language is neither Spanish nor English; not done unasked.
- **R-7 Provider key page addresses are unverified.** No network was used to write this plan. Candidates to check and confirm before T-links: Anthropic `https://console.anthropic.com/settings/keys`, xAI `https://console.x.ai`, DeepSeek `https://platform.deepseek.com/api_keys`, Vercel AI Gateway `https://vercel.com/dashboard` (its AI Gateway section). **Meta (Muse): not known to this plan; the owner supplies it.** The test only checks that each is a non-empty `https` address; a wrong address would still pass it, so the owner's confirmation is the gate (task T10, human).
- **R-8 Dream step with no Meta key.** If the economy-model table has only a Meta row (033), a person with a key for another provider sees the existing "key missing" line while the switch can still be turned on. Reused as is; 033's table is not changed here.
- **R-9 Initial jargon list.** `JARGON` starts with: API, token, IMAP, SMTP, OAuth, JSON, MCP, prompt, vault, endpoint, webhook, embedding. The owner or the first non-technical walk (AC-6.7) extends it; the list only grows.
- **R-10 Mail label.** The label of the one account follows 049's Q2 (recommended there: the address). If 049 asks the person for a label, the mail screens get one more field.
- **R-11 Voice download size.** The voice screen shows progress but not a size, because the size is not written in any spec.
