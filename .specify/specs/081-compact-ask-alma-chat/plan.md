# 081 — Plan

Spec: [spec.md](spec.md) (`ready`, set by the owner by voice on 2026-12-20). Renderer only, plus dictionaries; no `main` or `coordinator` change (BR-1).

## 1. Shape
| Layer | File | What |
|---|---|---|
| shared | `shared/ask-alma.ts` | Pure `floatBox(width, height)`: the window's size inside the section, 380 × 560 at most with a 16 px margin and a floor that keeps the input visible (BR-3, AC-1.4). |
| shared | `i18n/es|en` (`ask`) | `ask.more`, `ask.openInChat`, `ask.agent`, `ask.model`. |
| renderer | `ask/AskAlma.tsx` | `AskAlmaPanel` becomes a non-modal floating dialog (`.ask-float`) at the bottom-right of `.ask-shell`: slim header (face, title, «…» menu, X), the ready questions, the chat. The «…» menu holds the agent's name, the model picker, «Nueva conversación» and «Abrir en el chat» (BR-5, BR-7). Esc closes and gives focus back to the button (AC-1.3). |
| renderer | `components/ChatView.tsx` | `bare` prop: no header (the title, model and folder chips), as the floating window carries them in its menu (BR-5). |
| renderer | `App.tsx` | Home, Companies and the Vault render the same floating panel in `.ask-shell` over the section (BR-6); VaultView gets no chat column, only whether the chat is open for its toolbar button; «Abrir en el chat» closes the window and switches to the Chat section with that thread (BR-7). |
| renderer | `vault/VaultView.tsx` | `chatOpen` for the toolbar button's pressed state; the column slot is gone. |
| renderer | `ask/ask.css` | `.ask-float`: absolute, bottom-right, glass, `--r-card`, `--glow-soft`, open with a short scale and fade (`--ease-spring`), nothing under reduced motion. |

## 2. AC → test
- AC-1.1, AC-1.7: `tests/ask-float.test.ts` reads `App.tsx` and `VaultView.tsx`: the panel is rendered inside `.ask-shell` for the three places and VaultView receives no chat element (a column can no longer come back unnoticed).
- AC-1.2, AC-1.4: `floatBox` unit tests; `.ask-float` in `ask.css` is `position: absolute` and has no `width: 100%`/`flex` that would push.
- AC-1.3, AC-1.5, AC-1.8: unchanged chat (BR-1); [manual] in AC-1.6.
