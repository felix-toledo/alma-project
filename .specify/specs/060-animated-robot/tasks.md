# 060 — Tasks

<!-- Retroactive: the code and its tests landed in ca8aed1; the size cut is CSS only. -->

- [x] **T1** (AC-1.1 to AC-2.4) Pure rules and tests in `src/shared/robot.ts` and `tests/robot.test.ts` (landed in ca8aed1)
- [x] **T2** Shrink the dock to about 60% in `src/renderer/src/robot/robot.css` (no logic, no test)
- [ ] **T3** (AC-3.1) [manual] Owner's visual check: the robot is small enough, sits in each corner, shows hard hat and suit, can be hidden in Settings

## Fix 2026-12-18: CPU at 100 % at rest (US-4)

- [x] **T4** (AC-4.1, AC-4.2, AC-4.4) Pure frame rules in `src/shared/robot.ts` (`ROBOT_FPS`, `ROBOT_MAX_PIXEL_RATIO`, `robotFrameDue`, `robotPixelRatio`) with failing tests first in `tests/robot.test.ts`
- [x] **T5** (AC-4.3) `robotSpeed(reduced)` in `src/shared/robot.ts` (slower, same 30 fps under reduced motion), test first
- [x] **T6** (AC-4.1 to AC-4.4) `scene.ts` uses those rules: 30 fps gate, stop and restart on `visibilitychange` (listener removed in `dispose`), pixel ratio cap, slower animation under reduced motion
- [ ] **T7** (AC-4.5) [manual] Owner's check on his PC: Task Manager and Core Temp with Alma idle
- [x] **T8** (AC-4.6, BR-4) `robotReducedMotion` in `src/shared/robot.ts`, test first; the scene stops reading `data-motion`
- [x] **T9** (US-5, AC-5.1–5.3, BR-8) `RobotCostume` 'office', `robotState` takes the section, `officeGesture`; scene shows bow tie and briefcase and plays the gesture; failing tests first in `tests/robot.test.ts`
- [ ] **T10** (AC-5.4) [manual] Owner's look in Companies
