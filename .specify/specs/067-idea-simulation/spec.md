---
status: draft
---

# 067 — Idea simulation in Companies

<!-- Written on 2026-12-18 from the owner's request (translated, by voice): "a button inside Companies with the feature of that GitHub repo where many people interact and give their opinion on the idea: the company produces an idea or a piece of information, you simulate it with the button, and you can watch everything that happens, the discussions and all". The repo is MiroFish (github.com/666ghj/MiroFish), confirmed by the owner. Facts read from its README the same day: a Python backend on OASIS (CAMEL-AI), memory in Zep Cloud (a cloud service with its own key), AGPL-3.0, "high consumption", "try fewer than 40 rounds first". The owner chose to rebuild the idea inside Alma, not to embed or run MiroFish: no MiroFish code, no Python service, no cloud memory, no licence coupling. He asked that the number of people, rounds and the rest be configurable in the section itself. Facts about Alma read from docs/modules/companies.md and src/coordinator/company/engine.ts: meetings already run one model call per turn, without tools, at low effort, and record each usage against the company's month. -->

**Depends on:** 007 (companies: engine, spend, vault), 029 (company creation; only for the shared vocabulary).

## 1. Summary
In a company, a new "Simular" action takes an idea, a piece of news or a decision the company has, invents a small crowd of people with their own personality and point of view, and lets them discuss it over a few rounds. The person watches the discussion as it happens and, at the end, gets a report: how opinion moved, the main arguments for and against, risks and suggestions. The number of people, rounds and the spending cap are set in the same place before starting. Everything runs inside Alma, with the models Alma already uses; nothing is sent to an extra service.

## 2. Problem and goal
A small business decides alone: the owner and one or two people, with no second opinion and no way to try an idea on an audience before spending on it. Alma's companies already have agents and meetings, but those are the company's own staff working, not outsiders reacting. Done means: from the company's view, the person can put an idea in front of a simulated audience, watch them argue, and read a report, at a cost they set in advance and can see.

## 3. Scope
**In:** the "Simular" entry in the Empresas view; the settings of a simulation (people, rounds, model, spending cap); generating the personas from the idea; running the rounds and showing them live; stopping; the final report and where it is kept; the cost, counted and capped; the dictionary keys (es/en).
**Out (and why):** MiroFish's code or service (owner's decision: licence, Python and cloud memory); thousands of agents (cost; the cap is part of this spec); a knowledge graph built from documents (MiroFish's GraphRAG step; Q8 decides whether vault notes can be the seed); talking to a persona after the run (Q7).

## 4. Users and stories
- **US-1** As a company owner, I want to put an idea in front of a simulated audience, so that I see how people could react before I spend on it.
- **US-2** As a company owner, I want to watch the discussion as it happens, so that I understand why opinions move, not only the result.
- **US-3** As a company owner, I want to set how many people, how many rounds and how much it may cost, so that a simulation never spends more than I accept.
- **US-4** As a company owner, I want a report at the end, kept with the company, so that I can read it again and share it.

## 5. Acceptance criteria
Draft: written against the open questions; final numbers and wording come from the answers.

- **AC-1.1** (US-1) Given a company and an idea of at least 10 characters, when the person starts a simulation, then Alma creates the configured number of personas, each with a name, a short profile and a starting stance, and shows them before the first round.
- **AC-1.2** (US-1) Given an empty or too short idea, when the person tries to start, then nothing runs and the field says why.
- **AC-2.1** (US-2) Given a running simulation, when a persona speaks, then the message appears in the view at once, with who said it and in which round.
- **AC-2.2** (US-2) Given a running simulation, when the person presses Stop, then no new turn starts, the turns already written stay, and a report is written from what there is.
- **AC-3.1** (US-3) Given the settings, then people, rounds and the spending cap can only be set inside their limits (BR-3), and the estimate of calls is shown before starting.
- **AC-3.2** (US-3) Given a simulation whose spend reaches its cap, when the next turn would start, then it does not start, the simulation ends as "stopped by the cap" and the report is written.
- **AC-3.3** (US-3) Given a simulation, then each model usage is added to the company's month like a meeting's, and the simulation shows its own total.
- **AC-4.1** (US-4) Given a finished or stopped simulation, then a report note is written in the company vault and listed in the view.
- **AC-4.2** (US-4) Given a model error in a turn, then that turn is skipped with a visible note and the simulation goes on; after N failures in a row it stops and still writes the report.

## 6. Business rules
- **BR-1** A simulation is run by the person from the Empresas view; it never starts by itself.
- **BR-2** Each persona turn is one model call without tools, like a meeting turn: personas cannot read files, act, send or spend outside the call.
- **BR-3** People, rounds and the spending cap have a default, a minimum and a maximum (Q3).
- **BR-4** The spend of a simulation counts against the company's monthly budget, and a simulation does not start when the company is over its budget (Q4).
- **BR-5** Personas are fictional. They are never real people from the person's contacts or vault, and the report says it is a simulation, not a measurement.
- **BR-6** Nothing of a simulation leaves the PC except the model calls themselves, to the provider the company already uses.

## 7. Constraints and risks
- Layers: pure rules (limits, estimate, round order, report shape) in `shared`; the runner in `coordinator/company`; the view in `renderer/src/companies`.
- Security / privacy: no new tool for agents in this draft (Q9); no new secret; no new third party; the idea text goes to the model provider already configured. Update `docs/security/` only if Q9 adds a tool.
- Cost: every turn is a paid call; the cap is the guard. The estimate must be shown before starting.
- Performance: the view must not re-render the whole discussion for each new message (long runs).

## 8. Open Questions
- [ ] Q1 Who are the people in the simulation? (a) Alma invents them from the idea, for example possible customers, competitors, an expert, a sceptic (recommended); (b) the company's own members; (c) both, the person chooses.
- [ ] Q2 What shape does the discussion have? (a) A feed like a social network: each person posts, replies and changes their mind, and the view shows it like a timeline (closest to MiroFish, recommended); (b) a round table, everyone speaks once per round like a meeting.
- [ ] Q3 Limits and defaults: people (default 8, from 3 to 30?), rounds (default 5, from 1 to 20?), cap per simulation (default USD 0.50?), and which model: the cheapest of the company's provider by default, changeable?
- [ ] Q4 Does a simulation's spend count against the company's monthly budget (recommended), or is it separate?
- [ ] Q5 Where does it live in the view: a new tab «Simulaciones» next to Tablero, Reuniones… with the list of past runs (recommended), or only a button in the header?
- [ ] Q6 While it runs, can the person step in, for example add a new fact ("the price goes up 20 %") from round 3 on, like MiroFish's "god's-eye view"? Or only watch and stop, in this spec.
- [ ] Q7 After it ends, can the person ask one of the personas a question, or ask the report? Now, or a later spec.
- [ ] Q8 Is the idea only typed text, or can the person also attach vault notes of the company as background?
- [ ] Q9 Can a company agent (the head, say) start a simulation by itself with a tool, or only the person?
- [ ] Q10 What does the report contain and in which folder of the company vault (for example `Simulaciones/<fecha> <idea>.md`)?
