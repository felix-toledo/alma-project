---
status: ready
---

# 060 — Alma's animated robot

<!-- US-5 added on 2026-12-18 at the owner's request: «algún skin de cuando se está reuniendo… cuando es empresarial»; answers: in Companies, bow tie and briefcase, straightens the bow tie. Retroactive spec, written on 2026-12-16. A contributor's commit (ca8aed1, "feat(ui): animated 3D robot that acts out what Alma is doing") landed with no spec. The owner wants it in 1.0.0 but smaller (about 60% of the first size, done in `robot.css`). This describes what the code does today; it invents no rule. Facts read from `src/shared/robot.ts`, `src/renderer/src/robot/*`, `tests/robot.test.ts`. -->

**Depends on:** none; the robot only listens to the live events the window already receives (`run.started`, `stream.text`, `stream.tool`, `run.finished`) and to the voice state.

## 1. Summary
A small 3D robot floats in a corner of the main window and acts out what Alma is doing: it thinks while a run starts or a voice turn is transcribed, types on a holographic screen while the answer streams, works while a tool runs, listens and speaks during a voice turn, and hops when a run ends well. House tools (`home_*`, `camera_*`) put a hard hat on it, company tools put a suit on it. In Settings the person shows or hides it, picks the corner and size, a preset and the colors and accessories.

## 2. Problem and goal
Alma works in the background and the window gives little sign of life while she does. Goal: a light, optional presence that shows her state at a glance. It is decoration: it never acts.

## 3. Scope
**In:** the dock (`RobotDock`), the three.js scene (`scene.ts`), the pure rules in `src/shared/robot.ts`, the Settings block "Alma's robot" (`RobotSettings`), the `ambience.robot.*` dictionary keys, the `three` dependency (renderer only, see ADR 0031).
**Out:** any tool, any message to the coordinator or main, any network or file access, any sound.

## 4. Users and stories
- **US-1** As the person, I want a small figure that shows whether Alma is idle, thinking, writing or working, so that I see her state without reading the chat.
- **US-2** As the person, I want to hide it or change its corner, size and look, so that it never gets in my way.
- **US-4** As the person, I want the robot to cost almost nothing while nobody is looking at it, so that Alma left open does not keep the processor at 100 % and the PC at 90 °C (owner's report, 2026-12-18: CPU at 100 % and 90-96 °C at rest; DevTools showed the robot's `frame` loop drawing at 60 fps forever, also minimized).
- **US-3** As the maintainer, I want the rules (look validation, mood, outfit, timing) in pure functions with tests, so that the scene holds only drawing.

- **US-5** As the person, I want the robot to dress for business in Companies, with a bow tie and a briefcase, and to straighten the bow tie when I come in, so that the company part of Alma feels like its own place (owner, 2026-12-18).

## 5. Acceptance criteria
- **AC-1.1** (US-1) Given the voice state and whether a chat run is going, then the mood is `listening` while recording, `speaking` while speaking, `thinking` while transcribing or thinking or while a run is going, else `idle`; the voice turn wins over a chat run. Test: tests/robot.test.ts › "follows the voice turn first, then a running chat"
- **AC-1.2** (US-1) Given a running chat, then the robot is `thinking`, becomes `writing` while text streamed in the last 1.5 s and `working` while a tool ran in the last 3 s. Test: tests/robot.test.ts › "thinks while running, writes while text streams, works while a tool runs"
- **AC-1.3** (US-1) Given a tool name, then `home_*` and `camera_*` call for the home outfit, the company tools for the suit, any other for none; the outfit lasts while the run goes and 6 s after. Test: tests/robot.test.ts › "picks the outfit from the tool"
- **AC-1.4** (US-1) Given a run that ends, then the robot is `happy` for 2.5 s only if it ended without error; a new run takes the outfit off. Test: tests/robot.test.ts › "a new run takes the outfit off; a failed run is not happy; voice wins over the chat"
- **AC-2.1** (US-2) Given a saved look that is missing, partial, old or hand-edited, then it is turned into a complete look and every invalid value falls back to the default. Test: tests/robot.test.ts › "falls back to the default for missing or invalid saved values"
- **AC-2.2** (US-2) Given a corner or size outside the known ones, then the defaults (`bottom-right`, `medium`) apply. Test: tests/robot.test.ts › "accepts only known corners and sizes"
- **AC-2.3** (US-2) Given a preset, then it changes the look but keeps visibility, corner and size; an unknown preset gives the default look. Test: tests/robot.test.ts › "keeps placement and visibility when a preset is applied"
- **AC-2.4** (US-2) Given a hat, then the antenna hides and the halo rises above tall hats. Test: tests/robot.test.ts › "hides the antenna under a hat and lifts the halo over tall hats"
- **AC-3.1** (US-1) [manual] The robot renders at about 60% of its first size (small 78x94, medium 108x130, large 144x173 px), moves in the chosen corner and never blocks clicks outside its own canvas. Owner's visual check.

- **AC-4.1** (US-4) Given the time since the last drawn frame, then a frame is drawn only once at least 1000/30 ms have passed, less 1 ms of slack for the display's tick (at most 30 frames per second, so two ticks of a 60 Hz display give one frame). Test: tests/robot.test.ts › "AC-4.1 draws at most 30 frames per second"
- **AC-4.2** (US-4) Given the window is hidden (minimized or in the tray: main sends `app:shown`, because with `backgroundThrottling: false` the page visibility API keeps saying visible), then no frame is drawn and the loop stops; when it shows again the loop restarts without a jump in the animation. Test: tests/robot.test.ts › "AC-4.2 draws nothing while the window is hidden"
- **AC-4.3** (US-4) Given the system's reduced motion (`prefers-reduced-motion: reduce`), then the robot keeps moving at the same 30 frames per second, slowed to 0.15 of its speed. Test: tests/robot.test.ts › "AC-4.3 reduced motion moves slower but keeps the same frame rate"
- **AC-4.4** (US-4) Given any screen, then the canvas draws at a pixel ratio of at most 1.5. Test: tests/robot.test.ts › "AC-4.4 caps the pixel ratio at 1.5"
- **AC-4.6** (US-4) Given the app's "Fondo en movimiento" switch off (`data-motion` set to `reduced` or `off`), then the robot is not slowed: that switch is about the background only (owner, 2026-12-18: "uno es un robot y el otro es el fondo"). Test: tests/robot.test.ts › "AC-4.6 the moving-background switch does not slow the robot"
- **AC-5.1** (US-5) Given the Companies section open and no work outfit from a tool in progress, then the robot wears its office outfit: bow tie and briefcase. In any other section it goes back to the person's own look.
- **AC-5.2** (US-5) Given a tool outfit in progress (hard hat for the house, suit for a company tool), then that outfit wins over the office one, which comes back when it ends.
- **AC-5.3** (US-5) Given the robot puts on the office outfit, then it raises a hand to straighten the bow tie once, for about 1.2 s; under the system's reduced motion it skips the gesture. The person's «Disfraces» switch off means no outfit at all.
- **AC-5.4** (US-5) [manual] The outfit and the gesture look right in Companies on the owner's PC.
- **AC-4.5** (US-4) [manual] With Alma open and idle, the CPU drops to one digit and the temperature stays around 50-60 °C in Core Temp (owner's PC, Windows Task Manager and Core Temp).

## 6. Business rules
- **BR-1** It is display only: it calls no tool, sends no message to the coordinator or main, makes no network request and touches no secret. It reads live events and the voice state already in the window.
- **BR-2** The look (visibility, corner, size, colors, accessories) is a personal preference kept in the window's `localStorage` under `alma.robot`, not an app setting; it is shown by default (`visible: true`, medium, bottom right).
- **BR-3** The robot only reflects events; a failed run is never celebrated.
- **BR-4** Only the system's `prefers-reduced-motion: reduce` slows the robot, read when the scene starts (`scene.ts`); the app's "Fondo en movimiento" switch does not (owner, 2026-12-18). If WebGL cannot start, the robot simply does not render.
- **BR-6** The scene draws at most 30 frames per second, never while the window is hidden, and at a pixel ratio of at most 1.5 (owner, 2026-12-18).
- **BR-7** The main window keeps `backgroundThrottling: false`: the voice assistant listens and speaks while the window is hidden in the tray, and throttling would cut it. The robot does not rely on throttling: it stops itself on `visibilitychange` (BR-6).
- **BR-8** The office outfit depends only on the section on screen (Companies), never on a tool (owner, 2026-12-18: «En Empresas», «Moño y maletín», «se acomoda»); tool outfits keep priority (AC-5.2).
- **BR-5** `three` is imported only from `src/renderer/src/robot/`.

## 7. Constraints and risks
- **Layers:** pure rules in `shared`, drawing in `renderer`; the renderer imports nothing from `main` or `coordinator`.
- **Dependency:** `three@0.128.0` and `@types/three@0.128.0`, see [ADR 0031](../../../docs/adr/0031-three-js-for-the-robot.md).
- **Cost:** an always-on WebGL canvas uses some GPU; the setting to hide it is the escape.

## 8. Open Questions
- [x] Q1 Exactly what the scene does under reduced motion? **Answered by the owner on 2026-12-18:** first a still frame; the same day, seeing it frozen and then choppy at 10 fps, the owner asked for it to keep moving smoothly: same 30 fps, slower (AC-4.3).
- [x] Q2 (NOT DECIDED; today's behaviour stands for 1.0.0, the owner may revisit) Is the look meant to stay per window (`localStorage`) or to sync with the rest of Settings and the phone app? Today it is per window.
- [x] Q3 (NOT DECIDED; today's behaviour stands for 1.0.0, the owner may revisit) Should the robot be hidden by default for new installs, given its GPU cost? Today it is shown.
