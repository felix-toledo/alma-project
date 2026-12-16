---
status: implemented
---

# 057 — Alma's 3D robot

<!-- Written on 2026-12-15, after the code (commits ce2a5f0 and the click fix), at the owner's request: the feature was built without a spec and the pipeline cannot take it without one. It records what was built and the tests that check it; nothing new is decided here. -->

**Depends on:** [019](../019-voice/spec.md) (the voice turn states), the chat stream events (`run.started`, `stream.text`, `stream.tool`, `run.finished`).

## 1. Summary
A small three.js robot floats in a corner of the window and acts out what Alma is doing: it thinks while a run starts, types on a screen while the answer streams, wears a hard hat for the house tools and a suit for the company tools, and hops when a run ends well. Voice turns drive listening and speaking. The person can hide it, move it to another corner, resize it and dress it in Settings > Sound and ambience > Alma's robot. It never blocks a click on the controls under it.

## 2. Problem and goal
The window gave no sign of what Alma was doing between sending a request and getting the answer, apart from the text. Done means: the robot's mood and outfit follow the live events, its look is kept between sessions, and it never gets in the way of a control.

## 3. Scope
**In:** the look (colors, hat, neck, vest, glasses, halo, wings, antenna, cheeks, heart, presets, corner, size, visibility), kept in the window's `localStorage`; the mood and outfit from live events; the pointer rule over controls.
**Out:** sound, animations driven by the model, the robot on the phone app or on Telegram.

## 4. Users and stories
- **US-1** As the owner, I want to dress the robot and place it where it does not bother me, so that the window feels mine.
- **US-2** As the owner, I want the robot to show what Alma is doing, so that I know it is working.
- **US-3** As the owner, I want to click the controls under the robot, so that it never gets in the way.

## 5. Acceptance criteria
- **AC-1.1** (US-1) Given a missing or invalid saved look, when it is read, then each invalid value falls back to the default. Test: tests/robot.test.ts › "falls back to the default for missing or invalid saved values"
- **AC-1.2** (US-1) Given a preset, when it is applied, then it is laid over the default; an unknown preset gives the default. Test: tests/robot.test.ts › "applies a preset over the default and ignores an unknown one"
- **AC-1.3** (US-1) Given a placed robot, when a preset is applied, then its corner, size and visibility stay. Test: tests/robot.test.ts › "keeps placement and visibility when a preset is applied"
- **AC-1.4** (US-1) Given a saved corner or size, when it is read, then only known values are kept. Test: tests/robot.test.ts › "accepts only known corners and sizes"
- **AC-1.5** (US-1) Given a hat, when the robot is laid out, then the antenna hides under it and the halo rises over tall hats. Test: tests/robot.test.ts › "hides the antenna under a hat and lifts the halo over tall hats"
- **AC-2.1** (US-2) Given a voice turn, when the mood is computed, then the voice state wins over a running chat. Test: tests/robot.test.ts › "follows the voice turn first, then a running chat"
- **AC-2.2** (US-2) Given a tool name, when the outfit is picked, then house tools give the hard hat, company tools the suit, and others none. Test: tests/robot.test.ts › "picks the outfit from the tool"
- **AC-2.3** (US-2) Given a running chat, when text streams or a tool runs, then the robot writes or works, and goes back to thinking after a pause. Test: tests/robot.test.ts › "thinks while running, writes while text streams, works while a tool runs"
- **AC-2.4** (US-2) Given a house or company tool, when the run ends well, then the robot is happy and keeps the outfit for a while. Test: tests/robot.test.ts › "wears the hard hat for the house and the suit for a company, for the run and a while after"
- **AC-2.5** (US-2) Given a new run, a failed run or a voice turn, when the state is computed, then the outfit comes off, a failure is not happy, and voice wins. Test: tests/robot.test.ts › "a new run takes the outfit off; a failed run is not happy; voice wins over the chat"
- **AC-3.1** (US-3) Given the pointer off the robot, when it moves, then every click goes through. Test: tests/robot.test.ts › "lets every click through when the pointer is off the robot"
- **AC-3.2** (US-3) Given a control under the robot, when the pointer is over both, then the control gets the click and the robot turns see-through. Test: tests/robot.test.ts › "gives a control under the robot the click and turns the robot see-through"
- **AC-3.3** (US-3) Given nothing clickable under the robot, when it is dragged, then it spins. Test: tests/robot.test.ts › "spins the robot only when nothing clickable is under it"
- **AC-4.1** (US-1) [manual] The robot draws in the chosen corner, its settings change it live, and Settings stays usable with it on screen. Checked by hand on the owner's PC on 2026-12-15.

## 6. Business rules
- **BR-1** The robot reads events; it never sends anything, calls a tool or reaches a model.
- **BR-2** The look is kept only in the window's `localStorage`; it holds no personal data.

## 7. Constraints and risks
- **Layers:** `shared` (`robot.ts`, the `ambience` dictionaries), `renderer` (`robot/*`, the settings section). No `main` or `coordinator` change.
- **Dependency:** `three` 0.128.0 (MIT).
- **Security / privacy:** none (BR-1, BR-2).

## 8. Open Questions
None.
