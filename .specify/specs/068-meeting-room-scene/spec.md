---
status: ready
---

# 068 — Animated meeting room

<!-- Written on 2026-12-19 from the owner's request by voice (translated): "is there a way to animate the meeting? Like, see some characters sit down and talk and argue and all that", then, to the proposal (a room with a table, each seat a little Almita-like robot on its chair, the speaker lights up with a speech bubble, they turn to face each other when they argue, the head of the table closes each point): "Yes, do it", and "also a button to hide that if you don't want to see it". Facts read from src/renderer/src/companies/CompaniesView.tsx (MeetingRoom), src/shared/types.ts (Meeting), src/renderer/src/robot/RobotFace.tsx, spec 066. -->
<!-- 2026-12-19 01:28: after seeing the flat robots the owner rejected them ("they look drawn by a two-year-old; use Almita's model, give them more style"). Q1 changed: the robots are Almita's 3D model. -->
<!-- 2026-12-19 00:45: the owner accepted every recommended answer of §8 by voice ("sí, seguí haciéndolo"). -->

**Depends on:** 007 (companies, meetings US-7), 060 (robot look), 066 (performance mode).

## 1. Summary
In a company's Reuniones tab, above the transcript, a small animated room shows the meeting as a scene: a table, each participant as a little robot in the style of Almita seated around it, the chair at the head. The one speaking lights up and shows a speech bubble with the start of what they say; the others turn to look at the speaker. Each closing turn of the chair shows as the chair closing a point. A button hides or shows the scene. It costs no API: it is drawn only from what the meeting already has (participants, chair, transcript, who is working now).

## 2. Problem and goal
A meeting today is a list of turns: it is hard to feel who is talking to whom, and it does not show well in a demo or a video. Done means: the person can watch a meeting as a little scene, live or replayed, and hide it when they only want the text.

## 3. Scope
**In:** the scene in the meeting room of the Reuniones tab; its show/hide button and remembering that choice; live view and replay of a finished meeting; behavior with performance mode on; dictionary keys (es/en).
**Out (and why):** the simulation room of spec 067 (a different screen; Q6); new model calls, voices or sound (the owner asked for something that costs no API); a separate 3D canvas per seat (one canvas draws them all, at the robot's frame cap of 060 BR-6).

## 4. Users and stories
- **US-1** As the owner, I want to see a meeting as a scene where the members sit, talk and argue, so that I understand it at a glance and can show it.
- **US-2** As the owner, I want a button to hide the scene, so that I only see the text when I prefer.
- **US-3** As the owner, I want to replay a finished meeting as a scene, so that I can watch how it went.

## 5. Acceptance criteria
- **AC-1.1** (US-1) Given a meeting with participants and a chair, when its room is open and the scene is shown, then each participant appears once as a robot seated around a table, the chair at the head, and the person (`user`) gets a seat too only if they spoke in it. Robots are Almita's 3D model (owner, 2026-12-19, Q1 changed), all drawn in one canvas, seated in an arc behind the table facing the viewer, the chair in the middle; each member keeps one accent color from their id (BR-5) and the chair wears the office bow tie (Q2). On opening, the robots fly down to their seats. If 3D cannot start, the scene is not drawn and the rest of the room works. The scene sits at the top of the meeting room, about 220 px high, above the transcript (Q3).
- **AC-1.2** (US-1) Given a live meeting, when a participant is working (generating their turn), then that robot shows that it is speaking (lit, mouth moving) and the others turn toward it. [manual] Start a meeting and watch.
- **AC-1.3** (US-1) Given a new turn in the transcript, then its speaker shows a bubble with the start of the text (at most BR-2 characters, cut on a word, Markdown removed) for BR-3 seconds, and the others turn toward the speaker.
- **AC-1.4** (US-1) Given a turn by the chair that closes a point (its text has «Cierro el punto», «Decidido», or in English «I close point» / «Decided»), then the chair's robot makes a closing gesture. [manual]
- **AC-2.1** (US-2) Given the room open, when the person presses «Ocultar sala», then the scene disappears and the transcript stays; pressing «Mostrar sala» brings it back; the choice is remembered on this PC for every meeting (Q5). [manual] Press it, change meeting, reload Alma.
- **AC-2.2** (US-2) Given nothing remembered, then the scene is shown.
- **AC-3.1** (US-3) Given a finished meeting (`done`), when the person presses «Reproducir», then the turns play in order, one every BR-3 seconds, each as in AC-1.3, with Pause (and Continue) and Stop, no speed control (Q4); reaching the end or Stop leaves the scene still. [manual] Replay a finished meeting.
- **AC-4.1** (US-1) Given performance mode on (066), then the scene is drawn still, one frame per change: no movement, the speaker only highlighted and the bubble shown. [manual] Turn performance mode on and open a meeting.
- **AC-4.2** (US-1) Given a meeting with no transcript yet (`scheduled`, `preparing`), then the robots sit still and no bubble shows.

## 6. Business rules
- **BR-1** The scene reads only the meeting already in the snapshot (participants, chair, transcript, the `working` list): it makes no request and no model call.
- **BR-2** A bubble shows at most 140 characters of the turn.
- **BR-3** A bubble stays 6 seconds, or until the next turn.
- **BR-4** The show/hide choice is a per-PC view preference, not company data.
- **BR-5** A member's color comes from their id alone, so the same member has the same color in every meeting.

## 7. Constraints and risks
- Layers touched: renderer only (`companies/`), plus pure helpers (seat layout, bubble text, closing-turn detection) testable without a DOM; i18n dictionaries.
- Security / privacy: nothing new stored but one view preference; no new tool, secret or third party.
- Performance: one WebGL canvas with simplified geometry, at most 30 frames per second, paused while the window is hidden; at most 9 robots (8 participants + the person); respects performance mode and «Fondo en movimiento».

## 8. Open Questions
All answered on 2026-12-19: the owner accepted each recommended answer, now written into §5 and §6.

- [x] Q1 How are the characters drawn? Owner, 2026-12-19 01:28: Almita's 3D model, with more style. (First answer, withdrawn: flat SVG robots in the style of Almita (the same head as `RobotFace`, with a small body and chair), cheap on an older PC.)
- [x] Q2 Each robot's color: recommended, each member keeps a fixed color from their name, and the chair wears the office outfit of 060 US-5 (bow tie) to stand out.
- [x] Q3 Where does the scene go? Recommended: at the top of the meeting room, about 220 px high, above the transcript.
- [x] Q4 Replay speed: recommended, one turn every 6 seconds (BR-3), with Pause and Stop; no speed control in this version.
- [x] Q5 Is the hide choice remembered (recommended, per PC for every meeting) or does the scene start shown each time?
- [x] Q6 Should the simulation room (067) get the same scene later? Recommended: not now, a later spec.
