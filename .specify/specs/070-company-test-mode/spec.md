---
status: draft
---

# 070 — Test mode for a company

<!-- Written on 2026-12-19 from the owner's request by voice (translated): "I need something so that tasks go through, as a test. I cannot be signing up WhatsApp or anything if they are just tests." Context: in Taller Láser, tasks stay blocked because WhatsApp Business and Instagram are not connected and no real inquiries exist. -->

**Depends on:** 007 (companies).

## 1. Summary
A company can be put in «Modo prueba». While it is on, its members do not block a task because an outside channel or real data is missing: they carry on with clearly marked made-up data, so a whole flow can be tried without connecting WhatsApp, Instagram or a real mailbox.

## 2. Problem and goal
Testing a company end to end needs channels and customers that do not exist yet, so tasks block and pile up. Done means: the owner can watch tasks go from start to finish as a rehearsal, and nothing made up can be taken for real or leave Alma.

## 3. Scope
**In:** to be settled by the open questions.
**Out (and why):** connecting real channels; changing what agents may publish.

## 4. Users and stories
- **US-1** As the owner testing a company, I want tasks to go through without real channels, so that I can try the whole flow.

## 5. Acceptance criteria
To be written when §8 is answered.

## 6. Business rules
To be written when §8 is answered.

## 7. Constraints and risks
- Risk: made-up data mixing with real records in the vault; a test message reaching a real person.

## 8. Open Questions
- [ ] Q1 What does "go through" mean? Recommended: a per-company switch «Modo prueba»; while on, members are told not to block for a missing channel, tool or real data and to continue with example data. Alternative: only a button on a blocked task, «Dar por hecha (prueba)».
- [ ] Q2 How is made-up data marked? Recommended: every delivery, note and file written in test mode starts with «[PRUEBA]», and notes go under a `Pruebas/` folder of the company vault, never among real records.
- [ ] Q3 May anything leave Alma in test mode? Recommended: no; mail, WhatsApp, Instagram and publishing tools are refused while it is on.
- [ ] Q4 Does test spend count on the company's month? Recommended: yes, it is real model spend.
- [ ] Q5 Turning it off: recommended, test tasks stay on the board marked «prueba» until cleared (069), and nothing is deleted automatically.
