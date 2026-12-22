---
status: ready
---

# 075 — Performance mode for older PCs

<!-- Written on 2026-12-18 from the owner's request (translated): "a button in a performance or graphics setting, for a somewhat old PC, an 'optimize performance' button that turns off the things that use a lot of CPU, GPU and temperature". Context the same day: the robot (060 US-4) and the idle loops (023 US-11) were fixed; with "Fondo en movimiento" on, the owner's PC still went to ~70 °C and ~67 % CPU, and ~50 °C with it off. Facts read from src/renderer/src/styles.css, src/renderer/src/umbra/*, src/renderer/src/robot/*, src/renderer/src/lib/ambience.ts. -->

**Depends on:** 023 (ambience, motion switch, glass look), 060 (robot).

## 1. Summary
A single switch, "Optimizar rendimiento", in Settings. Turned on, Alma drops what costs CPU, GPU and heat on an older PC: the animated background, the glass blur behind panels, the 3D robot and the infinite decorative animations. Everything works the same; only the look gets simpler. Turned off, each thing goes back to what the person had chosen before.

## 2. Problem and goal
On the owner's PC, Alma at rest used ~67 % CPU and ~70 °C with the moving background on, and ~50 °C with it off. The costly parts are spread over separate switches (background, robot) or have no switch at all (glass blur, decorative loops), so a person with an older PC has to know which ones to turn off. Done means: one switch that makes Alma light, reversibly, without losing any function.

## 3. Scope
**In:** the switch in a new Settings section "Rendimiento"; what it turns off; how it gives back the person's own choices when turned off; the dictionary keys (es/en).
**Out (and why):** background work in the coordinator (embeddings indexing, dream, heartbeat, Home Assistant in WSL): it is not graphics and has its own switches; changing it needs its own spec (Q4). Automatic detection or suggestion for a slow PC (Q3, a later spec).

## 4. Users and stories
- **US-1** As a person with an older PC, I want one switch that makes Alma light, so that it does not heat my PC or slow it down.
- **US-2** As a person, I want to turn it off and get back exactly what I had chosen, so that trying it costs nothing.

## 5. Acceptance criteria
- **AC-1.1** (US-1) Given the switch on, then the background stays still, the robot is not drawn, panels have no blur behind them and no decorative animation loops; every screen and function still works. [manual] Check each screen with the switch on.
- **AC-1.2** (US-1) Given the switch on, then the effective values are: background motion off, robot hidden, glass without blur, decorative loops off, whatever the person's own switches say. Test: tests/performance-mode.test.ts › "AC-1.2 the switch on stills the background and hides the robot"
- **AC-2.1** (US-2) Given the switch turned off, then the background, robot and the rest go back to the person's own choices, unchanged by the time the switch was on. Test: tests/performance-mode.test.ts › "AC-2.1 the switch off gives back the person's own choices"
- **AC-3.1** (US-1) Given nothing stored, or a stored value other than `true`, then the switch is off. Test: tests/performance-mode.test.ts › "AC-3.1 is off unless true was stored"
- **AC-1.3** (US-1) [manual] On the owner's PC, with the switch on and Alma idle, Core Temp stays around 40-50 °C.

## 6. Business rules
- **BR-1** The switch never changes the person's own choices: it overrides them while on and leaves them as they were (AC-2.1).
- **BR-2** It removes only looks, never a function: no tool, channel, voice or notice is turned off by it.
- **BR-3** It is off by default; nothing but the stored value `true` turns it on (Q2).
- **BR-5** Interface sounds and ambient music are not touched (Q6).
- **BR-4** The switch lives in its own Settings section, "Rendimiento" (Q1).

## 7. Constraints and risks
- **Layers:** the decision is a pure function in `shared`; the renderer applies it as a root attribute plus CSS, like `data-motion`.
- The umbra design system expects glass and a moving background; this mode is an explicit, chosen exception.

## 8. Open Questions
- [x] Q1 Where does the switch go? **Answered by the owner on 2026-12-18:** a new Settings section of its own, "Rendimiento", holding the switch "Optimizar rendimiento" (BR-4).
- [x] Q2 Default off for everyone? **Answered by the owner on 2026-12-18:** yes, off; the person turns it on.
- [x] Q3 Should Alma suggest it by itself when the PC is slow? **Answered by the owner on 2026-12-18:** not now; a later spec.
- [x] Q4 Should it also slow down background work? **Answered by the owner on 2026-12-18:** no, only what is visual, in this spec.
- [x] Q5 Should the robot be hidden or kept still? **Answered by the owner on 2026-12-18:** hidden.
- [x] Q6 Should the interface sounds and ambient music also turn off? **Answered by the owner on 2026-12-18:** no, they stay as they are.
