---
status: ready
---

# 070 — Test mode for a company

<!-- Written on 2026-12-19 from the owner's request by voice (translated): "I need something so that tasks go through, as a test. I cannot be signing up WhatsApp or anything if they are just tests." Context: in Taller Láser, tasks stay blocked because WhatsApp Business and Instagram are not connected and no real inquiries exist. -->

**Depends on:** 007 (companies).

## 1. Summary
A company can be put in «Modo prueba». While it is on, its members do not block a task because an outside channel or real data is missing: they carry on with clearly marked made-up data, so a whole flow can be tried without connecting WhatsApp, Instagram or a real mailbox.

## 2. Problem and goal
Testing a company end to end needs channels and customers that do not exist yet, so tasks block and pile up. Done means: the owner can watch tasks go from start to finish as a rehearsal, and nothing made up can be taken for real or leave Alma.

## 3. Scope
**In:** a per-company switch «Modo prueba»; what members are told while it is on; refusing whatever leaves Alma; the «[PRUEBA]» mark and the `Pruebas/` folder; the mark on tasks born in test mode; dictionary keys (es/en).
**Out (and why):** connecting real channels; deleting test tasks or notes automatically (the owner clears them: 069); pretending to send (nothing is sent, the member writes what it would have sent).

## 4. Users and stories
- **US-1** As the owner testing a company, I want tasks to go through without real channels, so that I can try the whole flow.
- **US-2** As the owner, I want everything made up to be clearly marked and nothing to leave Alma, so that a rehearsal is never taken for real.

## 5. Acceptance criteria
- **AC-1.1** (US-1) Given a company, then its header has a «Modo prueba» switch, off unless it was turned on; while on, the header shows a visible «Modo prueba» mark. [manual] Toggle it.
- **AC-1.2** (US-1) Given test mode on, when a member is woken for a task, a review or a meeting preparation, then its instructions add the test rules: do not block because a channel, a tool, an account or real data is missing; continue with example data; mark everything made up with «[PRUEBA]»; write test notes only under `Pruebas/` in the company vault; say in the delivery what was made up. Given test mode off, the instructions are exactly as before.
- **AC-1.3** (US-1) Given test mode on, when a reviewer checks a delivery, then example data marked «[PRUEBA]» is accepted and unmarked made-up data is still rejected.
- **AC-2.1** (US-2) Given test mode on, when a member of that company calls any tool that acts outward (risk `publish`: mail, WhatsApp, Instagram, publishing, calendar, and the rest), then the call is refused before any reviewer or card, nothing is sent, and the answer tells the member to write what it would have sent as a «[PRUEBA]» note and go on.
- **AC-2.2** (US-2) Given test mode off, or an agent that is not a member of that company, then tools are authorized exactly as before.
- **AC-2.3** (US-2) Given a task created while test mode is on, then it is marked as a test task and its card shows «prueba»; turning the mode off changes no task and deletes nothing.
- **AC-2.4** (US-1) Test-mode runs spend real model money: it counts on the company's month as always. [manual] Watch the spend badge.

## 6. Business rules
- **BR-1** Test mode is per company and off by default (owner, 2026-12-19, Q1).
- **BR-2** The mark is the literal «[PRUEBA]» at the start of every made-up delivery, note and file; test notes live under `Pruebas/` (Q2).
- **BR-3** While on, nothing leaves Alma from that company's members: every `publish` tool is refused, whatever the approval mode, rules or reviewer (Q3).
- **BR-4** Test spend counts as any other spend (Q4).
- **BR-5** Turning it off deletes nothing; test tasks keep their mark until cleared (Q5).

## 7. Constraints and risks
- Layers touched: `shared/types.ts` (`Company.testMode`, `CompanyTask.test`), `shared/company-test.ts`, `coordinator/prompts/company.ts`, `coordinator/company/engine.ts`, `coordinator/approval.ts`, `coordinator/agent.ts`, renderer `companies/`, i18n.
- Security / privacy: a new refusal that only narrows what agents may do; no new tool, secret or third party. `docs/security/CONTROLS.md` gains the control.
- Risk: a model ignoring the mark; the reviewer rule (AC-1.3) and the `Pruebas/` folder limit it. The refusal (BR-3) does not depend on the model.

## 8. Open Questions
All answered on 2026-12-19: the owner accepted each recommended answer by voice ("yes, do it, it is extremely important").

- [x] Q1 A per-company switch «Modo prueba».
- [x] Q2 «[PRUEBA]» and the `Pruebas/` folder.
- [x] Q3 Nothing leaves Alma while it is on.
- [x] Q4 Test spend counts on the company's month.
- [x] Q5 Turning it off deletes nothing.
