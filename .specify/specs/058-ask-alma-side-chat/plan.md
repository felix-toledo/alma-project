# 058 — Plan

<!-- Written on 2026-12-15 after the code, to record how it was built. -->

## 1. Approach
The rule (which ready questions each section offers) is a pure function, `askSuggestions(place, context)` in `src/shared/ask-alma.ts`, tested in `tests/ask-alma.test.ts`. The renderer adds `AskAlmaFab` and `AskAlmaPanel` (`src/renderer/src/ask/AskAlma.tsx`) and wraps Home and Companies in an `ask-shell`; the Vault reuses its existing chat panel. The side chat shows the compact chat of a conversation created with the normal conversation request; a ready question is sent with `chat.send`.

## 2. Layers touched
| Layer | Files |
|---|---|
| shared | `src/shared/ask-alma.ts` **N**; `src/shared/i18n/{es,en}/ask.ts` **N**; `src/shared/i18n/{es,en}.ts` **C** |
| renderer | `src/renderer/src/ask/*` **N**; `src/renderer/src/robot/RobotFace.tsx` **N**; `App.tsx`, `robot/robot.css` **C** |
