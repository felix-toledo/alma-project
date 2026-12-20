---
status: implemented
---

# 074 — Ask Alma from a side chat in Home, Vault and Companies

<!-- Written on 2026-12-15, after the code, at the owner's request: the feature was built without a spec and the pipeline cannot take it without one. It records what was built and the tests that check it; nothing new is decided here. The owner's words (translated): "if the Alma button is in Companies, it should offer company things; in the Vault, Vault things". -->

**Depends on:** [060](../060-animated-robot/spec.md) (the robot's face on the button), the existing conversation, chat and approval flow (unchanged), [007](../007-companies/spec.md) (the company on screen), [009](../009-knowledge-and-memory/spec.md) (the note open in the Vault).

## 1. Summary
Home, Vault and Companies show a floating button with Alma's face; on hover a question mark and sparks appear. It opens a side chat next to the section, without leaving it. A new conversation in that chat offers ready questions about what is on screen: house questions in Home, the open note (or the vault) in the Vault, the company on screen (or the list of companies) in Companies. A ready question is sent as a normal chat message.

*Amended by [081](../081-compact-ask-alma-chat/spec.md) (2026-12-20): the side chat is now a small window floating over the section at the button's corner (380 × 560 at most), the same in Home, the Vault and Companies, with the agent, the model, «Nueva conversación» and «Abrir en el chat» in a «…» menu; the Vault has no chat column any more. The button, the ready questions, BR-1 and BR-2 are unchanged.*

## 2. Problem and goal
To ask Alma about what was on screen, the person had to leave the section and go to the chat. Done means: the chat opens beside each section, and the first questions it offers fit the section.

## 3. Scope
**In:** the button and the side chat in Home, Vault and Companies; the ready questions; whether each side chat is open, kept in the window's `localStorage`.
**Out:** new tools, a new agent, new approvals (the side chat is the normal chat: every tool keeps its risk and its card).

## 4. Users and stories
- **US-1** As the owner, I want to ask Alma from the section I am in, so that I do not lose what I am looking at.
- **US-2** As the owner, I want the first questions to be about what is on screen, so that I can start with one click.

## 5. Acceptance criteria
- **AC-1.1** (US-2) Given Home, when a new side chat opens, then it offers house questions. Test: tests/ask-alma.test.ts › "offers house questions in Casa"
- **AC-1.2** (US-2) Given a company on screen, when a new side chat opens, then its questions name that company. Test: tests/ask-alma.test.ts › "asks about the company on screen, by name, in Empresas"
- **AC-1.3** (US-2) Given no company yet, when a new side chat opens in Companies, then it offers a question about which company to create. Test: tests/ask-alma.test.ts › "falls back to the list of companies when none exists yet"
- **AC-1.4** (US-2) Given the Vault, when a new side chat opens, then it asks about the open note, or about the vault when no note is open. Test: tests/ask-alma.test.ts › "asks about the open note in the Vault, and about the vault when no note is open"
- **AC-1.5** (US-2) Given any section, when a new side chat opens, then at least one ready question is offered. Test: tests/ask-alma.test.ts › "every place has at least one suggestion"
- **AC-2.1** (US-1) [manual] In Home, Vault and Companies the button opens the side chat beside the section, a ready question is sent as a chat message, and the robot never covers the button's click. Checked by hand on the owner's PC on 2026-12-15.

## 6. Business rules
- **BR-1** A ready question is an ordinary chat message: it goes through the same agent, tools, risks and approvals as a typed one.
- **BR-2** The ready questions are a closed list of dictionary keys (Spanish and English); only the company's name and the note's title are filled in.

## 7. Constraints and risks
- **Layers:** `shared` (`ask-alma.ts`, the `ask` dictionaries), `renderer` (`ask/*`, `robot/RobotFace.tsx`, `App.tsx`). No `main` or `coordinator` change.
- **Security / privacy:** none new (BR-1).

## 8. Open Questions
None.
