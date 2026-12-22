---
status: ready
---

# 081 — A compact, floating «Preguntale a Alma» chat

<!-- Written on 2026-12-20 from the owner's request by voice (translated): "The chat button that shows in Casa, the Vault, Companies and so on should be more like the chatbots that exist, smaller. Now I press it and a whole chat column opens. It would be good if it were smaller, minimalist, that it fits much better, not a giant chat. Visually, we are talking." Facts read in the repository on 2026-12-20: spec 074, `renderer/src/ask/AskAlma.tsx`, `ask.css`, `App.tsx` (the panel is a flex column in `.ask-shell` that pushes the section aside; the Vault keeps its own side chat flag). -->

**Amends:** [074](../074-ask-alma-side-chat/spec.md) (only how the side chat looks and where it sits; the button, the ready questions, BR-1 and BR-2 stay). **Depends on:** [060](../060-animated-robot/spec.md) (the face on the button).

## 1. Summary
The «Preguntale a Alma» button keeps its place. Pressing it opens a small floating chat window anchored to the button's corner, over the section, in the style of a website chat bubble, instead of a full-height column that pushes the section aside. It is the same conversation, agent, tools and approvals (074 BR-1). This is a visual change only.

## 2. Problem and goal
What hurts today (2026-12-20): the side chat takes a whole column of the window, so it feels like a second, giant chat and squeezes Casa, the Vault and Companies.
Done means: the side chat is a compact window that leaves the section as it is, looks minimal, and fits the umbra style.

## 3. Scope
**In:** the side chat's size, place, look and how it opens and closes, in Home, Vault and Companies; the dictionaries for any new label.
**Out (and why):** the main Chat section (not asked); the ready questions and the button's face (074, unchanged); any change to agents, tools or approvals (074 BR-1); the phone app.

## 4. Users and stories
- **US-1** As the owner, I want the chat to open small, over the section, so that I keep seeing what I am working on at full width.
- **US-2** As the owner, I want it to look minimal, like the chatbots I know, so that it feels like a quick question and not a second app.
- **US-3** As the owner, I want to close it back to the button without losing the conversation.

## 5. Acceptance criteria
Provisional until the open questions are answered; the planner rewrites them from the answers.

- **AC-1.1** (US-1) Given Home, the Vault or Companies, when the button is pressed, then a floating window opens at the button's corner and the section keeps its full width (nothing is pushed aside).
- **AC-1.2** (US-2) Given the window is open, then it is at most the size set by Q1 and shows only what Q4 keeps.
- **AC-1.3** (US-3) Given the window is open, when it is closed (its X or Esc), then the button shows again and reopening shows the same conversation.
- **AC-1.4** (US-1) Given a narrow window of Alma, when the floating chat opens, then it never goes outside the window and its input stays visible.
- **AC-1.5** An approval card, a ready question and an attachment work in the floating chat as in 074 (BR-1).
- **AC-1.7** (US-1) Given the Vault, when its toolbar «Chat» button, the Alma button or «Preguntarle a Alma» on a note is used, then the same floating window opens (with the note attached in the last case) and the note keeps its full width.
- **AC-1.8** (US-3) Given the window is open, when «Abrir en el chat» is chosen in its «…» menu, then the Chat section opens with the same conversation and the window closes.
- **AC-1.6** [manual] On the owner's PC: open it in Casa, the Vault and Companies and see it small, over the section, in the umbra style.

## 6. Business rules
- **BR-1** The floating chat is the same chat as 074: same conversation, agent, tools, risks and approval cards (074 BR-1).
- **BR-2** Whether it is open stays per section in the window's `localStorage`, as 074.

- **BR-3** (Q1) The window has a fixed compact size, about 380 × 560 px (smaller when Alma's window is smaller, AC-1.4), with no control that widens it to a column; the section under it never changes size.
- **BR-4** (Q2) The window sits fixed at the bottom-right corner, where the button is; it cannot be dragged and no position is stored.
- **BR-5** (Q3) Inside the window: a slim header (Alma's face, the title, a «…» menu holding the agent, the model and «Nueva conversación», and the X), the messages with their approval cards and attachments (BR-1), the ready questions of a new conversation, and the input. Nothing else of the Chat section's chrome.
- **BR-6** (Q4) Home, the Vault and Companies use the same floating window. In the Vault, its toolbar «Chat» button and «Preguntarle a Alma» on a note (which attaches the note) open that same window; there is no Vault chat column any more.
- **BR-7** (Q5) The «…» menu has «Abrir en el chat», which closes the window and opens the same conversation in the Chat section.

## 7. Constraints and risks
- Layers: `renderer` only (`ask/AskAlma.tsx`, `ask/ask.css`, `App.tsx`) and `shared/i18n` for any new label. Load `console-ui` and `umbra-ui` before the plan.
- The robot (060) moves out of the side chat's way today (`side-chat-open`); with a floating window it must not cover it either.
- Focus and keyboard: the window is a non-modal dialog; Esc closes it and returns focus to the button.
- Security / privacy: none new (BR-1).

## 8. Open Questions
- [x] Q1 How big is it? **Answered by the owner by voice on 2026-12-20:** a fixed compact window like website chatbots (about 380 × 560 px), with no expand to the full column: "it is a quick chat where you want to keep seeing what you are using; today it expands and shrinks, for example, the cameras". BR-3, AC-1.2.
- [x] Q2 Where does it sit? **Answered by the owner by voice on 2026-12-20:** fixed at the button's corner, bottom right; not draggable. BR-4, AC-1.1.
- [x] Q3 What does it show inside? **Answered by the owner by voice on 2026-12-20:** only the messages, the ready questions and the input; the agent and the model go in a small «…» menu. BR-5, AC-1.2.
- [x] Q4 The Vault? **Answered by the owner by voice on 2026-12-20:** the same small floating window in the Vault too, and everywhere: "there are two buttons that do the same, the Vault's chat button and Alma's little button below; it has to be the same small one everywhere". BR-6, AC-1.7.
- [x] Q5 A way to the full chat? **Answered by the owner by voice on 2026-12-20:** yes, «Abrir en el chat» inside the «…» menu, opening this same conversation in the Chat section. BR-7, AC-1.8.
