# 080 — Tasks

Each task: failing test first, then code, then `pnpm run check:fast`. One commit per task.

- [x] T0 Baseline: home and address suites (072, 073) green on 2026-12-20 before any change.
- [x] T1 `shared/camera-find.ts` `parseMac` and `entryMacs` from `unique_id`; a serial number gives no MAC (plan §0, BR-3).
- [x] T2 `parseArp`: Spanish and English `arp -a` output, several interfaces, static and dynamic rows, garbage lines (plan §2).
- [x] T3 `subnet24`: picks the real adapter over vEthernet, WSL and Tailscale; none → a plain refusal (BR-9).
- [x] T4 `matchCameras`: same, moved, not found, no MAC, refused by 072 BR-10; match by MAC only (BR-2, AC-1.2, AC-1.3, AC-1.5).
- [x] T5 `coordinator/home/find.ts` `findCameras` with fake deps: pokes 254 addresses once, reads ARP once, ends inside 20 s, writes nothing (AC-1.2, AC-1.10).
- [x] T6 `learnMacs` and the store in `<dataDir>/home/camera-macs.json`; a camera with neither MAC is `noMac` (BR-10).
- [x] T7 `changeAddresses`: one rewrite for all, per-camera wait, one write-back for the failed ones, ids unchanged (AC-1.4, AC-1.6, BR-7).
- [x] T8 Window requests `home.cameras.find` and `home.cameras.move`; managed house only; re-check BR-10 on every address (AC-1.1).
- [x] T9 Tools `home_find_cameras` (`read`) and `home_move_cameras` (`write`, always asks, also in «Permitir todo»); no search on their own (AC-1.8, AC-1.9, AC-1.12, BR-6, BR-12).
- [x] T10 Audit `home.find` and `home.address` with no address or MAC (BR-5).
- [x] T11 Dictionaries es/en and their completeness test.
- [x] T12 `FindCameras.tsx` and the button in `HomeView.tsx` (load `console-ui` and `umbra-ui` first) (AC-1.1, AC-1.10, BR-11).
- [x] T13 Shortcut in `CameraMonitor.tsx` only while a camera has no picture (AC-1.11).
- [x] T14 Docs: security RISKS and CONTROLS, home module, IPC messages, glossary, 072 amendment note.
- [ ] T15 [manual] AC-1.7 on the owner's PC after a router restart.
