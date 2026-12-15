---
status: ready
---

# 059 — Home Assistant passwords typed in a card, and mail errors that do not crash

<!-- Written on 2026-12-15 from the owner's request after the deep test of Alma (translated): "the passwords should be hidden, or fields should come up to type them and then be hidden", "the coordinator closing by itself is a problem", "the card is the priority". Facts verified in the repository on 2026-12-15. Nothing here is a new business rule: it applies the existing rule that a secret never reaches a model (Constitution V, 022, 054 BR-1) to the house flows. -->

**Depends on:** [054](../054-channel-input-prompts-and-secret-replies/spec.md) (the request for input, the desktop card and the Telegram secret reply, reused unchanged), [013](../013-house-engine-and-devices/spec.md) (`home_add_device` and the window's Add device form), [049](../049-multiple-mail-accounts/spec.md) (the IMAP connection).

## 1. Summary
When a Home Assistant step that an agent drives asks for a password (an ONVIF camera account, a Tuya or eWeLink login), the person types it in the secret card of spec 054, on the desktop or on Telegram. The model never asks for it in the chat, never sees it and never passes it: the value goes window or Telegram -> main -> the coordinator's home step. The window's own Add device form stops sending empty optional fields. A mail connection that fails outside a call no longer closes the coordinator.

## 2. Problem and goal
Facts (2026-12-14 and 2026-12-15, the owner's PC):
- `home_add_device` told the model to "ask the user" for each field; a camera password was written in the chat, kept in the thread file in plain text and sent to the model provider.
- The Add device form sent `''` for an optional password; the MPD integration took it as a password and failed with "incorrect password".
- `withMailbox` created an `ImapFlow` with no `error` listener; an `ETIMEDOUT` emitted outside an awaited call closed the coordinator.

Done means: no password of a house step passes through a model call or a thread; an empty optional field never reaches Home Assistant from the window; a mail socket error is a failed call, not a crash.

## 3. Scope
**In:** `home_add_device` form steps with password fields (desktop and Telegram runs); the Add device form's submitted values; the IMAP client's emitted errors.
**Out:** the secret card itself and the Telegram path (054, unchanged); other tools that take secrets (041, 052, 037 have their own); removing a password already written in an old thread (the person deletes the conversation).

## 4. Users and stories
- **US-1** As the owner, I want to type a device password in a hidden field, so that it never stays in the chat or reaches the model.
- **US-2** As the owner, I want optional fields I leave empty not to be sent, so that a device without a password connects.
- **US-3** As the owner, I want a mail network failure not to close Alma, so that the rest keeps working.

## 5. Acceptance criteria
- **AC-1.1** (US-1) Given data from the model for a form step, when it is cleaned, then password fields and empty optional values are removed.
- **AC-1.2** (US-1) Given a form step with a password field, when the model continues it with `flow_id` and `data`, then a `secret` request for input is raised for each password field (destination: the integration and the field), the typed value is put in the step's data, any value the model passed for it is ignored, and the tool result never contains the value.
- **AC-1.3** (US-1) Given the card is cancelled or expires for a required password, when the tool runs, then nothing is sent to Home Assistant and the tool fails with `tool.home.secretCancelled` or `tool.home.secretExpired`.
- **AC-1.4** (US-1) Given a run with no person to ask (no requests for input: unattended, company, subagent), when a step needs a password, then nothing is sent and the tool fails with `tool.home.secretNeedsPerson`.
- **AC-1.5** (US-1) Given a form step with password fields, when it is described to the model, then the description says not to ask for them nor put them in data.
- **AC-1.6** (US-1) Given a step that Home Assistant returns with an error and the typed values as defaults, when it is described to the model, then a password field's default is never shown.
- **AC-2.1** (US-1) Given a value handed back by main, when the tool takes it, then it is given once and dropped after the 10-minute wait of 054.
- **AC-3.1** (US-2) Given the window's Add device form, when it is submitted, then empty optional fields are left out and required ones are kept.
- **AC-4.1** (US-3) Given an IMAP client, when the socket emits an error outside an awaited call, then the process does not crash; the awaited call still fails with it.
- **AC-5.1** (US-1) [manual] On the desktop, ask Alma to add an ONVIF camera: the password is asked in the card, not in the chat, and the camera is added. Checked by hand.

## 6. Business rules
- **BR-1** A password of a house step reaches Home Assistant only through the card; the model's value for a password field is discarded. (Constitution V, 054 BR-1)
- **BR-2** The value lives in the coordinator's memory only between the card and the step, taken once, at most 10 minutes; it is never written to the thread, a log or the audit trail (054 records the request, never the value).

## 7. Constraints and risks
- **Amends:** 013 (`home_add_device` description and behaviour), 054 (a new consumer, `home`: `home.secret.begin` host request and `home.secret` message main -> coordinator).
- **Layers:** `shared` (types, `submittedValues`, i18n), `coordinator` (`home/flow-secrets.ts`, `tools/home.ts`, `tools/email.ts`), `main` (the sink), `renderer` (the form uses `submittedValues`).
- **Security / privacy:** a new path main -> coordinator carries a secret over the process channel (→ `docs/security/CONTROLS.md`, `PRIVACY.md`).

## 8. Open Questions
- [x] Q1 Also on Telegram? DECIDED (owner, 2026-12-15): yes, the 054 path already covers it.
