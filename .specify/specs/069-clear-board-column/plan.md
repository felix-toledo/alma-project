# 069 — Plan

- `CompanyEngine.clearColumn(company, status)` in `src/coordinator/company/engine.ts`: removes the tasks with that status, logs one activity line by `user` when any was removed, returns the count. Request `company.task.clear` `{ companyId, status }` in `shared/types.ts`, served in `coordinator/index.ts`; listed in `docs/references/ipc-messages.md`.
- Board: a small «Limpiar» button in each column header with tasks; `confirm()` with the column name and count (as the single delete does).
- Dictionary keys es/en. Tests in `tests/company-clear-column.test.ts` (AC-1.3, AC-1.4, AC-1.5).
