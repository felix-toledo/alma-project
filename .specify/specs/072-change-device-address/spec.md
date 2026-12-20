---
status: ready
---

# 072 — Change a device's address without removing it

<!-- Written on 2026-12-16 from the owner's request by voice (translated): after a power cut the router gave three ONVIF cameras (his Tapo cameras) new IP addresses; the only way in Alma was to remove each camera and add it again; "the account is the same, the password is the same, the camera name is the same, the only thing that changes is the IP; wouldn't a label or button that opens something to change just the IP be more comfortable?" Facts verified in the repository on 2026-12-16 (src/coordinator/home/hub.ts, flow.ts, tools/home.ts, home/index.ts, src/renderer/src/home/DevicePanel.tsx, specs 013, 014, 059, docs/security). Questions Q1 to Q14 were all answered on 2026-12-16 by the owner by voice, accepting every recommended default; the answer reached the planner through the coordinator that launched it (a relayed answer, as in 039 and 054), and the owner may revert any of them. Facts about Home Assistant's own behavior (the ONVIF config entry with `data.host`, port 2020, `already_configured` for the same MAC, reconfigure flows) come from the owner's request and are NOT yet checked against the pinned engine (013 BR-1, HA 2026.10.1): BR-7 makes that check a step before the plan. -->

**Depends on:** [013](../013-house-engine-and-devices/spec.md) (hub, config flows, `home_edit_device`, device panel, the window's requests), [014](../014-house-plan-cameras-and-rules/spec.md) (plan placement, cameras), [054](../054-channel-input-prompts-and-secret-replies/spec.md) and [059](../059-home-flow-secrets/spec.md) (a password is typed in the secret card and never reaches a model), [004](../004-approvals/spec.md) (approval modes).

## 1. Summary
When a device's network address changes (a router hands out new IP addresses after a power cut), the person opens the device's panel in Casa, presses a «change address» control, types the new address in a small form that asks for nothing else, and the device comes back at the new address. Its account, password, name, room, entities, position on the plan and every rule that points at it stay exactly as they were: nothing is removed and added again. An agent can do the same when asked, through its own tool. The first version covers ONVIF devices (the owner's three Tapo cameras) and nothing else (BR-8).

## 2. Problem and goal
What hurts today (2026-12-16, the owner's PC):
- After a power cut the router gave three ONVIF cameras new IP addresses. Alma has no way to say "this camera is now at another address". The only way is `home_remove_device` or the panel's "Quitar dispositivo" and then adding the camera again, retyping the account and password, and then re-placing and re-naming it.
- Removing a camera also dropped its place in the plan, its room and its name, and (until the fix of 2026-12-16, 013 AC-8.4) left parts of the new device disabled.
- `home_edit_device` and the panel's name and room selector change a device's registry data only; nothing in Alma changes the connection data of an integration (the hub reads config entries as id, domain, title and state only; `entries()` in `hub.ts`).

Done means: changing the address of a device that is already added is one short form in the panel, or one agent request, and afterwards the device is the same device (same id, same entities, same name, room and plan position) talking to the new address.

## 3. Scope
**In:**
- A «change address» control in the device panel for ONVIF devices, a small form with the address only, and its confirmation and error messages.
- A separate tool for agents to do the same.
- The coordinator and hub operation that changes the address through the entry's reconfigure flow in Home Assistant, without removing the device or its config entry.
- Validation of the typed address before Home Assistant is called.
- Keeping name, room, entities, plan placement, camera watches, rules and the phone's camera allow-list pointing at the same device.

**Out (and why):**
- **Detecting by itself that a camera moved** (finding it again by its MAC or by discovery) and offering the change: a later spec, nothing here depends on it (BR-15). The owner asked for the manual way.
- Integrations other than ONVIF: each one's flow asks different fields; a later spec adds them one by one with their own test (BR-8).
- Changing the port, the account name or the password of a device: the owner said only the address varies (BR-1). A password change is a different flow (it needs a secret card, 054, 059).
- Changing a device's address from the phone app (remote channel, scopes and step-up, 026): not asked; a later spec if wanted (BR-16).
- Changing several devices in one request: a later spec, because it has to decide what happens when one of three fails (BR-18).
- Changing the Home Assistant engine's own address (the Settings → Casa field of 041): unrelated.
- Fixed IP / DHCP reservation on the router: Alma does not touch the router.
- Removing and adding devices (013 AC-8.4, unchanged).

## 4. Users and stories
- **US-1** As the owner, I want to change only the address of a camera from its panel, so that I do not have to remove it and add it again after the router changes its IP.
- **US-2** As the owner, I want to ask Alma (chat, voice, Telegram) "the patio camera is now at 192.168.x.y", so that it is done without opening the window.
- **US-3** As the owner, I want the camera to stay the same camera (same name, room, plan position, rules, allowed on the phone), so that nothing else needs redoing.
- **US-4** As the owner, I want a clear message when the new address does not work, and I want the camera left as it was, so that a typo does not break it.
- **US-5** As the owner, I want my camera password never to be shown or sent to a model, and to be asked for only if Home Assistant cannot work without it, so that changing an address does not expose it.

## 5. Acceptance criteria
Tests name the id (`it('AC-1.1 …')`). The criteria below follow what the owner asked for, what the code already does and the owner's answers of 2026-12-16 (section 6 cites each).

### The panel (US-1, US-4)
- **AC-1.1** (US-1) Given an ONVIF device is selected, when its panel opens, then a «change address» control is visible; given any other device (a light, a plug, a device of any other integration), then the control is not shown (BR-8).
- **AC-1.2** (US-1) Given the control is pressed, when the form opens, then it has one editable field, the address, and the actions to save and to cancel; it does not show or ask for an account, a password, the name, the room or the port (BR-1, BR-19).
- **AC-1.3** (US-1) Given the device's ONVIF entry stores an address, when the form opens, then the field starts with it; given it cannot be read, then the field starts empty and the form says in plain words that the current address could not be read (BR-9).
- **AC-1.4** (US-1, US-3) Given a valid new address Home Assistant accepts, when the person saves, then the form closes, the panel confirms with the device's name and the new address, and the device is available again at the new address with the same id, entities, name, room and plan position (see AC-3.1). No confirmation dialog is asked before saving (BR-12).
- **AC-1.5** (US-4) Given an empty address, a hostname, an address with a scheme, port, path or spaces, an IPv4 address outside 10/8, 172.16/12 and 192.168/16 (public, loopback, link-local, 100.64/10), or an IPv6 address, when the person saves, then Home Assistant is not called, the field shows why, and the saved address is unchanged (BR-10).
- **AC-1.6** (US-4) Given Home Assistant cannot bring the camera up at the new address within 90 s of starting again, when the person saves, then the old address is written back, Home Assistant starts again with it, the form stays open with a plain message that the camera did not answer at the new address, and the device keeps its old address (BR-6, BR-7).
- **AC-1.7** (US-4) Given the form is open, when it is closed or cancelled before saving, then nothing is written and Home Assistant is not touched.
- **AC-1.8** (US-4) Given the house is not connected or is turned off, when the person opens the form or saves, then it fails with the existing messages of 013 AC-5.7 and AC-5.8 and changes nothing.
- **AC-1.9** (US-1) [manual] On the owner's PC with the three Tapo cameras: change one camera's address in the panel and watch its live picture come back; the other two and everything in the plan are untouched. Checked by hand.
- **AC-1.10** (US-4) Given the current address is known and the person types the same one, when they save, then it is refused with a plain message and Home Assistant is not called (BR-10).
- **AC-1.11** (US-5) Given an address change, when it runs, then no password is asked: the stored account and password of the entry are kept untouched (BR-13).
- **AC-1.12** (US-1) Given the person opens the form, then it says plainly that saving restarts the house for about a minute (every device is unavailable meanwhile) (BR-7).
- **AC-1.13** (US-1) Given the house runs on an external Home Assistant (013, not the one Alma manages), when the device panel opens, then the control is not shown, and the tool refuses with a message saying it only works with the house Alma manages (BR-7).

### The agent tool (US-2, US-5)
- **AC-2.1** (US-2) Given a request naming an ONVIF device and a valid address, when the agent calls the tool, then the address is changed with the same operation the panel uses and the answer says the device, the old address (when known) and the new one.
- **AC-2.2** (US-2) Given the target matches several devices, when the tool runs, then it fails asking for the exact id and changes nothing (as 013 AC-8.3; the tool never accepts `all`).
- **AC-2.3** (US-2) Given the target matches nothing, or matches a device that is not ONVIF, when the tool runs, then it fails with the existing not-found message, or with a message saying that changing the address is only available for ONVIF devices, and changes nothing.
- **AC-2.4** (US-2) Given the tool has `ToolRisk` `write` (BR-11), when it is called, then it goes through the approval policy of that class: the approval card shows "<device>: <old> → <new>" (the old address only when known); a denied card changes nothing; "Permitir todo" runs it without a card; the read-only approval mode refuses it (004).
- **AC-2.5** (US-5) Given the tool, when it runs, then it takes no password and no account as input, and the answer, the approval card, the thread and the audit trail never contain a credential.
- **AC-2.6** (US-2) Given an agent working inside a company, when its tools are built, then it does not get this tool (013 AC-5.13, BR-19).
- **AC-2.7** (US-4) Given an address Alma or Home Assistant refuses (AC-1.5, AC-1.6, AC-1.10), when the tool runs, then it fails with the same message the panel shows and changes nothing.
- **AC-2.8** (US-2) Given a run with no person watching (a routine or a rule), when it calls the tool, then the change runs like any `write` tool under the approval policy; it never needs a secret card (BR-13).

### The device stays the same (US-3)
- **AC-3.1** (US-3) Given an address change succeeds, when the snapshot is read afterwards, then the device has the same id, the same entity ids, the same name and area, and the same item in the plan; no config entry, device or entity was removed, created or disabled by the operation.
- **AC-3.2** (US-3) Given an address change fails at any step, when the snapshot is read afterwards, then the device, its entities and its config entry are as before, and no pending Home Assistant step is left open.
- **AC-3.3** (US-3) Given camera watches, judgment rules, Home Assistant automations or the phone's camera allow-list point at the device before the change, when it succeeds, then they still point at it (no id changed).
- **AC-3.4** (US-3) Given an address change succeeds, when the window shows the device, then it shows it available again within the time the engine reports it (the hub's registry reload, 013 AC-10.1), with no restart of Alma.
- **AC-3.5** (US-3) Given the operation ends with a device whose id differs from the one it started with, when the hub checks it, then the operation is reported as failed (a defect of this feature), and no plan item, rule or allow-list is re-pointed automatically (BR-14).

### Audit (US-2)
- **AC-4.1** (US-2) Given a change by an agent or from the panel, when it ends (done, refused by validation, refused by Home Assistant, or denied), then the audit trail records it under an action of its own with the device id, the integration domain and the outcome, and never the old or the new address nor any credential (BR-17).

## 6. Business rules
Each written once. Anything not here is an Open Question, not an `if`. BR-1 and BR-2 are the owner's request; BR-7 to BR-19 are his answers of 2026-12-16 (each Q of section 8 names its rule).

- **BR-1** The only thing the person changes is the device's address. The account, the password, the name, the room and the port stay as they were. (The owner, 2026-12-16.)
- **BR-2** The device is never removed and added again by this feature, and the operation never deletes a config entry, a device or an entity. The device keeps its id, its entity ids, its name, its room and its place in the plan. (The owner's request; the opposite of today's workaround.)
- **BR-3** A device's password never reaches a model, a log, an error message, a fixture, the thread or the audit trail (Constitution V, 059 BR-1). It is asked again only under BR-13.
- **BR-4** The window's request is the person acting (013 AC-9.6, 059): it needs no approval of its own.
- **BR-5** The agent tool follows the approval policy of its `ToolRisk` (004), is offered under the same conditions as the other `home_*` tools (013 BR-19: feature on, not in a company), and is refused in read-only mode.
- **BR-6** Home Assistant is the judge of whether the new address works; Alma does not treat an unreachable address as saved, and does no reachability check of its own (BR-10).
- **BR-7** (Q1, re-decided by the owner on 2026-12-18, Q15) The check BR-7 asked for was done on 2026-12-18: the ONVIF config flow of Home Assistant 2026.10.1 (and of its `dev` branch) has no reconfigure step; it has `user`, `reauth` (account and password only), `dhcp`, `device` and `configure`. The owner chose instead to **edit the stored address**: with the house Alma manages, Alma stops Home Assistant cleanly (its own stop service), changes only `data.host` of that ONVIF config entry in `/config/.storage/core.config_entries`, and starts Home Assistant again. The entry, its device and entities, its account and password stay as they are. Only the managed engine can do this; an external Home Assistant cannot (AC-1.13).
- **BR-8** (Q2) The feature covers the ONVIF integration (domain `onvif`) only. The panel does not show the control, and the tool refuses, for every other device. A later spec adds integrations one by one.
- **BR-9** (Q3, amended by Q15) The form shows the current address read from the entry's stored data (the same file BR-7 edits); if it cannot be read, the field is empty and the form says so. The agent's answer states the old address only when known. Alma keeps no copy of entry data.
- **BR-10** (Q4) Alma validates before calling Home Assistant: a literal IPv4 address only (no hostname, no IPv6, no scheme, no port, no path, no spaces), inside 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16; public, loopback, link-local and 100.64.0.0/10 addresses are refused. The same address as the current one, when known, is refused with a plain message. There is no Alma-side reachability check. This is a pure function in `shared`, tested alone. The refusal texts are dictionary keys named in the plan.
- **BR-11** (Q5) The agent tool is a new, separate tool (name decided in the plan, e.g. `home_set_device_address`); `home_edit_device` stays a rename and move. Its `ToolRisk` is `write`. Its approval card previews "<device>: <old> → <new>" (the tool's `preview`; the old address only when known). The private-range rule of BR-10 is the guard on where the camera's stored credentials can go. It never accepts `all`.
- **BR-12** (Q6) The window's form does not ask for a confirmation after the address is typed: the form is the explicit act, and the change can be reverted by changing it back.
- **BR-13** (Q7, amended by Q15) No password is asked: editing the stored address keeps the entry's account and password, so no secret card is built or raised.
- **BR-14** (Q8, Q14) Whether the new address belongs to the same device is Home Assistant's decision: Alma shows its message and changes nothing when it refuses. If the plan finds that Home Assistant accepts a different device under the same entry, or that the operation can end with a new device id, the work returns to the owner. A device id that differs after the operation is a failure of this feature (AC-3.5); no automatic re-pointing of plan items, rules or allow-lists is built.
- **BR-15** (Q9) Automatic detection of a moved camera (Home Assistant sees the same MAC at a new IP and Alma offers or applies the change) is a later spec, not part of this one. *Amended by [080](../080-find-moved-cameras/spec.md) (2026-12-20): a search on request, by MAC on the PC's network, moves several cameras with one restart through `changeAddresses`; `changeAddress` and this spec's tool are unchanged.*
- **BR-16** (Q10) The change is available from the desktop panel and to agents only, not from the phone app's Casa tab.
- **BR-17** (Q11) The audit trail records a dedicated action (name decided in the plan, e.g. `home.address`) with the device id, the integration domain and the outcome (done, refused by validation, refused by Home Assistant, denied), and neither the old nor the new address (the trail stores identifiers, not content; `docs/context.md` Audit trail). The tool writes it through its `auditAction`; the panel's request is audited the same way if the window's other house requests are audited today. The plan states whether they are; if not, it returns to the owner before deciding.
- **BR-18** (Q12) One device per change; three cameras are three short forms or three tool calls. A bulk change is a later spec.
- **BR-19** (Q13) The control is a ghost button «Cambiar dirección» / "Change address" next to the device's manufacturer, model and integration line in `DevicePanel.tsx`, opening a small modal built from the `umbra-ui` modal and text field, with «Guardar» / "Save" and «Cancelar» / "Cancel", the error under the field, and the tool's answer in the person's language. The exact dictionary keys (`home.address.*`) and component names come from the `console-ui` and `umbra-ui` skills in the plan.

## 7. Constraints and risks
- **Layers touched** (`docs/architecture.md`): `shared` (a pure address check, the window request type in `types.ts`, dictionary keys in `i18n/es` and `i18n/en`); `coordinator` (`home/hub.ts` and `home/flow.ts` for the operation, `home/index.ts` for the window request, `tools/home.ts` for the tool); `renderer` (`home/DevicePanel.tsx` and a small form); `main` only as the existing sink of the secret card (059). Load the `console-ui` and `umbra-ui` skills before the plan and reference their components and tokens by name; no color, spacing or component outside them.
- **Amends on build:** 013 (the tool list in §3, the window requests in AC-9.6, the risk list in BR-13) and 014 (cameras). 013 AC-8.4 stays as is.
- **Security / privacy:** changing the address changes where Home Assistant sends the device's stored credentials. A wrong or hostile address (typed by mistake, or given by an agent that read an injected instruction) would send a camera's account and password to that host. The controls are BR-10 (private IPv4 ranges only, stricter than `home_add_device`, which accepts any host), BR-11 (an approval card that shows the new address, `write`; the owner chose it over `publish`, so "Permitir todo" mode runs it with no card) and BR-17 (audit). No new secret, no new third party, no new stored personal data; `docs/security/CONTROLS.md` and `RISKS.md` get an entry in the same PR for the address guard and for the residual risk of "Permitir todo" (Constitution V).
- **Platform / compatibility:** the managed engine is Home Assistant 2026.10.1 on WSL2's NAT network (013 §7): an Alma-side reachability check from Windows would differ from what Home Assistant inside WSL reaches, which is why there is none (BR-10). An external Home Assistant can be another version, and a reconfigure step may not exist there (BR-7). The feature does not need a restart of Alma and must not depend on the LAN discovery that WSL's NAT does not give (013 §7).
- **Limits:** one device per change (BR-18).

## 8. Open Questions
- [x] Q15 ONVIF has no reconfigure flow (BR-7 check, 2026-12-18). How is the address changed? **Answered by the owner on 2026-12-18:** edit the stored address with Home Assistant stopped and start it again (recommended option, over a guided remove-and-add that asks the password again, or pausing the spec). BR-7, BR-9, BR-13, AC-1.3, AC-1.6, AC-1.7, AC-1.11 to AC-1.13, AC-2.8.
All answered on 2026-12-16 by the owner by voice, accepting the recommended default of each (relayed through the coordinator that launched the planner); each answer is written into §5/§6 as cited. The spec stays `draft`: only the human sets `ready`. Before the plan, BR-7 requires checking the reconfigure flow on the pinned engine.

- [x] Q1 Which Home Assistant mechanism changes the address? DECIDED (owner, 2026-12-16, accepted the recommended default): the integration's reconfigure flow, verified on the pinned engine before the plan; no fallback to re-running the add flow or editing entry data. BR-7.
- [x] Q2 Which devices does the control cover? DECIDED (owner, 2026-12-16, accepted the recommended default): ONVIF only; the rest later, one integration at a time. BR-8, AC-1.1, AC-2.3.
- [x] Q3 Can the form show the current address? DECIDED (owner, 2026-12-16, accepted the recommended default): only when Home Assistant's step gives it, empty otherwise. BR-9, AC-1.3.
- [x] Q4 What does Alma validate before calling Home Assistant? DECIDED (owner, 2026-12-16, accepted the recommended default): IPv4 only in 10/8, 172.16/12 and 192.168/16, same address refused, no Alma-side reachability check. BR-10, AC-1.5, AC-1.10.
- [x] Q5 Shape and `ToolRisk` of the agent tool. DECIDED (owner, 2026-12-16, accepted the recommended default): a separate tool at `write`, approval card "<device>: <old> → <new>", the private-range rule as guard. BR-11, AC-2.4.
- [x] Q6 Confirmation in the window? DECIDED (owner, 2026-12-16, accepted the recommended default): no. BR-12, AC-1.4.
- [x] Q7 What if the reconfigure step asks for credentials again? DECIDED (owner, 2026-12-16, accepted the recommended default): asked in the secret card of 054 only when the step requires it, by the 059 path. BR-13, AC-1.11, AC-1.12, AC-2.8.
- [x] Q8 What if the new address is a different device? DECIDED (owner, 2026-12-16, accepted the recommended default): Home Assistant decides and its message is shown; return to the owner if it accepts a different device. BR-14, AC-1.6.
- [x] Q9 Automatic detection of a moved camera? DECIDED (owner, 2026-12-16, accepted the recommended default): a later spec. BR-15.
- [x] Q10 Is the control on the phone app's Casa tab? DECIDED (owner, 2026-12-16, accepted the recommended default): no, desktop and agents only. BR-16.
- [x] Q11 What does the audit trail record? DECIDED (owner, 2026-12-16, accepted the recommended default): a dedicated action with device id, domain and outcome, never the addresses. BR-17, AC-4.1.
- [x] Q12 One device per change, or several at once? DECIDED (owner, 2026-12-16, accepted the recommended default): one per change. BR-18.
- [x] Q13 Words and place of the control in the panel. DECIDED (owner, 2026-12-16, accepted the recommended default): ghost button «Cambiar dirección» / "Change address" in the panel, a small `umbra-ui` modal. BR-19.
- [x] Q14 Plan placement, rooms and entities if Home Assistant ends up with a new device. DECIDED (owner, 2026-12-16, accepted the recommended default): not allowed, a failure of this feature; no automatic re-pointing. BR-14, AC-3.5.
