---
status: ready
---

# 069 — Clear a board column

<!-- Written on 2026-12-19 from the owner's request by voice (translated): "since we are testing, there has to be a button that says clear board, or clear, to delete, because I have a lot of blocked tasks (WhatsApp Business cannot be tested, I do not have it) and they pile up". Asked what it should delete, the owner chose "one button per column". Facts read from src/renderer/src/companies/CompaniesView.tsx (Board), src/coordinator/company/engine.ts (remove). -->

**Depends on:** 007 (companies, task board).

## 1. Summary
Each column of a company's task board gets a «Limpiar» button that deletes every task in that column at once, after a confirmation. It is for cleaning up after tests: for example, all the blocked tasks that can never continue.

## 2. Problem and goal
While testing, tasks pile up in a column (blocked on a channel that does not exist) and the only way out is to open and delete them one by one. Done means: one click and one confirmation empty a column.

## 3. Scope
**In:** the button on each column with tasks; the confirmation; deleting those tasks; the activity line; dictionary keys (es/en).
**Out (and why):** an undo or a bin (the single delete of 007 has none either); clearing the whole board in one click (the owner chose per column); deleting notes, minutes or chats that the tasks produced (they are the vault's and the threads').

## 4. Users and stories
- **US-1** As the owner, I want to empty a column of the board in one go, so that tasks from tests do not pile up.

## 5. Acceptance criteria
- **AC-1.1** (US-1) Given a column with at least one task, then its header shows «Limpiar»; an empty column shows none. [manual] Look at the board.
- **AC-1.2** (US-1) When the person presses «Limpiar», then a confirmation names the column and how many tasks will be deleted and says it cannot be undone; cancelling changes nothing. [manual]
- **AC-1.3** (US-1) Given the confirmation accepted, then every task of that column, and only those, is deleted, and the answer says how many.
- **AC-1.4** (US-1) Given a column with no tasks, when the request arrives anyway, then nothing changes and the count is 0.
- **AC-1.5** (US-1) Given tasks were deleted, then the company's activity gets one line by the person saying how many tasks of which column were cleared.

## 6. Business rules
- **BR-1** Clearing deletes exactly as the single delete of a task does (007): the task leaves the board; notes, minutes and chats stay.
- **BR-2** Only the person (the Directorio) can clear a column: it is a request of the window, not a tool of the agents.

## 7. Constraints and risks
- Layers touched: `shared/types.ts` (request), `coordinator/company/engine.ts`, `coordinator/index.ts`, renderer `companies/`, i18n.
- Security / privacy: no new tool, secret or stored data. Destructive: confirmed by the person each time.
- A member working on a task of that column at that moment finishes its turn; its report then finds no task (same as the single delete).

## 8. Open Questions
- [x] Q1 What does it delete? Owner, 2026-12-19: one button per column.
