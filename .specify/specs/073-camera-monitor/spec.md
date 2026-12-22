---
status: implemented
---

# 073 — Camera monitor in Home

<!-- Written on 2026-12-15, after the code, at the owner's request: the feature was built without a spec and the pipeline cannot take it without one. It records what was built and the tests that check it; nothing new is decided here. -->

**Depends on:** [013](../013-house-engine-and-devices/spec.md) (the devices, rooms and the managed Home Assistant), [014](../014-house-plan-cameras-and-rules/spec.md) (the cameras and their pictures in the window).

## 1. Summary
Home gets a Monitor view: every camera of the house on one wall, like a security screen, laid out as square as possible, each with its number, name, room and a recording light. A click enlarges one camera and leaves the others in a strip beside it; the arrow keys move to the next or previous camera, Escape goes back to the wall, and the wall can go full screen. A camera that loses its signal shows "no signal" and a retry button.

## 2. Problem and goal
To watch the cameras, the person had to open them one by one. Done means: all of them on one screen, live, from the window, without asking an agent.

## 3. Scope
**In:** the wall, the focus view, full screen, keyboard navigation, retry; the live picture comes straight from the managed Home Assistant (its MJPEG camera stream).
**Out:** recording, alerts, the phone app and Telegram (the agent tools `camera_photo` and `camera_look` and their approvals are unchanged).

## 4. Users and stories
- **US-1** As the owner, I want to see every camera at once, so that I can watch the house from the window.
- **US-2** As the owner, I want to enlarge one and move between them, so that I can look closer without leaving the monitor.

## 5. Acceptance criteria
- **AC-1.1** (US-1) Given the house devices, when the wall is built, then only cameras are listed, ordered by room and name, each with its room. Test: tests/camera-monitor.test.ts › "lists only cameras, ordered by room and name, with their room"
- **AC-1.2** (US-1) Given a number of cameras, when the wall is laid out, then it is as square as possible. Test: tests/camera-monitor.test.ts › "lays the wall out as square as possible"
- **AC-1.3** (US-1) Given a camera picture, when its live address is built, then it points at the camera's stream, and a retry gives a fresh address. Test: tests/camera-monitor.test.ts › "builds the live address from the camera picture, and a fresh one to retry"
- **AC-1.4** (US-1) Given camera and room names, when the wall is sorted, then it uses the language's collation (numbers in number order), as every sort site in the window does (spec 025 AC-3.6). Test: tests/camera-monitor.test.ts › "sorts with the collation it is given, numbers in number order"
- **AC-2.1** (US-2) Given a focused camera, when the person steps forward or back, then the next or previous camera is focused, wrapping around. Test: tests/camera-monitor.test.ts › "moves to the next or previous camera, wrapping around"
- **AC-2.2** (US-2) [manual] On the owner's PC the wall shows the live cameras, a click enlarges one, the arrows and Escape work, and full screen works. Checked by hand on 2026-12-15.

## 6. Business rules
- **BR-1** The monitor is the person looking at his own cameras in his own window: no model, tool or agent is involved, and nothing leaves the local network.
- **BR-2** Each camera is opened once at a time, because cheap cameras serve few video connections.

## 7. Constraints and risks
- **Layers:** `shared` (`camera-monitor.ts`, the `home` dictionaries), `renderer` (`home/CameraMonitor.tsx`, `HomeView.tsx`, `home.css`). No `main` or `coordinator` change.
- **Security / privacy:** none new; the window already showed camera pictures from the managed Home Assistant (014). BR-1.

## 8. Open Questions
None.
