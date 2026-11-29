---
status: draft
---

# 042 — First-run onboarding

<!-- Written by `planner` on 2026-11-28 from the owner's request (translated): "We need a first-time onboarding, it has to look nice, intuitive, good UX/UI. We ask the user their name, what they will use Alma for, and let them configure the basics so they don't have to go into Settings."
The owner was not available for a grill-with-docs round; every undecided rule is an Open Question with a recommended default. UI planned with the `console-ui` and `umbra-ui` skills loaded. Amends 006 (a new settings section and a General-tab entry), 023 (what the first window shows) and, depending on Q3, 009 (memories written at onboarding). -->

## 1. Summary
The first time Alma opens, instead of an empty chat it greets the person with a few calm, console-style screens: their name, what they want Alma for, the language, a model provider and its key, and where their notes will live. Then, optionally, the extras: Telegram, voice, the nightly dream, initiatives, remote access. Every screen can be skipped, the whole thing can be left and resumed where it was, and at the end Alma knows how to address the person and is ready to answer. Keys are sealed as in the Settings dialog; nothing is sent anywhere until the person chooses a provider.

## 2. Problem and goal
A new install opens on an empty chat (002 AC-3.18) and the first message fails, because the default agents use Meta (`src/shared/defaults.ts`, spec 024) and no key is loaded: "Falta la API key de …" pointing at Configuración → Proveedores (005 AC-2.2). Facts (verified on 2026-11-28):
- Settings has 15 tabs (`SettingsDialog.tsx` `TABS`); the dialog opens on Proveedores (006 AC-9.5).
- There is no vault by default; the Vault tab shows a welcome screen until a folder is created or opened, default location `<Documents>\Alma\Vault` (008 BR-14, plan). Memories live only in the active vault's `Alma/Recuerdos.md` (009 AC-6.1; `docs/context.md` **Memory**), so with no vault Alma cannot remember the person's name.
- `language` defaults to the system language (`es` or `en`, else `en`) and changes live (025, 006 AC-9.6).
- Keys are saved only through `settings:setApiKey`, sealed with `safeStorage`, and never sent back to the window (006 AC-2.1, AC-2.9, BR-6); "Probar conexión" lists a provider's models (006 AC-4.4).
- Remote access is off by default until spec 001 delivers signing (026 BR-10), and turning it on needs a native confirmation (026 BR-11); the dream is opt-in and only the person turns it on (033 BR-1); voice needs model downloads and an optional voice-print training (019).
- No setting records whether a first run was completed; a person upgrading already has a `settings.json`.

Done means: a new person reaches a working first answer, addressed by name, without opening Settings; every step is skippable and resumable; nothing sensitive is stored outside the existing secret slots; existing users are not interrupted (pending Q1).

## 3. Scope
**In:**
- When the onboarding appears, how it is resumed, finished, skipped and reopened.
- Core steps: welcome, name, purpose, language, provider and key, vault folder.
- Optional steps: Telegram, voice, nightly dream, initiatives (035, when it exists), remote access (Q7).
- Where the name and purpose are stored and how Alma uses them (Q3, Q4).
- The final step and Alma's first message (Q8).
- Persisting progress without secrets; dictionary keys; console-style UI.

**Out (and why):**
- Creating agents, companies, routines or MCP servers: not "basics"; each has its own tab and spec.
- Pairing a phone during onboarding: needs remote access on, a native confirmation and Tailscale or the relay (026, 027); at most a pointer (Q7).
- Linking WhatsApp (QR) and Instagram: not in the request.
- A tutorial of the app's views: not asked for.

## 4. Users and stories
- **US-1** As a new person, I want a short, beautiful welcome that sets Alma up with me, so that my first message gets an answer and I never have to hunt through Settings.
- **US-2** As a new person, I want Alma to know my name and what I want it for, so that it addresses me and helps with the right things from the start.
- **US-3** As a new person, I want to skip anything and come back later, so that the welcome never blocks me.
- **US-4** As a person, I want my key stored as safely as in Settings, so that the welcome is not a weaker door.
- **US-5** As a person, I want to reopen the welcome later from Settings, so that I can finish what I skipped (pending Q2).
- **US-6** As the maintainer, I want the step logic (which step is next, what is done, what is missing) in a pure tested function in `shared`, so that it is testable without the renderer.

## 5. Acceptance criteria
Draft criteria; those marked (pending Qn) use the recommended default. Test citations or `[gap]` tags are added at plan time.

### When it appears (US-1, US-3, US-5)
- **AC-1.1** (US-1) Given a new install (no `settings.json`), when Alma opens its main window, then the onboarding is shown instead of the chat.
- **AC-1.2** (US-1) Given an update from a version without this spec (a `settings.json` exists), then the onboarding is not shown and the app opens as today (pending Q1).
- **AC-1.3** (US-3) Given the onboarding was left before the end (window closed, app quit, crash), when Alma opens again, then it resumes at the step where it was left, with the non-secret answers already given filled in.
- **AC-1.4** (US-3) Given the person chooses "Skip all" (`onboarding.skipAll`) on any step, then the onboarding ends, is marked done, and the app opens on the chat; nothing not yet answered is written.
- **AC-1.5** (US-5) Given the onboarding is done, when the person picks "Show the welcome again" in Settings → General (pending Q2), then it opens on the first step with current values filled in; finishing or leaving it changes only what the person changed.
- **AC-1.6** (US-1) Given Alma started hidden (`--hidden`, launch at login), then the onboarding waits until the window is shown.

### Core steps (US-2, US-4)
- **AC-2.1** (US-2) Given the name step, when the person types a name (pending Q5: 1 to 60 characters after trimming) and continues, then it is stored as Q3 decides; an empty name is the same as skipping the step.
- **AC-2.2** (US-2) Given the purpose step, then the person picks any of a few tiles (pending Q4: work and documents, programming, home automation, personal organization, messages and channels, creating content) and may add free text (pending Q5: up to 300 characters); the answer is stored as Q3 decides.
- **AC-2.3** (US-1) Given the language step, then `Español` and `English` are offered with the system language preselected; choosing one saves `language` and the onboarding's own text switches at once (025).
- **AC-2.4** (US-4) Given the provider step, then the six providers of the Proveedores tab are offered (006 AC-4.1) with Meta preselected (the default agents' provider, pending Q6); the key field is a password input; "Test" lists the models as "Probar conexión" does; a key is saved only through `settings:setApiKey`, sealed, audited as `secret.set`, and is never written into the onboarding's saved progress.
- **AC-2.5** (US-4) Given a key that fails the test (rejected, offline), then the error is shown under the field (the same text as 006 AC-4.4) and the person can retry, save it anyway or skip (pending Q6).
- **AC-2.6** (US-4) Given a provider other than the default agents' provider is chosen with a working key, then the default agent is switched to that provider and its default model (pending Q6).
- **AC-2.7** (US-1) Given the vault step, then it proposes `<Documents>\Alma\Vault` (008 BR-14) with "Choose another…" (native folder picker) and "Not now"; accepting creates or opens it as the Vault view does (`Bienvenida.md` only in an empty folder) and makes it the active vault.
- **AC-2.8** (US-2) Given the name or purpose were given but the vault step was skipped, then they are kept as Q3 decides and are not lost.

### Optional steps (US-1)
- **AC-3.1** (US-1) Given the optional steps (pending Q7: Telegram, voice, nightly dream, initiatives when 035 exists, remote access as a pointer only), then each is presented with what it does and a skip; each "turn on" uses the same setting and the same confirmations as its Settings tab (no weaker path).
- **AC-3.2** (US-1) Given the dream step, then it shows the same explanation as Settings (`dream.about`, with the cap and the provider) and the switch starts off; turning it on is the person's choice (033 BR-1).
- **AC-3.3** (US-1) Given the Telegram step, then it asks for the bot token (saved as the `telegram` secret slot) and the person's username, as the Telegram tab does (006 AC-8.1); skipping leaves Telegram as today.
- **AC-3.4** (US-1) Given the voice step, then turning voice on starts the downloads the Voice tab starts and shows their progress; voice-print training is offered, not required (pending Q7).

### End and first message (US-2)
- **AC-4.1** (US-2) Given the last step, when the person finishes, then the onboarding is marked done, a summary lists what was set and what was skipped (each skipped item with a link to its Settings tab), and the app opens on the chat.
- **AC-4.2** (US-2) Given a name was given and a key works, then the first conversation opens with a greeting that uses the name (pending Q8: a fixed dictionary text, no model call); given no working key, the chat shows a hint to add one (`onboarding.noKeyHint`) instead.

### Logic, UI and privacy (US-6)
- **AC-5.1** (US-6) Given the step logic (first-run detection, next step, resume point, what counts as done or skipped), then it is one pure exported function in `shared`, tested for a new install, an update, resume after each step, skip all, reopening, and a corrupted progress value (which resumes at the first step without throwing).
- **AC-5.2** (US-4) Given any log line, audit entry or saved progress from the onboarding, then it never contains a key, token or password.
- **AC-5.3** [manual] (US-1) The screens follow `console-ui` and `umbra-ui`: the existing `Backdrop` behind glass surfaces, one step per screen with a fade and 12 px shift (320 ms, `--ease-out`; still under reduced motion), a step indicator with `role=progressbar`, purpose tiles focusable with the focus halo, every control reachable by keyboard and controller through `FocusManager`, primary action `--accent-solid` with white text, 44 px targets, the `page-transition` sound between steps and `success` at the end, token variables only. Checked by a full run with keyboard only, mouse only and reduced motion, in both languages, at 1280×720 and maximized.

## 6. Business rules
- **BR-1** (design direction given with the request; exceptions pending Q9) Every step can be skipped and the onboarding can be left and resumed.
- **BR-2** (Constitution V; 006 BR-4, BR-6) Secrets are saved only through the existing secret slots, sealed; the onboarding's saved progress, logs and audit never hold one.
- **BR-3** (033 BR-1; 026 BR-10, BR-11) Turning on the dream, voice, Telegram or remote access from the onboarding uses the same settings and confirmations as their tabs; nothing is on by default because the onboarding showed it.
- **BR-4** (025) Text by dictionary key in `es` and `en`; the language step changes the language live.
- **BR-5** (Constitution III) Step logic is a pure function in `shared`; the renderer applies it.
- **BR-6** (CLAUDE.md) UI planned with `console-ui` and `umbra-ui`; the app has `Backdrop`, `Icon`, `FocusManager`, `useUISound` and `plain-app.css`, not the catalog's React components (`Tile`, `Field`, `ProgressBar`, `ControlHints`); using those is an explicit extension decided at plan, not a new invention.
- Every other rule is an Open Question below.

Proposed dictionary keys (es / en): `onboarding.welcome.title` Hola, soy Alma / Hi, I'm Alma; `onboarding.welcome.body` Configuremos lo básico en un par de minutos. Podés saltear cualquier paso. / Let's set up the basics in a couple of minutes. You can skip any step.; `onboarding.name.title` ¿Cómo te llamás? / What's your name?; `onboarding.purpose.title` ¿Para qué vas a usar Alma? / What will you use Alma for?; `onboarding.language.title` Idioma / Language; `onboarding.provider.title` Elegí un proveedor de modelos / Choose a model provider; `onboarding.provider.test` Probar / Test; `onboarding.vault.title` ¿Dónde guardo tus notas? / Where should I keep your notes?; `onboarding.vault.choose` Elegir otra… / Choose another…; `onboarding.extras.title` Extras / Extras; `onboarding.next` Siguiente / Next; `onboarding.back` Atrás / Back; `onboarding.skip` Saltear / Skip; `onboarding.skipAll` Saltear todo / Skip all; `onboarding.finish` Listo / Done; `onboarding.summary.title` Esto quedó así / Here's how it's set; `onboarding.noKeyHint` Para que te responda, cargá una clave de un proveedor. / To get answers, add a provider key.; `onboarding.greeting` ¡Hola, {name}! ¿En qué te ayudo? / Hi, {name}! How can I help?; `settings.general.reopenOnboarding` Ver la bienvenida otra vez / Show the welcome again.

## 7. Constraints and risks
- **Layers touched:** `shared` (an `onboarding` settings section and default, the step function, dictionary keys); `main` (persistence and default merge; first-run detection; the existing IPC for keys, folders and settings, no new privileged channel); `renderer` (the onboarding screens, a General-tab entry); `coordinator` (only if Q3 writes memories through `KnowledgeBase`, or Q8 has a model write the greeting).
- **Security / privacy:** new stored personal data: the name and the purpose (Q3); if stored in `Recuerdos.md` they enter every system prompt and go to every provider the person uses (`docs/security/PRIVACY.md`). No new secret slot, no new third party (the key test calls the chosen provider, as the Providers tab does). Risk: the onboarding must not become a path that turns things on with weaker checks (BR-3).
- **Performance / platform:** Windows paths for the vault (`<Documents>` resolved by Electron); offline first run must still let the person finish (tests skipped, key saved anyway per Q6); the window can be small (1280×720 minimum assumed).

### 7.1 Specs to amend (later, in the implementation PR)
| Spec | Under this spec |
|---|---|
| 006 settings (AC-1.1 defaults, AC-9.x General tab) | The `onboarding` section and "Show the welcome again" |
| 023 app shell | The first window shows the onboarding on a new install |
| 002 chat AC-3.18 | The empty chat after onboarding greets by name (Q8) |
| 009 knowledge and memory | Memories written at onboarding, if Q3 picks `Recuerdos.md` |
| 005 providers | The default agent switched to the chosen provider (Q6) |

## 8. Open Questions
- [ ] Q1 Do existing users see it? Recommended: no; they get only the "Show the welcome again" entry in Settings. Options: shown once to everyone after the update; shown only to people with no key loaded.
- [ ] Q2 Reopening from Settings. Recommended: yes, an entry in General that reopens it with current values. Options: no reopening; reopening only the skipped steps.
- [ ] Q3 Where the name and purpose live. Recommended: as memory lines in `Alma/Recuerdos.md` ("Se llama X." / "Quiere usar Alma para Y.", in the app language), so Alma uses them through recall with no new mechanism and the person sees and edits them in «Lo que sabe Alma»; while no vault exists, kept in the onboarding section and written when a vault is first opened. Options: a new `profile` settings section (name, purpose) injected into the system prompt (a new prompt input); both.
- [ ] Q4 The purpose step. Recommended: the six tiles of AC-2.2 plus free text, several allowed, used only as a memory line (no feature is turned on because of a tile). Options: tiles change defaults (for example "home automation" opens the Casa setup next, "programming" picks a working folder); free text only.
- [ ] Q5 Limits. Recommended: name 1 to 60 characters, purpose free text up to 300 (the `remember` limit, 009 AC-6.4). Options: other limits.
- [ ] Q6 The provider step. Recommended: Meta preselected; testing optional; a failing key can be saved anyway (offline first run); choosing another provider with a working key switches the default agent and the auto-review provider to it. Options: the step is mandatory (no finishing without a working key); do not touch the agents; offer "no provider yet".
- [ ] Q7 Which optional steps, and how far each goes. Recommended (updated by the owner, 2026-11-28: the onboarding must also ask about setting up mail, because 035's mail checks need it): mail (account and password through `safeStorage`, optional), Telegram (token and username), voice (turn on, downloads, training offered), nightly dream (switch, off), initiatives (switch, off, once 035 exists), remote access only as a pointer to its tab (it is off until 001 delivers signing, 026 BR-10). Options: skip mail; turn remote access on from the onboarding (needs its native confirmation and the Tailscale or relay setup); fewer steps.
- [ ] Q8 Who drives and how it ends. Recommended: fixed screens (no model call during the onboarding), ending in the chat with a fixed greeting that uses the name. Options: Alma itself chats the onboarding (needs a working key first and costs tokens); the last step hands over to a model-written greeting.
- [ ] Q9 Which steps are mandatory. Recommended: none (BR-1 as requested), with the no-key hint after the end. Options: language mandatory; provider and key mandatory.
