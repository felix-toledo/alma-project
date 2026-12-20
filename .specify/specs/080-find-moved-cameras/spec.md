---
status: draft
---

# 080 — Find cameras that moved to a new address

<!-- Written on 2026-12-20 from the owner's request by voice (translated): after yesterday's power cut the cameras disconnected again; today he runs a script on the Desktop ("Buscar camaras": a ping sweep of 192.168.100.0/24 and then `arp -a`, matching three hard-coded MACs) to learn each camera's new IP, then types it in «Cambiar dirección» (072). "Could Alma have a button to find the cameras directly instead of going to the folder?" This is the later spec that 072 BR-15 left out. Facts read in the repository on 2026-12-20 (spec 072, 013 §7) and in the owner's script. Facts about Home Assistant (the ONVIF entry's unique id being the camera's MAC) are NOT yet checked against the pinned engine: BR-3 makes that a step before the plan. -->

**Depends on:** [073](../073-camera-monitor/spec.md) (the camera monitor, for the shortcut), [072](../072-change-device-address/spec.md) (changing an ONVIF device's stored address, its validation, audit and the restart of the managed engine), [013](../013-house-engine-and-devices/spec.md) (hub, device panel, WSL2 NAT network), [004](../004-approvals/spec.md).

## 1. Summary
When the router hands the cameras new addresses (a power cut), the person presses «Buscar cámaras» in Casa. Alma looks on the PC's local network for each added ONVIF camera by its hardware (MAC) address, shows which ones are at a new address, and moves them there with the same operation as «Cambiar dirección» (072), so nothing has to be run from a folder or typed by hand.

## 2. Problem and goal
What hurts today (2026-12-20, the owner's PC):
- After every power cut the three Tapo cameras come back at other addresses and show as unavailable.
- Finding the new addresses needs a script outside Alma with the MACs written in it, a text file to read, and then one «Cambiar dirección» per camera, each restarting the house for about a minute.

Done means: one action in Casa finds every added ONVIF camera that moved and brings it back, with no script, no typed address, and the house restarted as few times as possible.

## 3. Scope
**In:**
- A «Buscar cámaras» action in Casa, the search, and a short result: each camera with «misma dirección», «nueva dirección: x» or «no aparece en la red».
- Moving the cameras that are found at a new address, through the 072 operation.
- Validation of every found address with 072 BR-10 (private IPv4 only).

**Out (and why):**
- Adding cameras that are found but were never added to Alma: that is the add flow of 013/014.
- Reserving addresses in the router: Alma does not touch the router.
- Other integrations than ONVIF: as 072 BR-8.
- The phone app: as 072 BR-16.

## 4. Users and stories
- **US-1** As the owner, I want one button that finds my cameras' new addresses, so that I do not run a script and read a text file after a power cut.
- **US-2** As the owner, I want the moved cameras fixed with as few house restarts as possible, so that the house is not down three minutes for three cameras.
- **US-3** As the owner, I want to see what was found before or after it changes, so that I know which camera is where.
- **US-4** As the owner, I want a camera that is not on the network reported as such, and left untouched, so that a camera that is simply off is not broken.

## 5. Acceptance criteria
Provisional until the open questions are answered; the planner rewrites them from the answers.

- **AC-1.1** (US-1) Given the house Alma manages is running and has at least one ONVIF camera, when Casa opens, then a «Buscar cámaras» action is visible; with an external Home Assistant or no ONVIF camera, it is not shown (072 AC-1.13).
- **AC-1.2** (US-1, US-3) Given the action is pressed, when the search ends, then each added ONVIF camera is listed as same address, new address (with the address) or not found, within a time limit set in the plan.
- **AC-1.3** (US-4) Given a camera is not found, when the search ends, then its stored address is not changed.
- **AC-1.4** (US-2) Given more than one camera moved, when they are moved, then the house is stopped and started once for all of them (see Q2).
- **AC-1.5** (US-1) Given a found address fails 072 BR-10 (not private IPv4), when the search ends, then that camera is reported and not moved.
- **AC-1.6** (US-2) Given a moved camera does not come back at its new address, when the 072 check runs, then its old address is written back as 072 AC-1.6, and the others keep their new address.
- **AC-1.8** (US-1) Given the person asks Alma to look for the cameras, when the agent runs, then it searches with its own tool and answers with the same result as AC-1.2; moving any camera goes through 072's tool and its approval card.
- **AC-1.9** (US-1) Given the house starts or a camera turns unavailable, when no one asked, then no search runs.
- **AC-1.10** (US-3) Given the search found cameras at a new address, when it ends, then nothing is written and the house is not restarted until the person presses «Actualizar».
- **AC-1.11** (US-1) Given the camera monitor is open, when a camera has no picture, then a «Buscar cámaras» shortcut is shown that runs the same search; when every camera has a picture, it is not shown.
- **AC-1.12** (US-2) Given the approval mode is «Permitir todo», when an agent asks to move cameras, then the approval card is shown and nothing moves until the person approves.
- **AC-1.7** [manual] On the owner's PC after a router restart: press «Buscar cámaras» and see the three Tapo cameras' live pictures come back.

## 6. Business rules
- **BR-1** The search runs on the Windows side of Alma (the coordinator), not inside Home Assistant: the managed engine sits behind WSL2's NAT and cannot see the LAN (013 §7).
- **BR-2** A camera is matched only by its MAC address, never by name or by the first device that answers on a port.
- **BR-3** The MAC of each camera comes from what Home Assistant already stores for its ONVIF entry (believed to be the entry's unique id); this is checked on the pinned engine (HA 2026.10.1) before the plan. If it is not there, the work returns to the owner (Q5).
- **BR-4** Moving a camera is the 072 operation (edit `data.host`, restart, 90 s check, roll back); this spec adds no second way to change an address.
- **BR-6** (Q1) The search runs only when the person asks for it: the «Buscar cámaras» action, or a request to an agent, which uses its own tool (risk `read` for the search; moving keeps 072's `write` tool and its approval card). Alma never searches by itself (not when the house starts, not when a camera turns unavailable).
- **BR-7** (Q2) Finding never changes anything by itself: the result lists what was found and the person presses «Actualizar» to move the cameras at a new address, all of them in one stop and start of the house.
- **BR-8** (Q3) The search pings every address of the network (BR-1) and then reads the PC's ARP table, matching each camera by MAC (BR-2), as the owner's «Buscar camaras» script. No ONVIF WS-Discovery.
- **BR-9** (Q4) The network searched is the /24 of the PC's active network adapter; no range is typed by the person and no other network is searched.
- **BR-10** (Q5) When Home Assistant does not give a camera's MAC, Alma learns it once from the PC's ARP table at the camera's current, working address and keeps it with the device's id (where it is stored is decided in the plan). A camera whose MAC is not known yet is listed as «sin huella de red» and is not searched.
- **BR-11** (Q6) The action lives in Casa's header as a ghost button «Buscar cámaras» / "Find cameras". The camera monitor (073) shows a shortcut to the same search only while at least one camera has no picture; both run the same search and show the same result.
- **BR-12** (Q7) When an agent moves cameras, its approval card is always shown (`alwaysAsk`), also in «Permitir todo», with the reviewer on, or with the tool stored as always allowed; read-only mode refuses it. Searching alone needs no card (`read`).
- **BR-5** No address, MAC or credential is written to the audit trail, a log or a model (072 BR-17, Constitution V).

## 7. Constraints and risks
- Layers touched: `shared` (pure matching of MAC to camera, address check already in `shared/home-address.ts`), `coordinator` (the search and the batch move in `home/`), `renderer` (the action and its result in Casa), dictionaries es/en. Load `console-ui` and `umbra-ui` before the plan.
- Security / privacy: the search sends a ping or a discovery packet to every address of the PC's own subnet; it reads the PC's ARP table. No new secret, no third party. Update `docs/security/` (RISKS, CONTROLS) in the same PR.
- Platform: Windows only; `arp -a` output differs by language (the owner's script reads «dinámico»), so parsing must not depend on words. A /24 sweep takes seconds to a minute; the plan sets the limit.
- Depends on 072, which is built only on the local branch and not yet tested by the owner.

## 8. Open Questions
- [x] Q1 When does the search run? **Answered by the owner by voice on 2026-12-20:** only when the person presses the button or asks Alma to search (chat, voice); never by itself. BR-6, AC-1.8, AC-1.9.
- [x] Q2 After finding them, does Alma move them by itself or ask first? **Answered by the owner by voice on 2026-12-20:** it always asks; nothing moves without the person's yes. The result shows one «Actualizar» button that moves every moved camera in a single house restart. BR-7, AC-1.4, AC-1.10.
- [x] Q3 How does it search? **Answered by the owner by voice on 2026-12-20:** as his script: a ping sweep of the network and then the PC's ARP table, matched by MAC. BR-8.
- [x] Q4 Which network is searched? **Answered by the owner by voice on 2026-12-20:** the PC's own network (the /24 of its active network adapter), because Alma runs on the PC. BR-9.
- [x] Q5 If Home Assistant does not store a camera's MAC (BR-3)? **Answered by the owner by voice on 2026-12-20:** Alma learns it once, from the PC's ARP table at the camera's current address while it works, and keeps it. BR-10.
- [x] Q6 Where is the action? **Answered by the owner by voice on 2026-12-20:** in both places: the main ghost button «Buscar cámaras» in Casa's header, near the camera list, and a shortcut in the camera monitor (073) that appears only while a camera has no picture. BR-11, AC-1.1, AC-1.11.
- [x] Q7 From an agent, does moving cameras always show its approval card, even in «Permitir todo»? **Answered by the owner by voice on 2026-12-20:** yes, always, also in «Permitir todo». BR-12, AC-1.12.
