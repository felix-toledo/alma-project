# 079 — Plan

- `src/shared/company-test.ts` (pure): `TEST_TAG`, `TEST_FOLDER`, `isTestMode(company)`.
- `coordinator/prompts/company.ts`: `TEST_MODE_RULES`, `TEST_MODE_REVIEW`; `taskPrompt`, `reviewPrompt` and `meetingPrepPrompt` take `testMode` and append them.
- `CompanyEngine`: passes `testMode`; `createTask` sets `test: true` while on.
- `authorize` (`coordinator/approval.ts`) takes `testMode`; a `publish` call is denied first with `tool.denied.testMode`. `agent.ts` passes it from the member's company, read fresh from settings.
- Renderer: the switch and the mark in the company header (`CompaniesView`), saved through the settings patch; «prueba» badge on test task cards.
- Tests: `tests/company-test-mode.test.ts` (AC-1.2, AC-1.3, AC-2.1, AC-2.2, AC-2.3).
