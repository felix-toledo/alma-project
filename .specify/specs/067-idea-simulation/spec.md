---
status: ready
---

# 067 — Idea simulation in Companies

<!-- US-6 added on 2026-12-18 at the owner's request: «esa idea vuelve a la empresa como feedback… y que tienen reuniones» (Q18–Q21 answered the same day). US-5 added on 2026-12-18 at the owner's request: «que la empresa primero genere un producto X o una idea, y esa idea vaya a la simulación… porque ahora es una idea random» (Q14–Q17 answered the same day). Amended again on 2026-12-18 after the second run: posts that reached 80 words were cut mid-sentence; the owner ruled that nothing is ever cut (BR-4, AC-2.6, AC-4.6). Amended on 2026-12-18 after the owner's first real run (3 people, 1 round, Haiku): one turn failed, texts were cut mid-word, the stance table showed as raw text and «Ver informe» opened the vault without the note (AC-2.6, AC-4.6, AC-4.7, BR-14). Set ready by the owner on 2026-12-18 after answering all 13 questions. Written on 2026-12-18 from the owner's request (translated, by voice): "a button inside Companies with the feature of that GitHub repo where many people interact and give their opinion on the idea: the company produces an idea or a piece of information, you simulate it with the button, and you can watch everything that happens, the discussions and all". The repo is MiroFish (github.com/666ghj/MiroFish), confirmed by the owner. Facts read from its README the same day: a Python backend on OASIS (CAMEL-AI), memory in Zep Cloud (a cloud service with its own key), AGPL-3.0, "high consumption", "try fewer than 40 rounds first". The owner chose to rebuild the idea inside Alma, not to embed or run MiroFish: no MiroFish code, no Python service, no cloud memory, no licence coupling. He asked that the number of people, rounds and the rest be configurable in the section itself. Facts about Alma read from docs/modules/companies.md, src/coordinator/company/engine.ts (meetings: one model call per turn, no tools, low effort) and src/shared/dream/model.ts (ECONOMY_MODELS, pickDreamModel, wouldCross: the cheapest keyed model and a nano-dollar cap check, spec 033). -->

**Depends on:** 007 (companies: engine, vault), 033 (economy model table and cap arithmetic).

## 1. Summary
In a company, a new tab «Simulaciones» takes an idea, a piece of news or a decision of the company, invents a small crowd of people with their own personality and point of view (possible customers, a competitor, an expert, a sceptic…), and lets them discuss it like on a social network: each one posts, replies to others and changes their mind over a few rounds. The person watches the timeline as it happens, can drop in a new fact ("the price goes up 20 %") that counts from the next round, can stop it, and at the end gets a report kept in the company vault. People, rounds, model and a spending cap are set in the same tab. Everything runs inside Alma with the models Alma already uses; nothing is sent to an extra service.

## 2. Problem and goal
A small business decides alone: the owner and one or two people, with no second opinion and no way to try an idea on an audience before spending on it. Alma's companies have agents and meetings, but those are the company's own staff working, not outsiders reacting. Done means: from the company's view, the person can put an idea in front of a simulated audience, watch them argue, steer it with a new fact, and read a report, at a cost they set in advance and can see.

## 3. Scope
**In:** the «Simulaciones» tab with its list of past runs; the settings of a simulation (people, rounds, model, spending cap); the idea text and optional company vault notes as background; generating the personas; running the rounds as a feed and showing them live; dropping in a new fact; stopping; the report note; the cost, counted and capped; the dictionary keys (es/en).
**Out (and why):** MiroFish's code or service (owner's decision: licence, Python and cloud memory); hundreds or thousands of agents (cost; BR-3 caps it); asking a persona or the report questions after the run (owner: a later spec, Q7); company agents starting a simulation (owner: only the person, Q9).

## 4. Users and stories
- **US-1** As a company owner, I want to put an idea in front of a simulated audience, so that I see how people could react before I spend on it.
- **US-2** As a company owner, I want to watch the discussion as it happens and drop in a new fact, so that I understand why opinions move and can try "what if".
- **US-3** As a company owner, I want to set how many people, how many rounds, which model and how much it may cost, so that a simulation never spends more than I accept.
- **US-5** As a company owner, I want the company itself to propose what to simulate, from what it is and what it knows, so that I test the products the company would really launch, not a random idea.
- **US-6** As a company owner, I want the company to meet about a finished simulation and adjust the idea, so that the feedback goes back into the company and the next simulation tests a better version.
- **US-4** As a company owner, I want a report at the end, kept with the company, so that I can read it again and share it.

## 5. Acceptance criteria
- **AC-1.1** (US-1) Given a company and an idea of at least 10 characters, when the person starts a simulation, then one call creates exactly the configured number of personas, each with a name, a short profile and a starting stance, shown before the first round.
- **AC-1.2** (US-1) Given an idea shorter than 10 characters, or no model with a key, when the person tries to start, then nothing runs and the tab says why.
- **AC-1.3** (US-1) Given chosen company vault notes, when the simulation starts, then their text, cut to the limits of BR-9, goes as background to the persona call and to every turn.
- **AC-1.4** (US-1) Given the persona call returns something that is not a valid list, or a list of another size, then it is retried once and, failing again, the simulation ends as failed with no rounds and no report.
- **AC-2.1** (US-2) Given a running simulation, when a persona takes its turn, then its post appears in the timeline at once, with who said it, the round, its stance, and, when it is a reply, the post it answers.
- **AC-2.2** (US-2) Given a turn whose answer names a post that does not exist, then it is shown as a new post, not a reply.
- **AC-2.3** (US-2) Given a running simulation, when the person adds a new fact, then it appears in the timeline marked as a new fact and every turn from the next round on receives it; the round in progress does not.
- **AC-2.4** (US-2) Given a running simulation, when the person presses Stop, then no new turn starts, the posts already written stay, and the report is written from what there is.
- **AC-2.5** (US-2) Given a running simulation, then each round every persona takes exactly one turn, in the same order every round.
- **AC-2.6** (US-2) Given a turn answer with unescaped quotes inside the post, then the post is still read whole; given an answer cut off before its end, the turn is asked again once, and if it comes back cut off again it is a failed turn (AC-4.2). A post is never shown or saved cut.
- **AC-3.1** (US-3) Given the settings, then people, rounds and cap can only take values inside BR-3, and before starting the tab shows the number of calls (1 + people × rounds + 1) and the model.
- **AC-3.2** (US-3) Given a simulation, when the next turn plus the report's reserve would take its spend past the cap, then the turn does not start, the simulation ends as "stopped by the cap" and the report is written.
- **AC-3.3** (US-3) Given a simulation, then each call's cost is added to the simulation's own total, shown in the tab, and nothing is added to the company's monthly spend.
- **AC-3.4** (US-3) Given nothing chosen, then the model is the cheapest economy model with a key; the person can pick another economy model with a key.
- **AC-4.1** (US-4) Given a finished or stopped simulation with at least one post, then a report note is written in the company vault at `Simulaciones/<date> <idea>.md` and opens from the run in the tab.
- **AC-4.2** (US-4) Given a model error in a turn, then that turn is skipped with a note in the timeline and the simulation goes on; after 3 failures in a row it stops and the report is written.
- **AC-4.4** (US-4) Given a past simulation, when the person deletes it, then it leaves the list and its report note stays in the vault.
- **AC-4.5** (US-4) Given a simulation that was running when Alma closed, when Alma opens again, then it shows as interrupted with its posts, no report, and no model call was made.
- **AC-4.3** (US-4) Given the report call fails, then the note is still written with the timeline and the stance counts, and says the summary could not be made.
- **AC-4.6** (US-4) Given any post, persona profile or idea, then the timeline, the personas and the report hold it whole, never cut; only the report's title, a heading, is shortened at a word with «…» because the full idea is right below it. The stance changes read as one line per round, without a table.
- **AC-4.7** (US-4) Given a finished run, when the person presses «Ver informe», then the company vault opens with the report note open, also when another vault was active.
- **AC-5.1** [manual] With the owner's key, a simulation of 5 people and 3 rounds runs end to end, the timeline reads like a feed, a new fact changes later posts, and the note opens in the vault.
- **AC-6.1** (US-5) Given a company with a head, when the person presses «Que la empresa proponga» in the new-simulation form, then the head runs once, reading the company's mission, goals and vault, and the form shows exactly three proposals, each with a title, the product, a price and the target audience.
- **AC-6.2** (US-5) Given the three proposals, when the person picks one, then the idea field is filled with it, still editable, and nothing runs until the person presses Simular.
- **AC-6.3** (US-5) Given the company or its head over the monthly budget, or a company with no members, when the person asks for proposals, then nothing runs and the form says why.
- **AC-6.4** (US-5) Given the head's answer is not three readable proposals, then the form says the ideas could not be read and the idea field is untouched.
- **AC-7.1** (US-6) Given a finished, stopped or capped simulation with a report, when the person presses «Llevar a reunión», then a meeting starts at once with every member, chaired by the head, with no preparation time, whose agenda points to the report note.
- **AC-7.2** (US-6) Given a running simulation, or one without a report, then «Llevar a reunión» is not offered and the request is refused.
- **AC-7.3** (US-6) Given that meeting ends, then its minutes hold the summary, decisions and tasks like any meeting plus «Idea ajustada»: the idea rewritten with what was agreed (product, price, audience, in whole sentences).
- **AC-7.4** (US-6) Given a simulation whose meeting produced an adjusted idea, when the person opens that simulation, then the adjusted idea shows there with «Simular la idea ajustada», which opens the new-simulation form with it, editable.

## 6. Business rules
- **BR-1** A simulation is started only by the person, from the «Simulaciones» tab; no agent, routine or channel can start one (Q9).
- **BR-2** Personas are invented by Alma from the idea and the background (Q1). They are fictional: never real people from the person's contacts or vault.
- **BR-3** Defaults and limits (Q3): people 5 (3 to 15), rounds 3 (1 to 10), cap per simulation USD 0.20 (USD 0.05 to USD 2).
- **BR-4** Each persona turn is one model call without tools, like a meeting turn: personas cannot read files, act, send or spend outside the call. A turn's answer is a post, an optional reply-to, and a stance: for, against or undecided. The persona is asked for a complete post of about 40 to 80 words in whole sentences; Alma never cuts what it writes (owner, 2026-12-18: «no tiene que haber ningún corte»).
- **BR-5** The feed shape (Q2): each round every persona, in a fixed order, sees the idea, the background, the new facts in force and the latest posts, and writes one post or one reply.
- **BR-6** The spend of a simulation is its own: it is capped by its own cap and never counts against the company's monthly budget (Q4).
- **BR-7** The model defaults to the cheapest economy model with a key (spec 033's table) and can be changed to another economy model with a key (Q3).
- **BR-8** The cap keeps a reserve for the report: a turn starts only if its estimate plus the report's estimate fit under the cap.
- **BR-9** Background notes: only notes of the company's own vault (Q8); at most 3 notes, each cut at 4,000 characters (Q11).
- **BR-10** The report (Q10) holds: the idea and background used, the settings, the personas, how stances changed round by round, the main arguments for and against, risks and suggestions, the new facts added, the spend, and a line saying it is a simulation, not a measurement.
- **BR-11** Past simulations are all kept and listed in the tab, newest first; the person can delete one, which removes it from the list and never touches its report note (Q12).
- **BR-12** A simulation running when Alma closes is shown as interrupted when Alma opens again, without a report (Q13).
- **BR-13** Nothing of a simulation leaves the PC except the model calls to the chosen provider.
- **BR-14** Each call's output limit leaves room for the model's own thinking (adaptive thinking counts against it): personas 4,000 tokens, a turn 1,500, the report 4,000. The cap still guards the spend.
- **BR-15** Proposals come from the company's head (Q14): one run of its agent, without asking anything, with its own tools to read the company vault; its spend counts against the company's monthly budget like any run of a member (the simulation that follows keeps its own cap, BR-6).
- **BR-16** The flow is propose, review, simulate (Q15): proposing never starts a simulation by itself; the person picks and may edit.
- **BR-17** Exactly three proposals each time (Q16), each with product, price and target audience (Q17); a proposal is new to the company, fitted to its mission and goals.
- **BR-18** A simulation goes to a meeting only when the person asks (Q18): «Llevar a reunión» on the finished run; never by itself.
- **BR-19** That meeting is an ordinary company meeting (spec 007): all members (Q19), the head chairs, it starts at once with 0 preparation hours (Q21); its spend is the members' and counts against the company's monthly budget.
- **BR-20** Its minutes add the adjusted idea (Q20); the adjusted idea is only a proposal for a new simulation, never simulated by itself (BR-16).

## 7. Constraints and risks
- Layers: pure rules (limits, estimate, order, parsing a turn, report text) in `shared`; the runner in `coordinator/company`; the tab in `renderer/src/companies`.
- Security / privacy: no new agent tool, no new secret, no new third party. The idea and the chosen notes go to the model provider the person picked; the tab says so. `docs/security/` gets a line for this data flow.
- Cost: every turn is a paid call; the cap is the guard and is checked before each call.
- Performance: the timeline adds messages; it must not re-render every post on each new one.

## 8. Open Questions
- [x] Q1 Who are the people? **Answered by the owner on 2026-12-18:** invented by Alma from the idea (BR-2).
- [x] Q2 What shape does the discussion have? **Answered by the owner on 2026-12-18:** a feed like a social network (BR-5).
- [x] Q3 Limits, defaults and model? **Answered by the owner on 2026-12-18:** the smaller set, 5 people, 3 rounds, USD 0.20 (BR-3); the cheapest model, changeable (BR-7).
- [x] Q4 Does the spend count against the company's monthly budget? **Answered by the owner on 2026-12-18:** no, it is separate; only its own cap limits it (BR-6).
- [x] Q5 Where in the view? **Answered by the owner on 2026-12-18:** a new tab «Simulaciones» with the list of past runs.
- [x] Q6 Can the person step in while it runs? **Answered by the owner on 2026-12-18:** yes, a new fact counts from the next round (AC-2.3).
- [x] Q7 Questions to a persona or the report after it ends? **Answered by the owner on 2026-12-18:** a later spec.
- [x] Q8 Text only or vault notes too? **Answered by the owner on 2026-12-18:** text and optional company vault notes (BR-9).
- [x] Q9 Can a company agent start one? **Answered by the owner on 2026-12-18:** no, only the person (BR-1).
- [x] Q10 Report content and place? **Answered by the owner on 2026-12-18:** a note per simulation in `Simulaciones/` of the company vault (BR-10, AC-4.1).
- [x] Q11 Background notes limit? **Answered by the owner on 2026-12-18:** at most 3 notes, each cut at 4,000 characters (BR-9).
- [x] Q12 Past runs? **Answered by the owner on 2026-12-18:** all kept, each can be deleted (BR-11).
- [x] Q14 Who proposes the idea? **Answered by the owner on 2026-12-18:** the company's head, reading the mission, goals and notes; its spend goes to the company budget (BR-15).
- [x] Q15 How does it flow? **Answered by the owner on 2026-12-18:** propose, review, then simulate (BR-16).
- [x] Q16 How many proposals? **Answered by the owner on 2026-12-18:** three to choose from (BR-17).
- [x] Q17 What does a proposal hold? **Answered by the owner on 2026-12-18:** product, price and target audience (BR-17).
- [x] Q18 How does the feedback go back to the company? **Answered by the owner on 2026-12-18:** a «Llevar a reunión» button on the finished simulation (BR-18).
- [x] Q19 Who attends? **Answered by the owner on 2026-12-18:** every member (BR-19).
- [x] Q20 What comes out? **Answered by the owner on 2026-12-18:** minutes, tasks and an adjusted idea ready to simulate again (BR-20).
- [x] Q21 When does it start? **Answered by the owner on 2026-12-18:** at once (BR-19).
- [x] Q13 A run cut by closing Alma? **Answered by the owner on 2026-12-18:** shown as interrupted, without a report and without any call at start-up (BR-12).
