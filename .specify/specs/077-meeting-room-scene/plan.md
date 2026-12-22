# 077 — Plan

## Where things go
- `src/shared/meeting-scene.ts` (pure, no DOM): `sceneSeats(meeting)` (who sits where, chair at the head, the person only if they spoke), `bubbleText(text, max)` (Markdown removed, cut on a word, BR-2), `closesPoint(text)` (AC-1.4), `memberHue(id)` (BR-5), `lookAt(from, to)` (which way a robot turns), `readSceneShown(raw)` (AC-2.2), constants `BUBBLE_CHARS = 140`, `BUBBLE_MS = 6000`, `SCENE_KEY`.
- `src/renderer/src/companies/MeetingScene.tsx`: one SVG (table, chairs, robots) plus HTML bubbles positioned over it; reads the meeting and `working` from props only (BR-1). Live: the working member speaks; a new transcript turn opens its bubble for `BUBBLE_MS`. Replay (status `done`): a timer steps through the transcript. Show/hide in `localStorage` under `SCENE_KEY`, wrapped in try/catch.
- `MeetingRoom` in `CompaniesView.tsx` renders the scene above the transcript and the «Ocultar sala / Mostrar sala» button.
- Styles in `companies/companies.css`, tokens only. Motion is CSS (mouth, closing gesture, head turn), so «Fondo en movimiento» off and performance mode (which turns motion off) leave it still through the global rule of 023 AC-9.3 (AC-4.1).
- Dictionary keys in `src/shared/i18n/{es,en}/companies.ts`.

## Tests
`tests/meeting-scene.test.ts`: every AC of §5 that has logic (AC-1.1, AC-1.3, AC-1.4 detection, AC-2.2, AC-4.2, BR-2, BR-3, BR-5). AC-1.2, AC-2.1, AC-3.1 and AC-4.1 are UI: [manual].
