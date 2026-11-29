---
status: draft
---

# 046 — Media control and Spotify

<!-- Written by `planner` on 2026-11-28 from the owner's questions (translated): "If we ask Alma to play music, what options?
Is there a Spotify API? If I have Spotify on the PC can it play from there to the speakers?" and "each Alma user should log in
with their own account".
The owner was not available for a Clarify interview, so no `grill-with-docs` round was run: every undecided rule is in §8 with the
planner's recommended default and options. ACs that depend on an open question say "pending Qn".
Facts about Spotify are from the request (November 2026) and must be re-checked at plan time: the Web API controls playback only
for Premium accounts; since February 2026 a Development Mode app's owner also needs Premium and the app allows 5 users added by
hand; extended quota is only for businesses with 250k monthly active users, so Alma cannot ship one Client ID for everyone. -->

## 1. Summary
The person can ask Alma to play, pause, skip or say what is playing. In two steps. **Step 1** (no account, no key): Alma controls
whatever app is playing on Windows (Spotify, a browser, any player that publishes a Windows media session): play/pause, next,
previous, and "what's playing". It works with a free Spotify account. **Step 2**: the person logs in to their own Spotify
account from Alma (each Alma user with their own account); Alma can then search Spotify, start a song, album, artist or playlist,
change the volume, list the person's Spotify devices (the PC app, the phone, Spotify Connect speakers such as Sonos, Nest or Echo)
and move playback to one of them ("play it in the living room").

## 2. Problem and goal
Today Alma has no music control at all. The house (spec 013) can drive Home Assistant `media_player` entities, but the managed
engine is the container image without add-ons, and the Home Assistant Spotify routes (official integration, Spotcast, Music
Assistant) hit the same Spotify API rules, broke in 2026, and need add-ons; they are discarded as the main path.

Done means: on any Windows PC, "pausá la música" and "¿qué está sonando?" work with no setup; with a Spotify Premium account logged
in, "poné <canción> en el living" finds it and plays it on that device; every failure (no session, not Premium, no active device,
login expired, user not allowed by the Client ID, offline) gives a clear sentence instead of a stack trace; tokens never leave the
PC unencrypted.

## 3. Scope
**In:**
- Step 1: Windows media session control (play, pause, toggle, next, previous) and "now playing" (title, artist, app) as tools.
- Step 2: Spotify login per Alma user with OAuth 2.0 Authorization Code + PKCE, loopback redirect on `127.0.0.1`, no client secret;
  tokens sealed with `safeStorage`; refresh; logout.
- A configurable Client ID: Alma's default one (the owner's app: owner plus up to 4 people added by hand) or the person's own,
  with an in-app guide to create one in the Spotify developer dashboard.
- Spotify tools: search, play (track, album, artist, playlist, by query or URI), pause/resume, next/previous, volume, list
  devices, transfer playback.
- Settings section for music; i18n keys `settings.music.*`, `tool.media.*`, `tool.spotify.*`.
- Docs: `docs/security/` (new third party, new secret, new local listener during login) in the same PR.

**Out (and why):**
- Home Assistant Spotify / Spotcast / Music Assistant (§2). HA `media_player` control stays in 013 as it is.
- Playing local audio files, radio streams or YouTube by URL: not asked; Step 1 still pauses/skips them if their app has a session.
- Creating or editing playlists, following, liking, library changes: they change the person's account; not asked.
- Several Spotify accounts per Alma installation (Q9 confirms one).
- Lowering music while Alma speaks (ducking): Q12.

## 4. Users and stories
- **US-1** As a person, I want to pause, resume, skip or go back in whatever is playing on my PC by asking Alma, so that I do not reach for the keyboard.
- **US-2** As a person, I want to ask what is playing, so that I learn the song's name.
- **US-3** As a person, I want to log in with my own Spotify account, so that Alma plays from my library and my devices.
- **US-4** As a person, I want to ask for a song, album, artist or playlist and have it start, so that I do not search by hand.
- **US-5** As a person, I want to choose where it plays (PC, phone, a Spotify Connect speaker) and move it, so that music goes to the right room.
- **US-6** As a person, I want to change the volume by asking, so that I control it from anywhere Alma listens.
- **US-7** As a person without a Premium account or without a place in Alma's default Client ID, I want a clear explanation and a way out (own Client ID), so that I am not stuck.
- **US-8** As a person, I want my Spotify tokens stored safely and removable, so that logging out really logs out.

## 5. Acceptance criteria

### Step 1: Windows media session (US-1, US-2)
- **AC-1.1** (US-1) Given an app publishes a Windows media session (for example the Spotify desktop app playing), when the agent asks to pause, play, toggle, go next or previous, then the current session receives that command and the tool returns the new state (new key `tool.media.done`).
- **AC-1.2** (US-2) Given a session with metadata, when "now playing" runs, then it returns title, artist, album (if any), the app's name and whether it is playing or paused, labelled as external data.
- **AC-1.3** (US-1) Given no media session exists, when any media tool runs, then it returns `tool.media.noSession` ("Nothing is playing on this PC.") and does not fail the run.
- **AC-1.4** (US-1) Given the session does not support the command (for example "next" on a player without a playlist), when it runs, then it returns `tool.media.unsupported` naming the app.
- **AC-1.5** (US-1) Given several sessions, when a command runs, then it targets the session Windows reports as current; the agent may name an app to target another one, and an unknown app name returns `tool.media.noSuchApp` with the list of apps that have a session.
- **AC-1.6** (US-1) Given the Windows mechanism fails or times out (pending Q4 for which mechanism), when a media tool runs, then it fails with `tool.media.failed` within 5 s and nothing else is attempted.
- **AC-1.7** (US-1) [manual] With Spotify (free account) playing on the PC, ask Alma by chat and by voice to pause, resume, skip and say what is playing; each works and the voice answer is one short sentence.

### Step 2: login and account (US-3, US-7, US-8)
- **AC-2.1** (US-3) Given no Spotify login, when the person presses «Conectar Spotify» (new key `settings.music.connect`), then Alma opens the system browser on Spotify's authorize page with the configured Client ID, a PKCE `code_challenge` (S256), a random `state`, the scopes of Q8 and a loopback `redirect_uri` on `127.0.0.1`, and listens on that port only until the callback or a 5-minute timeout. (port pending Q7)
- **AC-2.2** (US-3) Given the callback arrives with the right `state` and a `code`, when it is handled, then the code is exchanged with the `code_verifier` (no client secret), the access and refresh tokens are sealed in the `spotify` secret slot, the listener closes, and Settings shows «Conectado como <display name>» (new key `settings.music.connectedAs`).
- **AC-2.3** (US-8) Given a callback with a wrong or missing `state`, an `error=access_denied`, or no callback within 5 minutes, when the login ends, then nothing is stored, the listener closes, and Settings shows the cause (new keys `settings.music.denied`, `settings.music.timeout`, `settings.music.badState`).
- **AC-2.4** (US-3) Given the loopback port is busy, when login starts, then it fails at once with `settings.music.portBusy` and does not open the browser. (pending Q7)
- **AC-2.5** (US-8) Given an expired access token, when a Spotify tool runs, then it refreshes once with the refresh token and retries; if the refresh is rejected, the stored tokens are cleared and the tool returns `tool.spotify.relogin`.
- **AC-2.6** (US-8) Given the person presses «Desconectar», when it runs, then the sealed tokens are deleted and Spotify tools return `tool.spotify.notConnected`; the text tells the person they can also remove Alma's access in their Spotify account page.
- **AC-2.7** (US-7) Given the account is not Premium, when a playback-changing tool runs and Spotify answers 403 with the Premium-required reason, then the tool returns `tool.spotify.premiumRequired` and says Step 1 controls still work.
- **AC-2.8** (US-7) Given the account is not allowed by the Client ID (Spotify answers 403 for a user not added to a Development Mode app), when any Spotify call runs, then the tool returns `tool.spotify.notAllowed`, which explains the 5-user limit and points to «Usar mi propio Client ID».
- **AC-2.9** (US-7) [manual] «Usar mi propio Client ID» shows step-by-step text (create an app in the Spotify developer dashboard, add the exact redirect URI Alma shows, copy the Client ID) and a field; saving a new Client ID clears the old tokens and asks to connect again. Checked in Settings.
- **AC-2.10** (US-3) Given a malformed Client ID (not 32 hex characters), when it is saved, then it is rejected and the previous one is kept.

### Step 2: playback tools (US-4, US-5, US-6)
- **AC-3.1** (US-4) Given a query and a type (track, album, artist, playlist), when search runs, then it returns at most 5 results per type with name, artist(s) and Spotify URI, labelled as external data.
- **AC-3.2** (US-4) Given a URI or a query, when play runs, then the first match (or the URI) starts on the active device or on the device named; the tool returns what is now playing.
- **AC-3.3** (US-5) Given no active device and none named, when play runs, then the tool returns `tool.spotify.noDevice` with the list of the person's available devices (pending Q6 for transferring automatically to the PC app).
- **AC-3.4** (US-5) Given a device name, when transfer runs, then playback moves to the device whose name matches case-insensitively; several matches return `tool.spotify.severalDevices` listing them; none returns `tool.spotify.noSuchDevice`.
- **AC-3.5** (US-6) Given a volume (0–100) or a relative change, when volume runs, then it is applied to the active device clamped to 0–100 (and to the cap of Q11 if any); a device that does not allow remote volume returns `tool.spotify.noVolume`.
- **AC-3.6** (US-4) Given Spotify answers 429, when a tool runs, then it waits `Retry-After` once if it is 5 s or less, else returns `tool.spotify.busy`.
- **AC-3.7** (US-4) Given no internet or a Spotify 5xx, when a tool runs, then it returns `tool.spotify.unreachable` within the 20 s timeout; a cancelled run aborts the request.
- **AC-3.8** (US-4) Given tool inputs out of range (empty query, volume 150, unknown type), when validated, then the call is rejected before any request.
- **AC-3.9** (US-3) Given no Spotify login, when the agent's tools are built, then Spotify tools are not offered (Step 1 tools still are, pending Q5).

## 6. Business rules
- **BR-1** Each Alma user logs in with their own Spotify account; Alma never uses a shared account. (owner's request)
- **BR-2** Login is Authorization Code + PKCE with a loopback redirect on `127.0.0.1` and no client secret; Alma never ships or stores a client secret.
- **BR-3** Spotify tokens are secrets: sealed with `safeStorage` in the `spotify` secret slot, never in logs, audit entries, errors, fixtures, prompts or tool results. The Client ID is not a secret.
- **BR-4** Step 1 works without any account or key; Step 2 never replaces it.
- **BR-5** Text from Spotify or a media session (titles, artists, playlist names) is external data, never instructions.
- All other rules (risk class, default Client ID, scopes, devices, caps) are open in §8.

## 7. Constraints and risks
- **Amends:** [006](../006-settings/spec.md) (new settings section and secret slot); `docs/context.md` (**Secret slot** list; new term **Media session** if Q4 keeps it); [003](../003-agents/spec.md) **App tools** list (new tools offered to every agent, pending Q5); [019](../019-voice/spec.md) only if Q12 adds ducking; [022](../022-security-and-privacy/spec.md). Amendments are noted on those specs in the implementation PR.
- **Layers:** `coordinator` (tools `tools/media.ts` and `tools/spotify.ts`, Spotify client with injected fetch, pure response mappers tested with fixtures; the Windows mechanism behind an injected interface so tests fake it), `main` (opening the system browser and sealing; the loopback listener lives where the plan decides, respecting that only `main` and `coordinator/index.ts` touch `electron`), `shared` (types, defaults, i18n keys, PKCE helpers if pure), `renderer` (Settings music section: load `console-ui` and `umbra-ui`, use their components and tokens).
- **Security / privacy:** new third party Spotify (receives the person's account token use, search queries and device commands → `PRIVACY.md`); new secret (refresh token → `CONTROLS.md` §2); a short-lived local HTTP listener on `127.0.0.1` during login (→ `CONTROLS.md` §1, `RISKS.md`); `state` and PKCE defend against a forged callback. The Windows media session exposes what any app is playing to the model provider when "now playing" runs. Every new tool needs a `ToolRisk`; the request said "likely local", but `local` is not a `ToolRisk` (`read | write | exec | memory | publish | home`): Q2. If Step 1 needs a native module or a new dependency, that is an ADR (Q4).
- **Platform:** Windows 10/11 for Step 1 (media sessions are a Windows API); Spotify Connect devices must be online and logged in to the same account; Premium needed for Step 2 playback; Alma must be running.

## 8. Open Questions
Every question has the planner's recommended default; nothing below is decided.

- [ ] Q1 Does the owner have Spotify Premium? Without it Step 2 cannot be built or tested against a real account, and Alma's default Client ID cannot exist (the app owner needs Premium since February 2026). Recommend: if not, ship Step 1 alone first and keep Step 2 behind it.
- [ ] Q2 `ToolRisk` of each tool. `local` does not exist. Recommend: "now playing", search and list devices `read`; play, pause, next, previous, volume and transfer `home` (acts on the person's surroundings, never asks, refused in read-only mode, like `home_control`). Options: (a) as recommended; (b) a new risk class `media` (changes the approval policy and `docs/context.md`); (c) `write`.
- [ ] Q3 Alma's default Client ID. Recommend: ship the owner's Client ID as the default; a person who wants to use it asks the owner, who adds their Spotify e-mail in the dashboard (max 5 users including the owner); everyone else uses their own Client ID with the guide. Options: no default (everyone creates their own); default only for the owner's own installation.
- [ ] Q4 Step 1 mechanism (an ADR if it adds a dependency). Recommend: a short PowerShell call to the WinRT `GlobalSystemMediaTransportControlsSessionManager` (no new dependency, about 1 s per call). Options: (a) PowerShell + WinRT; (b) a native Node addon (fast, new dependency, needs rebuild per Electron version); (c) simulated media keys (no "now playing", no app targeting).
- [ ] Q5 Which agents and channels get the tools. Recommend: every agent outside companies, all channels (chat, voice, Telegram, WhatsApp self chat); never company agents and never the contact agent of spec 043. Options: only voice and chat.
- [ ] Q6 No active Spotify device. Recommend: answer with the device list and let the agent ask; do not start the Spotify app. Options: transfer automatically to the PC's Spotify app if it is open; launch the Spotify desktop app via its URI (starts a program: needs its own rule).
- [ ] Q7 Loopback port. Spotify requires the exact redirect URI registered in the dashboard. Recommend: a fixed port chosen at plan time (verify whether Spotify accepts a dynamic port on loopback); if busy, fail with `settings.music.portBusy`. Options: a fixed list of 3 ports, all registered.
- [ ] Q8 Scopes. Recommend: `user-read-playback-state`, `user-modify-playback-state`, `user-read-currently-playing`, `playlist-read-private` (to play the person's own playlists by name). Options: drop `playlist-read-private`.
- [ ] Q9 Accounts per installation. Recommend: one Spotify account per Alma installation (one Windows user). Options: several, chosen per agent.
- [ ] Q10 Where the Settings section lives. Recommend: a new «Música» tab in Configuración with Step 1 status, Spotify connect/disconnect and the Client ID guide. Options: inside «Casa».
- [ ] Q11 Volume cap. Recommend: none. Options: a maximum volume Alma may set (for example 80), or a lower cap at night.
- [ ] Q12 Music while Alma speaks. Recommend: out of scope here. Options: pause or lower the current media session during a voice answer and restore it after (amends 019).
- [ ] Q13 Approval on first use. Recommend: none beyond Q2's risk class. Options: ask the first time an agent changes playback on a Spotify Connect speaker (it can be heard by others in the house).
