# 057 — Plan

<!-- Written on 2026-12-15 after the code, to record how it was built. -->

## 1. Approach
Every rule is a pure function in `src/shared/robot.ts` (`normalizeLook`, `presetLook`, `robotLayout`, `robotMood`, `toolCostume`, `trackActivity`, `robotState`, `robotPointer`) with tests in `tests/robot.test.ts`. The renderer draws: `robot/scene.ts` builds the three.js scene, `RobotDock.tsx` places it and feeds it the live state, `RobotSettings.tsx` is the settings section, `useRobotLook.ts` keeps the look in `localStorage`. The canvas has `pointer-events: none`; a raycast decides when the robot is grabbed (`robotPointer`), and the robot fades over a control.

## 2. Layers touched
| Layer | Files |
|---|---|
| shared | `src/shared/robot.ts` **N**; `src/shared/i18n/{es,en}/ambience.ts` **C** |
| renderer | `src/renderer/src/robot/*` **N**; `App.tsx`, `components/SettingsDialog.tsx` **C** |
