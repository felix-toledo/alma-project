# 042 — Tasks

<!--
One task = one failing test, then the minimum code. `implementer` takes one at a time, top to bottom.
Check a box only when the named test passes and `pnpm run check:fast` is green (a [manual] or human task says so and has no test).
Tests live in `tests/`; pure logic in `src/shared/onboarding/`. UI tasks load the `console-ui` and `umbra-ui` skills first, use only token variables and the components of plan §2, and end with a manual run via the `run` skill (the renderer has no component tests).
Slices S1 to S10 are in plan §9; each leaves `pnpm run check:fast` green and changes nothing the person sees until S5 wires the gate.
-->

## S1 — Pure core in `shared`

- [x] **T1** (AC-1.1, AC-1.2, AC-5.1, AC-5.4) Test `tests/onboarding-settings.test.ts` › `AC-1.1 first run is pending`, `AC-1.2 no section in an existing file is done`, `AC-5.1 corrupted progress resumes at the first screen` (null, string, array, huge object, unknown screen id), `AC-5.4 invalid fields keep previous` fails → `src/shared/onboarding/settings.ts` (`OnboardingSettings`, default, `sanitizeOnboardingSettings(stored, firstRun)`, `acceptOnboardingPatch`) plus the type and default in `types.ts` and `defaults.ts`
- [x] **T2** (AC-6.2, AC-6.5, AC-6.6) Test `tests/onboarding-screens.test.ts` › `AC-6.2 every screen has a title and a body key and one kind of input`, `AC-6.5 a secret screen has a privacy key`, `AC-6.6 no screen writes a host or a port`, each with a negative fixture seen failing (a screen with two kinds, a secret screen without privacy, one writing `imapHost`) → `src/shared/onboarding/screens.ts` (`SCREENS`, `ScreenSpec`, `StepId`, `ScreenId`, `MAIL_STEP_AVAILABLE = false`, `screensOf`, step to tab map; verify tab ids against `Tab` in `SettingsDialog.tsx`: providers, email, telegram, voice, remote, general; the vault goes to the Vault view)
- [x] **T3** (AC-1.3, AC-3.5) Test `tests/onboarding-flow.test.ts` › `AC-1.3 resume at the screen left, answers kept`, `AC-3.5 the mail step is unlisted until 049 is built` (resume on a mail screen while unlisted goes to the next listed screen; unknown id to the first) fails → `src/shared/onboarding/flow.ts` (`resumeScreen`, `nextScreen`, `previousScreen`)
- [x] **T4** (AC-1.4, AC-1.5, AC-3.1, AC-3.6) Test `tests/onboarding-flow.test.ts` › `AC-1.4 skip all marks done and keeps what was saved`, `AC-1.5 reopen keeps the profile`, `AC-3.1 every optional step can be skipped and none is on by default`, `AC-3.6 turning initiatives on changes only enabled` (the function that builds the patch for the initiatives and dream switches) fails → `skipStep`, `skipAll`, `finish`, `reopen` and the two switch-patch builders in `flow.ts`
- [x] **T5** (AC-2.1, AC-2.2) Test `tests/onboarding-profile.test.ts` › `AC-2.1 name 1 to 60 after trimming` (empty, spaces only, 61, 60 with surrounding spaces, accents, newline), `AC-2.2 purpose tiles and 300 characters` (unknown tile dropped, 301, tiles only, text only, nothing) fails → `src/shared/onboarding/profile.ts` (`PURPOSE_TILES`, `NAME_MAX`, `PURPOSE_TEXT_MAX`, `validateName`, `validatePurpose`)
- [x] **T6** (AC-2.9, AC-1.5) Test `tests/onboarding-profile.test.ts` › `AC-2.9 planProfileWrite replaces the previous line`, `AC-1.5 nothing changed writes nothing`, plus `profileLines` in both languages (a purpose line longer than 300 characters is valid, only the 4000 total matters) fails → `profileLines` and `planProfileWrite` in `profile.ts`
- [x] **T7** (AC-2.4, AC-6.3) Test `tests/onboarding-providers.test.ts` › `AC-2.4 five chat providers, Meta first, no OpenAI`, `AC-6.3 every provider has an https key page and steps` (http, empty and missing-steps negative fixtures) fails → `src/shared/onboarding/providers.ts` (`ONBOARDING_PROVIDERS`, `PROVIDER_KEY_PAGE` with the candidates of plan §12 R-7 marked unverified)
- [x] **T8** (AC-2.6) Test `tests/onboarding-providers.test.ts` › `AC-2.6 agentsAfterProviderChoice` (Meta chosen, key not tested, edited default agent, no default agent, Anthropic gets its first Claude model and the others an empty model, the reviewer follows) fails → `agentsAfterProviderChoice` in `providers.ts`; read `SettingsDialog.tsx` agents editor and `defaults.ts` for the reset rule, do not copy logic from the component
- [x] **T9** (AC-4.1, AC-4.2) Test `tests/onboarding-flow.test.ts` › `AC-4.1 summary lists set, skipped and not saved with their tab` (everything skipped, vault skipped, memory not saved), `AC-4.2 first chat notice` (name without key, key without name, key from an environment variable, neither) fails → `summaryOf` and `firstChatNotice` in `flow.ts`
- [ ] **T10** [human] The owner confirms the key page address of each of the five providers and supplies the Meta (Muse) one (plan §12 R-7); `implementer` then replaces the candidates in `PROVIDER_KEY_PAGE`. Tick this only on the owner's answer. No test.

## S2 — Copy and the plain-language guards

- [x] **T11** (AC-6.1, AC-2.5) Test `tests/onboarding-i18n.test.ts` › `AC-6.1 every key in es and en with the same placeholders` (missing key, extra placeholder, English with `ñ` or accents, English equal to Spanish; the key list is built from `SCREENS` plus the families of spec §6), `AC-2.5 the failure text exists and is plain` fails → `src/shared/i18n/{es,en}/onboarding.ts` registered in `es.ts` and `en.ts`, with the copy deck of plan §3.5 and the keys of the spec, plus `settings.general.reopenOnboarding`
- [x] **T12** (AC-6.4) Test `tests/onboarding-i18n.test.ts` › `AC-6.4 technical words appear only where they are explained` (a negative fixture with "IMAP" in a body fails) fails → `src/shared/onboarding/jargon.ts` (`JARGON`, `JARGON_ALLOWED`); write the texts of every remaining screen (welcome to remote, summary) in the register of plan §3.5 until it passes
- [x] **T13** (AC-3.2, AC-3.6) Test `tests/onboarding-i18n.test.ts` › `AC-3.2 the dream text carries cap and model placeholders`, `AC-3.6 the initiatives text carries quiet-hours and daily-limit placeholders` fails → the dream and initiatives body keys with `{cap}`, `{provider}`, `{model}`, `{from}`, `{to}`, `{limit}` (values come from the settings defaults and the dream status, never typed into the text)

## S3 — `main` persistence

- [x] **T14** (AC-1.1, AC-1.2) Test `tests/onboarding-store.test.ts` › `AC-1.1 a new install loads pending`, `AC-1.2 an existing settings file loads done` (temp `userData`, no file; file from an older version; empty file) fails → `src/main/settings.ts` calls `sanitizeOnboardingSettings(stored.onboarding, !existsSync(settingsPath()))` in `load()`
- [x] **T15** (AC-5.4) Test `tests/onboarding-store.test.ts` › `AC-5.4 a patch cannot add keys` (unknown keys, a secret in the patch, wrong types) fails → the `onboarding` branch of the `settings:update` patch uses `acceptOnboardingPatch`
- [x] **T16** (AC-5.2, AC-2.4) Test `tests/onboarding-store.test.ts` › `AC-5.2 a planted key and password appear nowhere` (scan the saved `settings.json`, the audit lines and captured logs after `setApiKey` and a progress write), `AC-2.4 setApiKey during onboarding audits secret.set` fails or is seen to fail against a deliberately broken variant → fix whatever leaks; add nothing if it already passes after the broken-variant check

## S4 — Coordinator: the profile lines

- [x] **T17** (AC-2.9) Test `tests/knowledge.test.ts` › `AC-2.9 (042) a memory line is written with only the 4000 total` (a 400-character line is accepted, one that breaks the total fails with `tool.kb.memoryFull`) fails → a small public method on `KnowledgeBase` that wraps the private `rememberNow` without the tool's 300-character schema (the tool's schema in `tools.ts` is unchanged)
- [x] **T18** (AC-2.9, AC-2.8) Test `tests/onboarding-memory.test.ts` › `AC-2.9 the line is written through KnowledgeBase, edited line tolerated, full file does not block`, `AC-2.8 profile kept without a vault` (fake knowledge base, no vault answers the current `written`, counts-only audit) fails → `src/coordinator/onboarding.ts` (`applyProfile(deps)`) and the `onboarding.writeProfile` request in `types.ts` and `index.ts`
- [x] **T19** (AC-2.8) Test `tests/onboarding-memory.test.ts` › `AC-2.8 written when a vault first opens` (vault opened by `vault.init` and by a changed `activeVault`; name only; nothing pending writes nothing) fails → call `applyProfile` where the coordinator builds the `KnowledgeBase` for a newly active vault (locate it in `src/coordinator/index.ts`; do not duplicate the write)

## S5 — Shell and core screens (UI: `console-ui` + `umbra-ui`)

- [ ] **T20** (AC-1.1, AC-1.2, AC-1.6) Glue, no new logic: `App.tsx` shows `OnboardingView` instead of the chat while `settings.onboarding.status === 'pending'` and the window is shown (wait for the shown signal on a `--hidden` start), with the `Backdrop` already behind; typecheck, lint and a manual run on a fresh `userData` (the `run` skill; launch an isolated copy with its own `userData`, never kill the person's instance)
- [ ] **T21** (AC-5.3) Build `onboarding/{OnboardingView,Screen,StepDots,Tile}.tsx` and `onboarding.css` per plan §2: one `FocusScope`, `useBack` (Esc or B back one screen), glass card, fade and 12 px shift in 320 ms with `--ease-out` (shift dropped under reduced motion), `StepDots` with `role=progressbar`, `Tile` as a `role=checkbox` button, primary button `--accent-solid` with white text, 44 px targets, `playUISound('page-transition')` between screens, token variables only; typecheck, lint and a manual run (keyboard only, mouse only, reduced motion)
- [ ] **T22** (AC-2.1, AC-2.2, AC-2.3) Name, purpose and language screens in `onboarding/screens/`: validation through `validateName` and `validatePurpose` (no logic in the component), progress saved with `settings:update` after each screen, `language` saved through the existing patch with the text switching live; manual run in both languages

## S6 — Provider and vault screens (UI)

- [ ] **T23** (AC-2.4, AC-2.5, AC-2.6, AC-6.3) `provider-intro` (what a key is), `provider-choose` (five cards, Meta preselected, saved badge reused from the Providers tab) and `provider-key` ("Where do I get it?" with the link and the numbered steps, password input, "Test" through the same models call as `useModels`, plain failure line plus the provider's text, retry, save anyway, skip; key saved only through `settings:setApiKey`, field cleared after saving; after a passing test apply `agentsAfterProviderChoice` through `settings:update`); manual run with a valid, an invalid and no key, offline
- [ ] **T24** (AC-2.7, AC-2.8) `vault` screen: the proposed `defaultVaultPath()` in plain words, "Choose another…" through `pickFolder`, "Not now", creation through the coordinator's `vault.init`; manual run with an empty folder and a folder with files

## S7 — Optional screens, without mail (UI)

- [ ] **T25** (AC-3.3, AC-6.5, AC-6.6) `telegram-bot` (BotFather steps in plain words, the code saved as the `telegram` slot, privacy line) and `telegram-user` (username as the Telegram tab does); manual run with a test bot
- [ ] **T26** (AC-3.4) `voice` screen: `voice.enabled` through the same patch as the Voice tab, the downloads' progress shown, training offered not required; manual run
- [ ] **T27** (AC-3.2) `dream` screen: plain text from T13, the switch off at start, the status facts (provider and model or "key missing") from the existing `dream.status` request, turning on through the same patch as `DreamCard`; manual run
- [ ] **T28** (AC-3.6) `initiatives` screen: plain text from T13, switch off at start, only `initiatives.enabled` changes; manual run
- [ ] **T29** (AC-3.7) `remote` pointer screen: one paragraph and a button that opens Settings → Remote access; nothing turned on; manual run

## S8 — End, greeting and reopening (UI)

- [ ] **T30** (AC-4.1, AC-1.4) `summary` screen and the "Skip all" action on every screen: `summaryOf` renders set, skipped and not-saved items, each skipped item linking to its tab (`SettingsDialog` `initialTab`) or the Vault view; `playUISound('success')` at the end; manual run
- [ ] **T31** (AC-4.2) `ChatView.tsx` empty state shows the greeting (`onboarding.greeting` with the name) or `onboarding.noKeyHint` by `firstChatNotice`, display only, right after finishing (plan §12 R-4); manual run with and without a key and a name
- [ ] **T32** (AC-1.5) General tab entry `settings.general.reopenOnboarding` that calls `reopen` and opens the onboarding with current values; manual run: reopen and finish with no change, confirm no memory line is added and no setting rewritten

## S9 — Mail screens (blocked until 049 is `ready` and built)

- [x] **T33** [blocked: 049] (AC-3.5) Test `tests/onboarding-flow.test.ts` › `AC-3.5 the mail step is listed once available` fails → set `MAIL_STEP_AVAILABLE` to true and add the `mail` screens to `SCREENS`; update the guards' fixtures (the mail password screen has its privacy key, no host or port input)
- [ ] **T34** [blocked: 049] (AC-3.5, AC-6.5, AC-6.6) `mail-address` and `mail-password` screens (UI): address, then the app password explained in plain words (Gmail hint of 016 AC-6.6), one account added through 049's channels and rules (label per 049 Q2, limit, sealed password per account, default if first, test as 049 AC-1.7); an unknown provider points to Settings → Mail as skipped; existing accounts are listed with a pointer to Settings → Mail; the mail source of initiatives is never touched; manual run with a Gmail address and an unknown one

## S10 — Docs and close-out

- [x] **T35** Update `docs/security/PRIVACY.md` (name and purpose stored, in `settings.json` and `Recuerdos.md`, not cleared by «Borrar mi historial»), `docs/references/settings.md` (the `onboarding` section) and confirm `docs/security/CONTROLS.md` and `RISKS.md` need no entry; `docs/context.md` already has the term **Onboarding**
- [x] **T36** Amend the specs of spec §7.1 (006, 023, 002 AC-3.18, 009, 005, 049) in the implementation PR; read the diff against the table *(planner, 2026-12-03: dated notes under 006 AC-1.1 and AC-9.6, 023 AC-8.3, 002 AC-3.18, 009 AC-6.4, 005 BR-12 and 049 §7 Depends on; each restates a rule already in this spec, nothing decided; the screens they describe are not built yet, the notes say "the first-run onboarding" and the 042 criteria they come from)*
- [ ] **T37** [manual] The walks: AC-5.3 (keyboard only, mouse only, reduced motion, both languages, 1280×720 and maximized), AC-1.6 (a hidden start), AC-2.3, AC-2.7, AC-3.3 and AC-3.4 with real services, AC-6.7 (one run by a non-technical person with notes of where they hesitated; extend `JARGON` or rewrite the text, then re-run the guards). When all tasks are ticked the owner sets the spec `implemented` and each AC cites its test or carries `[manual]`/`[gap]`
