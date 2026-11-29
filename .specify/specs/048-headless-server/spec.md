---
status: draft
---

# 048 — Headless Alma on a server (research, low priority)

<!-- Written by `planner` on 2026-11-28 from the owner's question (translated from Spanish): "As research: if we want Alma to do everything it does but only on a VPS, command line, living there always — how hard?"
Research answer, for the record: feasible, about 1 to 2 weeks of work, because the coordinator is almost free of Electron (findings in §2). This spec records what such a mode would be so the owner can decide; it is LOW PRIORITY and is not scheduled.
The owner was not available: no grill-with-docs round was run. Every undecided rule is an unchecked Open Question in §8 with the planner's recommendation. No plan.md or tasks.md until the owner answers and sets `ready`.
One question (Q2) touches Constitution V: it cannot be answered by a spec alone; a "yes" needs an explicit constitution amendment by the human. -->

## 1. Summary
**Low priority; research.** A second way to run Alma: a headless process on a Linux server (a VPS), started by systemd or Docker, with no window, no tray and no Electron, running the same coordinator the desktop runs (agents, tools, Telegram, WhatsApp, mail, MCP, routines, the dream, the knowledge vault). The person reaches it through the channels that need no window: the existing phone PWA over the relay (027) or Tailscale (026), Telegram and WhatsApp. Settings come from a file on the server and secrets from the server's environment or credential store instead of Windows `safeStorage`. What only Electron or Windows can do today (native confirmations, Instagram publishing, rendering SVG to PNG, the managed Home Assistant engine in WSL2, local voice) is either replaced, moved to an external service, or switched off, each as decided in §8. The desktop app does not change.

## 2. Problem and goal
Alma lives only while the owner's Windows PC is on and Alma is running (026 BR-33): routines, Telegram, WhatsApp, remote access and the dream stop when the PC sleeps. The owner wants to know how hard an always-on, server-only Alma would be.

Findings (verified in code on 2026-11-28):
- The coordinator imports Electron only as a type (`import type { MessagePortMain } from 'electron'`, `src/coordinator/index.ts:2`). Its runtime coupling is `process.parentPort` (the `utilityProcess` channel) in two places (`index.ts:110`, `index.ts:1216`), the `init` message that carries settings with secrets already decrypted by `src/main/settings.ts` (`app` and `safeStorage`), and the host requests only `main` can answer (`HostRequest`, `src/shared/types.ts`): `trash`, `secret.seal`, `secret.open`, `image.render`, `instagram.publish`, `remote.confirm`, `remote.open`.
- The shell tool already falls back to `bash` off Windows; `home/engine.ts` reports `wslAvailable() = false` off Windows; `onnxruntime-node` and `sqlite-vec` publish linux-x64 builds; the knowledge index uses `node:sqlite` (Node 22.5 or later); Baileys and grammY are plain JavaScript.
- Works as is (expected, unverified on Linux): Telegram, WhatsApp, mail, MCP, routines, the dream. Needs a replacement or is off: native confirmations, secrets, Instagram, image rendering, the managed house engine, voice, and the presence signals of 034 (screen unlock, resume and idle do not exist on a server).

Goal: if the owner chooses to build it, a person can run Alma on a server, reach it from the phone and Telegram, and every capability that cannot work there says so plainly instead of failing silently, with no security rule weakened by default.

## 3. Scope
**In (if built):**
- A new headless entry point that hosts the coordinator in a plain Node process: a stand-in for `parentPort`, settings read and validated from a JSON file, secrets from the environment or systemd credentials (Q3), graceful stop on `SIGTERM`.
- An answer for each `HostRequest` action on a server (§5 group 2, decided in §8).
- What replaces the native confirmations of Constitution V and 026 BR-29 (Q2).
- A new `headless` zone in `docs/architecture.md`, `tests/support/arch.ts` `RULES` and `tests/architecture.test.ts`, with a negative fixture.
- A systemd unit and a Dockerfile (Q11), and how the operator changes settings (Q4).
- `docs/security/` (RISKS, CONTROLS, PRIVACY) in the same PR; an ADR (a new runtime target is hard to reverse).

**Out (and why):**
- Changing the desktop app's behaviour: the headless mode is additive.
- A web version of the desktop UI: the phone PWA is the UI; serving `src/renderer` from the server would need a new authenticated surface (a later spec if ever).
- Several people or tenants on one server: Alma is one person's agent (context: "one person, many agents").
- The managed Home Assistant engine (WSL2): Windows-only; on a server only the external engine mode (an HA the person runs, for example in Docker) is offered.
- Instagram publishing: it drives a real browser session in `main`; off in headless, since no browser session exists there (not a question: there is nothing to publish with).
- Windows and macOS servers, ARM builds: not requested; linux-x64 only.
- Running the desktop and the headless server for the same person at the same time: Q12.

## 4. Users and stories
- **US-1** As the owner, I want Alma to run on a server all the time, so that routines, Telegram, WhatsApp and remote access work while my PC is off.
- **US-2** As the owner, I want to reach the server Alma from my phone (PWA), Telegram and WhatsApp, so that I need no window.
- **US-3** As the owner, I want my keys kept out of plain files on the server, so that a copied disk or a leaked config does not expose them.
- **US-4** As the owner, I want anything that cannot work on a server to tell me so, so that I am not left guessing.
- **US-5** As the owner, I want the same approvals and the same "new code needs my confirmation" protection on the server, so that an always-on box with a shell is not easier to abuse than my PC.
- **US-6** As the maintainer, I want the headless entry to be a thin shell over the existing coordinator with its own architecture rule, so that the desktop and the server never fork.

## 5. Acceptance criteria
Tests name the id: `it('AC-1.1 …')`. A criterion that depends on an open answer names it "(Qn)". Operator-facing CLI text is by key (Q13).

### Start, settings and stop (US-1, US-3, US-6)
- **AC-1.1** (US-6) Given the headless entry, when it starts with a valid settings file and data folder, then the coordinator runs with no Electron module loaded at runtime and with the same agents, tools and channels the settings enable.
- **AC-1.2** (US-3) Given a settings file that is missing, not JSON, or invalid for the settings schema, when the process starts, then it exits non-zero with a message naming the file and the first invalid field, and prints no secret value.
- **AC-1.3** (US-3) Given a secret slot whose value is absent from the environment or credential store (Q3), when the process starts, then the features that need it stay off with a stated reason (for example a provider with no key), and no secret is written to disk in clear.
- **AC-1.4** (US-3) Given any log line, error or audit entry written by the headless process, when scanned with known secrets fed through every secret slot, then none appears (022 BR-4, 026 BR-15).
- **AC-1.5** (US-1) Given a running process, when it receives `SIGTERM`, then it aborts running agent runs as the desktop does on quit, writes thread files atomically (022 BR-3), closes channels and exits within a bounded time (the bound is a plan value).
- **AC-1.6** (US-1) Given Node older than 22.5, when the process starts, then it exits non-zero naming the required version.
- **AC-1.7** (US-6) Given a second headless process on the same data folder, when it starts, then it follows Q12 (refuses to start, as the desktop's single-instance rule does, unless the owner decides otherwise).

### What only main or Windows could do (US-4, US-5)
- **AC-2.1** (US-5) Given a change that would need a native confirmation on the desktop (a new or changed stdio MCP server, the approval mode «Permitir todo», turning remote access on, a scope, a camera, approving a pairing, revoke all), when it is requested on the server, then it is denied by default and audited as a denial; whether an operator command can confirm it is Q2.
- **AC-2.2** (US-4) Given `trash` (deleting a vault file), when requested, then it does what Q8 decides and never deletes permanently without that decision.
- **AC-2.3** (US-3) Given `secret.seal` / `secret.open` (used by the house engine credentials), when requested, then they use the mechanism of Q3 or are refused with a stated reason.
- **AC-2.4** (US-4) Given `image.render` (`compose_image` PNG output), when requested, then it follows Q7: rendered by a Node renderer, or refused with a `ToolError` saying it is not available on the server while the SVG is still written.
- **AC-2.5** (US-4) Given `instagram.publish`, when an agent calls it, then it is refused with a `ToolError` saying Instagram is not available on the server; the tool is not offered to agents in headless mode.
- **AC-2.6** (US-4) Given `remote.open` (opening the Tailscale download or terms in a browser), when requested, then it is refused; the operator installs Tailscale with the system's package manager (026 BR-8 forbids Alma from installing it).
- **AC-2.7** (US-4) Given the house settings on Linux, when the person picks an engine, then only the external engine mode is offered (managed needs WSL2, `wslAvailable() = false`), and an unreachable external engine shows the existing explanations.
- **AC-2.8** (US-4) Given voice, when the headless process starts, then it follows Q6 (off, or Home Assistant satellites of the planned spec 047), and no microphone or speaker is opened.

### Channels and remote access (US-2)
- **AC-3.1** (US-2) Given the Telegram, WhatsApp and mail settings and the routines and dream switches, when the headless process runs, then they behave as on the desktop, checked with the existing fakes of their tests run against the headless entry.
- **AC-3.2** (US-2) Given remote access over the relay or Tailscale, when a phone pairs, then pairing needs the confirmation decided in Q2 in place of the PC's native pairing dialog, and the 6-digit code is shown where Q2 says (for example the operator's terminal); with Q2 answered "deny", remote access cannot be turned on in headless mode.
- **AC-3.3** (US-2) Given a tool call that needs approval in a run on the server, when it waits, then it is answerable on the surfaces of Q5 (today: Telegram and, for the remote thread, the PWA approve scope), and `publish` still asks every time.
- **AC-3.4** (US-1) Given the morning greeting and wake signal (033, 034), when the server has no screen, idle or resume signal, then the wake signal follows Q10.

### Architecture, packaging and records (US-6)
- **AC-4.1** (US-6) Given `tests/architecture.test.ts`, when it runs, then the `headless` zone may import `coordinator` and `shared` only, never `electron`, `main`, `renderer`, `preload`, `remote-client` or `relay`, nobody imports it, and a negative fixture proves each rule is enforced.
- **AC-4.2** (US-5) Given the approval mode «Permitir todo» on a server, when the settings file sets it, then Q9 applies (accepted, or rejected at load with a message).
- **AC-4.3** (US-1) [manual] The systemd unit and the Docker image start Alma on a clean Ubuntu LTS VPS, survive a reboot, and Telegram answers within a minute of boot.
- **AC-4.4** (US-3) [manual] The same PR adds a risk to `docs/security/RISKS.md` (an always-on internet host with a shell tool and the vault), rows in `CONTROLS.md` (secret source, confirmations, listener) and `PRIVACY.md` (the VPS provider holds the data at rest), and the ADR.

## 6. Business rules
- **BR-1** (Constitution IV) The headless entry is a thin shell: no agent, tool or channel logic lives in it; behaviour that differs on a server is injected (the `Host` and settings the coordinator already receives), never an `if (headless)` scattered through the coordinator.
- **BR-2** (Constitution V) No native confirmation is silently skipped: on a server, anything that would need one is denied unless Q2 provides a replacement the human has written into the constitution.
- **BR-3** (Constitution V, 022 BR-1) Secrets are never persisted in clear by Alma; `ALMA_ALLOW_PLAINTEXT_SECRETS` is not a supported headless configuration unless Q3 says so.
- **BR-4** (015, 022 BR-8) The shell tool and file tools keep the working-folder sandbox and their `ToolRisk`; nothing about approvals is relaxed for the server.
- **BR-5** (026, 027) Remote access keeps its one security layer; the server is just another PC to it.
- **BR-6** This mode is low priority: no implementation starts before the owner sets `ready` and schedules it.
- Every other rule is open: §8.

## 7. Constraints and risks
- **Layers touched:** a new `src/headless/` zone (entry, settings loader, host-request answers); `coordinator/index.ts` (the two `parentPort` uses behind an injected port, keeping its Electron type import or replacing it with a shared port type); `shared/types` only if a host-request answer changes shape; `docs/architecture.md` and `tests/support/arch.ts`. No `main`, `renderer` or `remote-client` change.
- **Security / privacy:**
  - New attack surface: an always-on internet-reachable host with an agent that can run shell commands and read the vault. A new risk in `RISKS.md`; the server's own hardening (SSH, firewall, updates) is the operator's, and the docs say so.
  - New third party: the VPS provider, who can read the disk (threads, vault, audit) unless the operator encrypts it. Disclosed in `PRIVACY.md`.
  - Constitution V: native confirmations do not exist on a server (Q2).
  - WhatsApp may ban numbers whose linked device connects from datacenter IP ranges (unverified; Baileys is already unofficial, R-05). Q14.
  - No new `ToolRisk`; `instagram_publish` is withheld in headless mode.
- **Performance / platform:** linux-x64, Node 22.5 or later; the bge-m3 embedder needs several hundred MB of RAM and CPU time on first indexing (a small VPS may need the knowledge index off or more RAM; the plan states a minimum); native modules must be installed for linux-x64 (`pnpm` on the server, never `npm install`).
- **ADR:** a new runtime target and a secrets mechanism are hard to reverse: one ADR (domain-modeling `ADR-FORMAT.md`), plus one more if Q7 adds a renderer dependency.

### 7.1 Existing rules this spec amends (made when the plan lands)

| Where | Rule | What changes |
|---|---|---|
| Constitution | V (native confirmation for new code) | only if Q2 picks an operator command: the human amends the clause; otherwise unchanged and those changes are denied on a server |
| `docs/architecture.md` | §1, §2 | a seventh zone, `headless` |
| 022 | BR-1, BR-2 | secrets on a server come from the environment or credential store (Q3), not `safeStorage` |
| 022 | BR-6 | the confirmations list reads "denied on a server" (or Q2's replacement) |
| 022 | BR-9 | the outbound inventory gains the VPS provider (data at rest) |
| 026 | BR-29, AC-4.3 | the pairing approval and every other native confirmation on a server follow Q2 |
| 026 | BR-33 | "only while the PC is awake" reads "while the host runs" for a server |
| 026 | BR-8 | Alma still never installs Tailscale; on a server the operator does |
| 012 | Instagram | not offered in headless mode |
| 013 | engine modes | external only on a server |
| 019 / 024 | voice | per Q6 |
| 020 / 021 | `compose_image` PNG | per Q7 |
| 034 / 033 | wake signal | per Q10 |
| 017 | stdio MCP confirmation | per Q2 |

## 8. Open Questions
Unchecked items block `ready`. Each carries the planner's recommendation.

- [ ] Q1 **Build it at all, and when.** (a) Keep this as a recorded research result, not scheduled; (b) schedule it after the current remote-access work. **Recommended: (a)**, as the owner framed it.
- [ ] Q2 **What replaces the native confirmation on a server** (Constitution V; 026 BR-29). (a) Deny every such change on a server: no stdio MCP server can be added, «Permitir todo» cannot be chosen, and remote access and pairing are configured only by editing the settings file while the process is stopped; (b) an operator command on the server (`alma-headless confirm <id>`, interactive terminal only, audited as `user`) counts as the native confirmation, which needs the human to amend Constitution V; (c) the paired phone confirms (rejected by the planner: the phone is exactly what the confirmation protects against). **Recommended: (a) for v1**, with (b) only by explicit constitution amendment.
- [ ] Q3 **Where secrets come from.** (a) Environment variables and systemd credentials (`LoadCredential`), read at start, never written; (b) a file sealed with AES-GCM whose key comes from an environment variable; (c) plaintext settings with `ALMA_ALLOW_PLAINTEXT_SECRETS=1`. **Recommended: (a)**; `secret.seal`/`secret.open` then use (b)'s scheme only for the house engine credentials, or the external engine's token is given as a credential too.
- [ ] Q4 **How the operator changes settings.** (a) Edit the JSON file and restart the service; (b) a CLI (`alma-headless settings get|set`); (c) from the phone PWA (a new remote scope, a large change to 026). **Recommended: (a)** for v1.
- [ ] Q5 **Who answers approvals.** (a) Telegram and the PWA approve scope, as today, with the default approval mode «Preguntar»; (b) also WhatsApp; (c) a CLI on the server. **Recommended: (a).**
- [ ] Q6 **Voice.** (a) Off on a server; (b) Home Assistant voice satellites through the planned spec 047. **Recommended: (a)** until 047 exists.
- [ ] Q7 **Rendering SVG to PNG** (`image.render`). (a) Off: `compose_image` writes the SVG and reports that the PNG is not available on the server; (b) add `@resvg/resvg-js` (a new native dependency, ADR). **Recommended: (a)** for v1.
- [ ] Q8 **Deleting a vault file** (`trash`). (a) Move it to a trash folder under the data folder, emptied after N days; (b) delete permanently; (c) refuse deletion on a server. **Recommended: (a)**; N to be chosen by the owner (suggest 30).
- [ ] Q9 **«Permitir todo» on a server.** (a) Not allowed: the settings loader rejects it with a message; (b) allowed as on the desktop. **Recommended: (a)**, an always-on host with a shell should never stop asking (and Q2 (a) already makes it unreachable).
- [ ] Q10 **Wake signal and morning greeting on a server.** (a) Only the person's first message of the day counts (on any channel), and the greeting goes to Telegram and the phone push; (b) a fixed local time; (c) no greeting on a server. **Recommended: (a).**
- [ ] Q11 **Packaging.** (a) Both a systemd unit and a Dockerfile; (b) Docker only; (c) systemd only. **Recommended: (a)**, Docker for the external Home Assistant next to it.
- [ ] Q12 **Desktop and server at the same time.** Two instances with the same Telegram bot token conflict (both poll), and two WhatsApp linked devices both answer. (a) One instance per person: the docs say to turn the desktop's channels off when the server runs, and a second headless process on the same data folder refuses to start; (b) define a split (for example the server owns channels, the desktop owns house and voice). **Recommended: (a).**
- [ ] Q13 **Language of the CLI and logs.** (a) Operator messages by key in the shared dictionaries, following the `language` setting (spec 025); (b) English only, as logs are for the operator. **Recommended: (a)** for messages the person reads (start errors, confirmations), English for debug logs.
- [ ] Q14 **WhatsApp from a datacenter address.** (a) Allowed, with a written warning that the number may be banned (unverified); (b) WhatsApp off in headless mode. **Recommended: (a)**, the owner decides with the warning.
