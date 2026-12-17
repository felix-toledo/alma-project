# 064 — Plan

<!-- Written on 2026-12-15 after the code, to record how it was built. -->

## 1. Approach
The rules are pure functions in `src/shared/camera-monitor.ts` (`monitorTiles`, `monitorColumns`, `cameraStreamUrl`, `stepTile`), tested in `tests/camera-monitor.test.ts`. `CameraMonitor.tsx` draws the wall, the focus view and full screen; `HomeView.tsx` adds the Monitor view to Home.

## 2. Layers touched
| Layer | Files |
|---|---|
| shared | `src/shared/camera-monitor.ts` **N**; `src/shared/i18n/{es,en}/home.ts` **C** |
| renderer | `src/renderer/src/home/CameraMonitor.tsx` **N**; `HomeView.tsx`, `home.css` **C** |
