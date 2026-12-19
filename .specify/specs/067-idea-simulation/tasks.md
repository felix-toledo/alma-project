# 067 — Tasks

- [x] **T1** (AC-1.1, AC-1.2, AC-1.4, AC-2.2, AC-2.3, AC-2.5, AC-3.1, BR-3, BR-9, BR-10, BR-12) Pure rules in `src/shared/simulation.ts`, failing tests first in `tests/simulation-rules.test.ts`
- [x] **T2** (AC-1.1, AC-1.3, AC-2.1, AC-2.4, AC-3.2, AC-3.3, AC-3.4, AC-4.1–AC-4.5) Runner and store in `src/coordinator/company/simulation.ts`, prompts in `src/coordinator/prompts/simulation.ts`, failing tests first in `tests/simulation-runner.test.ts`
- [x] **T3** Wire requests and event in `shared/types.ts` and `coordinator/index.ts`; dictionary keys es/en; `docs/references/ipc-messages.md`
- [x] **T4** The «Simulaciones» tab (`companies/Simulations.tsx`, `CompaniesView.tsx`, `companies.css`), umbra rules
- [x] **T5** Docs: `docs/modules/companies.md`, `docs/context.md` (Simulation, Persona, New fact), `docs/security/CONTROLS.md`
- [x] **T7** (AC-2.6, AC-4.6, AC-4.7, BR-14) Fixes from the first real run: tolerant turn parsing, output limits with room for thinking, word-boundary cuts, stance lines, the report opens in the vault; failing tests first
- [x] **T8** (BR-4, AC-2.6, AC-4.6) Nothing is ever cut: whole posts and profiles, a cut-off answer is asked again once; failing tests first
- [x] **T9** (US-5, AC-6.1–6.4, BR-15–BR-17) The head proposes three ideas: `parseProposals` and `ideaFromProposal` in shared, `CompanyEngine.proposeIdeas`, request `company.simulation.propose`, the button and the three cards in the form; failing tests first
- [x] **T10** (US-6, AC-7.1–7.4, BR-18–BR-20) `CompanyEngine.simulationMeeting`, minutes with the adjusted idea, `canTakeToMeeting` in shared, request `company.simulation.meeting`, the button and the adjusted idea in the tab; failing tests first
- [ ] **T6** (AC-5.1) [manual] Owner's run with a real key
