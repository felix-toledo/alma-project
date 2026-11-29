---
status: draft
---

# 047 — Voice through Home Assistant speakers and satellites

<!-- Written by `planner` on 2026-11-28 from the owner's question (translated): "How hard is it, if Home Assistant has speakers
and microphones and we use voice, for Alma to hear us and speak through them?"
The owner was not available for a Clarify interview, so no `grill-with-docs` round was run: every undecided rule is in §8 with the
planner's recommended default and options. ACs that depend on an open question say "pending Qn".
Three paths were studied: (1) Alma speaks through HA speakers; (2) Alma is HA's conversation agent, HA satellites do wake word,
speech-to-text and text-to-speech; (3) Alma as a Wyoming STT/TTS server. This spec covers (1) and (2); (3) is out.
Facts verified in specs 013, 019, 024 and src/coordinator/home/ on 2026-11-28. -->

## 1. Summary
Two things become possible. **Alma speaks through the house**: an agent (or the person) can make Alma say something on a speaker
Home Assistant knows (a Chromecast, a Sonos, a Home Assistant Voice satellite), in Alma's own Kokoro voice. **Alma listens through
the house**: Home Assistant voice satellites (Home Assistant Voice Preview Edition, ESPHome or Raspberry Pi satellites) hear the
wake word, turn speech into text and send it to Alma as Home Assistant's conversation agent; Alma answers in text and the satellite
speaks it. Alma can also start a conversation on a satellite (ask a question and wait for the spoken answer). Google Nest and Alexa
microphones are not available to Home Assistant, so those devices can only be speakers.

## 2. Problem and goal
Today Alma's voice (specs 019, 024) uses the PC's microphone and speakers only: wake word "Ey Alma", local Whisper, Kokoro, voice
print. Casa (spec 013) can drive `media_player` entities (on/off, volume via `home_control`) but cannot play Alma's speech, and Home
Assistant's own voice pipeline cannot reach Alma. The managed engine is the official HA container image in the hidden WSL2 distro
`alma-home` (013 BR-1), listening on 8123 or 18123 behind WSL's NAT (013 BR-4, §7 Platform); an external engine is reached by URL.

Done means: a spoken notice from Alma can come out of a chosen speaker in the house; a person in another room can say the
satellite's wake word, ask Alma something and hear a short answer; slow agent turns do not leave the satellite hanging in silence;
nobody who can reach the PC's network can talk to Alma without the token; and anyone standing next to a satellite cannot do more
than the owner chose, because satellites have no voice print.

## 3. Scope
**In:**
- Path 1: Alma renders speech with its configured TTS (Kokoro by default) and plays it on HA speakers through `media_player.play_media`
  or `assist_satellite.announce`; a tool for agents and its target selection.
- How the audio reaches the speaker (a URL the speaker can fetch, or a file HA serves) and its lifetime.
- Path 2: a local HTTP endpoint compatible with OpenAI `/v1/chat/completions`, with a bearer token, that HA uses as its
  conversation agent; the HA-side integration it needs; how a satellite turn maps to an Alma thread and agent.
- Alma-initiated talk on a satellite (`assist_satellite.start_conversation` / `ask_question`).
- Long turns (holding phrase, short answers), approvals during a satellite turn, concurrency, failures.
- Settings (section in «Casa» or «Voz», pending Q12), i18n keys `home.voice.*`, `tool.home.speak.*`.
- Docs: `docs/security/` (new local HTTP surface, new token) in the same PR.

**Out (and why):**
- Path 3, Alma as a Wyoming STT/TTS server: only if path 2 proves insufficient; its own spec.
- Google Nest / Alexa microphones: not exposed to HA (§1).
- Changing the PC voice assistant (019/024): it keeps working as is, in parallel.
- Buying or flashing satellites: the person sets them up in HA; Alma only finds the ones HA reports.
- HA add-ons (Piper, Whisper add-ons): the managed engine has no add-ons (013 BR-1); HA's own STT/TTS choice is the person's.

## 4. Users and stories
- **US-1** As a person, I want Alma to say a notice on a speaker in a room, so that I hear it where I am.
- **US-2** As an agent, I want a tool to speak on a house speaker, so that a reminder or a house rule can be heard.
- **US-3** As a person, I want to talk to Alma through a Home Assistant satellite, so that I can use her from any room.
- **US-4** As a person, I want a short spoken answer quickly, or a holding phrase when it takes longer, so that the satellite does not go silent.
- **US-5** As a person, I want Alma to ask me something on a satellite and hear my answer, so that she can check with me hands-free.
- **US-6** As the owner, I want only my Home Assistant to be able to call Alma's endpoint, so that nothing else on the network can drive my agents.
- **US-7** As the owner, I want satellite turns limited to what I chose, because a satellite cannot tell my voice from a visitor's.
- **US-8** As a person, I want clear feedback in Settings when the speaker or the satellite path is not working, so that I can fix it.

## 5. Acceptance criteria

### Path 1: Alma speaks on a house speaker (US-1, US-2)
- **AC-1.1** (US-2) Given Casa is connected and a speaker entity is named or chosen, when the speak tool runs with a text, then Alma synthesises it with the configured TTS engine, makes the audio reachable per Q2, and calls `media_player.play_media` (or `assist_satellite.announce` for a satellite) on that entity; the tool returns `tool.home.speak.done` naming the speaker.
- **AC-1.2** (US-2) Given a target that matches no speaker or several, when the tool runs, then it fails with `tool.home.speak.noSpeaker` / `tool.home.speak.several` listing candidates (like 013's name search).
- **AC-1.3** (US-2) Given Casa is off, the engine not ready, or HA rejects the service call, when the tool runs, then it fails with the existing `tool.home.off` (Casa off), the house tools' not-ready message of 013, or the new `tool.home.speak.failed` with HA's reason.
- **AC-1.4** (US-2) Given the text is empty or longer than the cap (pending Q6), when validated, then the call is rejected before synthesis.
- **AC-1.5** (US-1) Given an audio file served for a speaker, when the play call ended or the lifetime passed (pending Q2), then the file and its URL stop working; the URL contains an unguessable token and serves only that file.
- **AC-1.6** (US-1) Given the speaker cannot fetch the audio (WSL NAT or LAN isolation), when HA reports the failure or no playback starts within 10 s, then the tool returns `tool.home.speak.unreachable` explaining the network cause.
- **AC-1.7** (US-1) [manual] With the managed engine and a Chromecast or a Voice Preview Edition, ask Alma "decí en el living que la cena está lista": it is heard in Alma's Kokoro voice. Checked by ear.

### Path 2: Alma as HA's conversation agent (US-3, US-4, US-6)
- **AC-2.1** (US-6) Given the satellite path is on, when a request reaches the endpoint without `Authorization: Bearer <token>` or with a wrong one, then it gets 401, no agent runs, and a throttled audit entry `homevoice.denied` is written with no content.
- **AC-2.2** (US-6) Given the satellite path is off, when anything connects to the endpoint's port, then nothing listens (the server is stopped).
- **AC-2.3** (US-3) Given a valid request with a `messages` array whose last item is the user's text, when it arrives, then Alma runs the agent of Q8 in the satellite conversation of Q9 with that text and returns an OpenAI-compatible completion whose assistant content is the final answer.
- **AC-2.4** (US-3) Given a malformed body (not JSON, no messages, last message not from the user, text over 4000 characters), when it arrives, then it gets 400 with a short error and no agent runs.
- **AC-2.5** (US-4) Given the agent has not answered within the holding threshold (pending Q5), when the satellite is waiting, then Alma returns a holding phrase (new key `home.voice.holding`) and delivers the real answer per Q5 (announce on the same satellite when ready, or on the next turn).
- **AC-2.6** (US-4) Given a satellite turn, when the agent runs, then its system prompt is the voice prompt of 019 BR-10 (short spoken answers, no Markdown, no URLs) plus a line that it speaks through a house speaker without a voice print.
- **AC-2.7** (US-3) Given a satellite turn is running, when a second request arrives for the same conversation, then it gets the busy answer `home.voice.busy` as text (HTTP 200) and nothing is queued.
- **AC-2.8** (US-3) Given the provider fails or the run errors, when the turn ends, then the satellite receives `home.voice.failed` as text, never the error details or a stack trace.
- **AC-2.9** (US-3) Given HA closes the request (timeout or abort), when Alma notices, then the run is aborted (like a cancelled voice turn, 024) and no answer is sent later unless Q5 says announce.
- **AC-2.10** (US-3) Given the endpoint receives a request with tools, functions or `tool_choice` from HA, when it is handled, then those are ignored: HA cannot add, choose or run tools; only Alma's own tools for that agent exist.
- **AC-2.11** (US-6) Given the managed engine in WSL2, when the endpoint starts, then it binds only to the address the engine reaches the Windows host by (pending Q3), never to every interface by default.

### Satellite limits and approvals (US-7)
- **AC-3.1** (US-7) Given a satellite turn, when a tool that needs approval is called, then the approval is shown on the desktop and the owner's Telegram as usual, and it cannot be answered by saying yes or no to a satellite (pending Q7); while it waits the satellite hears `home.voice.approvalElsewhere`.
- **AC-3.2** (US-7) Given a satellite turn, when the agent calls `home_secure_control` or any `publish` tool, then it is refused or asked per Q7, and never runs without the owner's approval outside the satellite.
- **AC-3.3** (US-7) Given a satellite turn, when tools are built, then only the tool set of Q10 is offered; others are not executed even if named.

### Alma-initiated talk (US-5)
- **AC-4.1** (US-5) Given an agent wants to ask the person something on a satellite, when it uses the ask tool, then Alma calls `assist_satellite.ask_question` (or `start_conversation`) on that satellite and the spoken reply returns to the agent as the person's text, labelled as transcribed by Home Assistant.
- **AC-4.2** (US-5) Given no answer within HA's listening window, when the ask ends, then the tool returns `tool.home.speak.noAnswer` and the agent continues.
- **AC-4.3** (US-5) Given the satellite is busy or offline, when the ask runs, then it fails with `tool.home.speak.failed` and HA's reason.

### Settings and status (US-8)
- **AC-5.1** (US-8) [manual] The settings section (pending Q12) shows a switch «Hablar y escuchar por Casa», the endpoint status (off / listening / error with cause), the list of satellites and speakers HA reports, a «Probar» button that speaks a test phrase on a chosen speaker, and «Regenerar token». Uses `console-ui` / `umbra-ui` components. Checked in Settings.
- **AC-5.2** (US-6) Given «Regenerar token», when pressed, then a new random token is sealed, the old one stops working at once, and, in managed mode, HA's integration is updated (pending Q4) or the person is told to paste it.
- **AC-5.3** (US-8) Given the endpoint port is busy, when the switch is turned on, then the status is error with `home.voice.portBusy` and the switch stays on to retry at next start.

## 6. Business rules
- **BR-1** The satellite endpoint always requires the bearer token; there is no unauthenticated mode, and the token is a secret (sealed with `safeStorage`, never in logs, audit entries, errors, fixtures or prompts). (Constitution V)
- **BR-2** HA never chooses or runs Alma's tools through the endpoint; it sends text and receives text. (AC-2.10)
- **BR-3** Speaker verification (019 BR-11) does not exist on satellite turns; nothing in this spec may assume the speaker is the owner.
- **BR-4** Text received from a satellite is the person's speech as transcribed by HA; the agent's answer is plain spoken text (019 BR-10).
- **BR-5** The PC voice assistant (019/024) is unchanged and independent of this spec.
- All other rules (network binding, audio delivery, which agent, tool limits, approvals, holding behaviour) are open in §8.

## 7. Constraints and risks
- **Amends:** [013](../013-house-engine-and-devices/spec.md) (new house tools; possibly a custom component installed like SonoffLAN, 013 BR-7, pending Q4; engine networking note in §7 Platform); [019](../019-voice/spec.md) (TTS used outside the window: today playback is in the renderer, here audio is rendered to a file in the coordinator); [002](../002-chat/spec.md) and `docs/context.md` (**Channel thread** gains a satellite channel if Q9 creates one; new terms **Satellite**, **Satellite turn**); [022](../022-security-and-privacy/spec.md). Amendments are noted on those specs in the implementation PR.
- **Layers:** `coordinator` (the endpoint server, request/response mapping as pure functions with tests, house tools in `tools/home.ts` or a sibling, audio file serving, TTS rendering to a buffer), `shared` (types, defaults, i18n keys `home.voice.*`, `tool.home.speak.*`), `main` (sealing the token, settings), `renderer` (settings section; load `console-ui` and `umbra-ui`).
- **Security / privacy:** a new local HTTP listener on the PC (→ `CONTROLS.md` §1, `RISKS.md`): token, binding (Q3), body limits, throttled audit. HA stores the token in its own config inside the distro (plain in HA's storage) (→ `RISKS.md`). Satellite speech is transcribed by whatever STT the person set in HA (possibly a cloud service, e.g. Home Assistant Cloud) (→ `PRIVACY.md`: Alma does not control that processor). Anyone near a satellite can talk to Alma (BR-3): mitigated by Q7 and Q10. Audio URLs for speakers (Q2) may need to be reachable from the LAN, which is new exposure. New tools need a `ToolRisk` each (Q11).
- **Performance / platform:** WSL2 NAT: the managed engine reaches the Windows host through the WSL virtual adapter, not `127.0.0.1` (013's `mirrored` setting exists but is unused); a LAN speaker fetching an audio URL needs a LAN-reachable address. An external engine on another machine needs the endpoint reachable over the LAN (Q3). Long agent turns exceed what a satellite waits (Q5). Alma must be running; the managed engine stops when Alma quits (013 §7).

## 8. Open Questions
Every question has the planner's recommended default; nothing below is decided.

- [ ] Q1 Scope order. Recommend: build path 1 first (smaller), then path 2. Options: path 2 first (the owner asked "hear us"); both together.
- [ ] Q2 How the audio reaches a speaker. A Chromecast or a satellite fetches the URL itself, so `127.0.0.1` does not work. Recommend: write the audio into the managed engine's media folder and play it as an HA media-source item (HA serves it; no new listener on the PC); for an external engine, an Alma URL on the LAN address with a one-use token valid 2 minutes. Options: (a) as recommended; (b) always an Alma LAN URL; (c) use HA's own TTS engine (loses Kokoro's voice).
- [ ] Q3 Network binding of the endpoint. Recommend: bind to the WSL virtual adapter address only, for the managed engine; external engines not supported in the first version. Options: bind to the LAN address when the engine is external (wider exposure); turn on WSL mirrored networking and bind to `127.0.0.1`.
- [ ] Q4 HA-side integration. HA's built-in OpenAI integration does not take a custom base URL; the request names HA's built-in llama.cpp integration and the custom "Extended OpenAI Conversation" (HACS); HA's built-in Ollama integration speaks the Ollama API instead. Recommend: verify at plan time; in managed mode Alma installs and configures the chosen integration itself (as with SonoffLAN, 013 BR-7) and keeps its token updated; in external mode the person installs it following an in-app guide. Options: Alma ships its own tiny HA custom component that talks to Alma; Alma exposes an Ollama-compatible API instead.
- [ ] Q5 Long turns. Recommend: holding phrase after 4 s ("Dame un segundo…", like the 019 filler), then the real answer announced on the same satellite with `assist_satellite.announce` when ready (up to 120 s, 019 BR-17). Options: no holding phrase, answer must fit HA's timeout; tell the person to ask again.
- [ ] Q6 Speak text cap. Recommend: 500 characters per call. Options: 1000.
- [ ] Q7 Approvals from satellites. Recommend: never answered by voice through a satellite (no voice print); answered on the desktop or Telegram; `home_secure_control` and `publish` tools refused outright on satellite turns. Options: allow yes/no by voice for non-sensitive tools; ask a spoken PIN (new rule).
- [ ] Q8 Which agent answers satellite turns. Recommend: the voice agent (`voice.agentId`, 019 BR-9) at low effort. Options: the house agent; a dedicated «Casa por voz» profile.
- [ ] Q9 Conversation mapping. Recommend: one channel thread per satellite (new channel `satellite`), replaced after 1 hour idle like the voice conversation (019 BR-9). Options: share the existing voice conversation; one thread for all satellites.
- [ ] Q10 Tool set on satellite turns. Recommend: the voice agent's tools minus `publish`, `exec`, `home_secure_control` and file writes. Options: the full tool set with approvals; read and `home` tools only.
- [ ] Q11 `ToolRisk` of the new tools. Recommend: speak on a speaker `home` (acts on the house, never asks, refused in read-only); ask on a satellite `home`. Options: speak `memory` (like `send_telegram`); `publish` (others in the house hear it).
- [ ] Q12 Where the settings live. Recommend: a «Voz por Casa» card in Configuración → Casa. Options: in Configuración → Voz.
- [ ] Q13 Who else may use path 1. Recommend: reminders and judgment rules may choose a speaker as a delivery target (amends 018 and 014). Options: only agents through the tool.
- [ ] Q14 Quiet hours for announcements. Recommend: none by default; optional window in which the speak tool refuses. Options: fixed 23:00–08:00.
