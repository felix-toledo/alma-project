# 075 — Plan

## Layers
- **shared** `src/shared/performance.ts`: `PERFORMANCE_KEY`, `readPerformance(raw)` (BR-3) and `performanceView(on, own)` (BR-1, AC-1.2, AC-2.1). Pure, tested in `tests/performance-mode.test.ts`.
- **renderer** `src/renderer/src/lib/performance.ts`: a tiny store in `localStorage` (a per-window look preference, like the robot's look in 060 BR-2), with `subscribe`, `usePerformance()` and `setPerformance()`; it sets `data-perf` on the root while on.
- **renderer** `src/renderer/src/components/PerformanceSettings.tsx`: the "Rendimiento" tab with one switch and its hint (BR-4), reusing the ambience switch look.
- **renderer** `RobotDock`: not drawn while the view says no robot.
- **CSS** `styles.css`: under `:root[data-perf]`, no `backdrop-filter`, the background and decorative loops (`.backdrop *`, `.alma-fab*`, `.robot-face-eyes`) without animation. Spinners and status pulses stay: they carry information (BR-2).
- **i18n** `settings.tab.performance` and `performance.*` in es and en.

## Not touched
Coordinator, main, the app settings file, sounds and music (BR-5), the person's own background and robot choices (BR-1).
