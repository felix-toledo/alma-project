---
status: ready
---

# 039 — Remote unlock with the passkey, and device lifetime

<!-- Written by `planner` on 2026-11-28 from the owner's request (translated from Spanish): "Once remote access works I want it to (a) last 15 days, (b) ask for my fingerprint every time I enter, (c) always work."
2026-12-02: the owner answered all ten Open Questions (Q1 to Q10, §8); the decisions are reflected in the ACs and BRs below. `status: ready` was set by `planner` on the relayed instruction of the agent that launched it, which relays the owner's answers; the owner may revert it (same precedent as 033 and 034). Plan and tasks written the same day.
(c) is a separate /fix, already diagnosed, and a precondition of this spec, not part of it (§3).
Depends on 026 (`implemented`), 027 (`ready`, built and deployed) and 028. Amends them explicitly in §7.1; it edits none of their documents. It does edit files of the protected 027 security layer: the plan lists exactly which, and a human task recomputes the manifest. -->

## 1. Summary
Today a paired phone opens Alma straight into its tabs: the device key in the phone's storage signs a challenge, the PC hands back a one-hour bearer token, and nobody is asked who is holding the phone. With this spec, every time the phone app is opened (a cold start, and a return from the background after more than 5 minutes) the phone asks for the passkey it already registered at pairing, which the phone's system unlocks with the fingerprint, the face or the phone's own screen lock, and the PC hands out a session token only after it verified that passkey assertion. The token lives only in the app's memory. The unlock is always on: there is no setting. A UI-only lock screen is rejected on purpose: it is cheap but anyone who reads the phone's storage could skip it. The hourly renewal while the app stays open is silent, but only while the session it renews is still live on the PC. A phone the PC records without a passkey keeps working with its device key alone, with a visible warning on the phone and a badge in the PC's device list. The device lifetime of 15 days stays as it is today (15 days without use, renewed by every use). The step-up for opening and disarming (026 BR-24) is unchanged.

## 2. Problem and goal
What hurts today:
- A paired phone that is unlocked and in someone else's hand opens Alma with no further check: chat, approvals, the house, cameras, notes and conversations, as far as the scopes the owner switched on allow (022 BR-12 and its 028 amendment already record that a stolen unlocked phone can start runs in desktop conversations).
- The passkey created at pairing (`src/remote-client/screens/Pair.tsx`, `lib/webauthn.ts`; `userVerification: 'required'`, `rpId` = `location.hostname`) is only used for the step-up of opening a lock, an alarm or a gate (`lib/stepup.ts`, `src/coordinator/channels/remote/stepup.ts`). 026 BR-24 says so explicitly ("passkey for step-up only", ADR 0020).
- The bearer token is kept in the phone's IndexedDB (`usePwa.ts`, `saveSession`), so it outlives closing the app for up to an hour.
- The owner reads "it does not last" as a lifetime problem. The real device lifetime is already 15 days idle, sliding (`DEVICE_IDLE_MS`, `src/coordinator/channels/remote/store.ts:59`, refreshed on every authenticated call); what makes the phone pair again on every launch is the bug of §3 Out.

Done means: a paired phone with a passkey cannot read or do anything on the PC after a cold start, or after more than 5 minutes in the background, until the person passed the passkey check on that phone, and this is enforced by the PC, so a copy of the phone's storage alone gets no session; failures say why and never wipe the phone's pairing; the lifetime rule is the one the owner chose, written once.

## 3. Scope
**In:**
- A PC-verified unlock: the session challenge also carries what the phone needs to ask for the passkey, and `verifyAssertion` (`src/shared/remote/webauthn.ts`, the step-up's verifier) checks the assertion; the challenge is bound to the device and single use.
- `/api/session` issues a token only after a valid device signature **and** a valid unlock assertion, or a silent renewal that the live session proves (BR-15), or, for a device the PC records without a passkey, the signature alone (BR-11). The exact contract is in the plan.
- The phone keeps the session token in memory only; nothing about the session is written to IndexedDB or any other storage, and a token left there by an earlier version is deleted.
- The unlock screen on the phone (cold start and return from the background), its failure states, and the warning shown on a phone without a passkey.
- The badge in the PC's device list for a device recorded without a passkey (`renderer`, «Acceso remoto» tab).
- The device lifetime rule, restated once.
- Both transports: Tailscale and the relay (027). The unlock lives in the one security layer; neither transport changes.
- What happens to phones already paired when this ships.
- `docs/security/` (R-14, `CONTROLS.md`) in the same PR as the code; an ADR that amends ADR 0020's "passkey for step-up only" and "a fallback for phones without a passkey: not chosen".

**Out (and why):**
- **The "always works" bug** (owner's (c)): a separate `/fix`, already diagnosed, and a **precondition** that merges before this spec's implementation starts. Diagnosis, for the record: the spent pairing fragment is baked into the installed PWA's start URL, so every launch re-pairs (`App.tsx:36`); the PC forgets bearer tokens on restart and the phone wipes its device key on the resulting 401 (`usePwa.ts`); the relay's handshake answer `410` (hs3) is read as a revoke (`relay/client.ts`). Building the unlock on top of that bug would make every launch look like a failed unlock.
- A UI-only lock screen (a gate drawn by the page with no PC check): rejected, bypassable by reading the phone's storage.
- A PIN or password typed into Alma as a fallback: rejected by the owner (Q3 chose option b).
- A setting to turn the unlock off: rejected by the owner (Q4).
- Changing the step-up of 026 BR-24 (opening and disarming): stays per action, with no window (Q6).
- Forcing a fingerprint specifically: WebAuthn lets the phone's system choose fingerprint, face or the screen-lock PIN or pattern; Alma cannot demand one of them (Q7).
- A lockout or revocation after failed unlocks: not chosen (Q9).
- A way for the phone, or for the person at the PC, to switch a device that has a recorded passkey over to "no passkey": not requested; the way back is to remove the phone on the PC and pair it again (BR-12).
- Per-device unlock settings, remote-side configuration of the unlock, a "remember this phone" option: not requested.
- Changing the 1-hour relay end-to-end session (027 BR-25): unaffected, it sits beneath the bearer session.

## 4. Users and stories
- **US-1** As the owner, I want the phone app to ask for my fingerprint every time I open it, so that someone holding my unlocked phone cannot use Alma.
- **US-2** As the owner, I want the check to be enforced by my PC, not only drawn on the phone, so that copying the phone's storage is not enough to get in.
- **US-3** As the owner, I want a failed or cancelled fingerprint to let me try again and never unpair my phone, so that a wet finger does not cost me a new QR scan.
- **US-4** As the owner, I want a paired phone to stay paired for 15 days, so that I do not scan a QR every few days.
- **US-5** As the owner, I want a phone with no passkey to keep working with a clear warning, and a clear message and a way back when a phone's passkey was deleted, so that I am not stuck.
- **US-6** As the maintainer, I want the unlock to work the same over Tailscale and over the relay, inside the one security layer, so that no transport gets a weaker path.
- **US-7** As the owner, I want to see in the PC's device list which phones have no passkey, so that I know which ones are not protected by the unlock.

## 5. Acceptance criteria
Tests name the id: `it('AC-1.1 …')`. Phone text is cited by its key in the PWA's own dictionaries (`src/remote-client/i18n/`, §6.1); the PC's device-list text by its key in `src/shared/i18n`. "Unlock assertion" means a passkey assertion over the session challenge, with the user-verified flag, for that device.

### The unlock gate (US-1, US-2, US-6)
- **AC-1.1** (US-1) Given a paired device with a passkey and no session in memory, when the phone app starts cold, then it shows `remote.pwa.unlock.title` and asks the phone's system for the passkey before it fetches any state, conversation, note, house or camera data.
- **AC-1.2** (US-2) Given a device the PC records with a passkey, when it presents a valid device-key signature but no unlock assertion (and no live session to renew, AC-1.7), a wrong assertion, or one made for another device, and asks `/api/session` for a token, then the PC refuses and issues no token; no operation that needs a session answers it. A refusal for a missing or wrong assertion is a different answer from the refusal of the device key (AC-2.6).
- **AC-1.3** (US-2) Given an unlock challenge, when its assertion is presented a second time, after the challenge lifetime (the 60 seconds of `CHALLENGE_MS`), with a signature counter that went backwards, or for a different device, then it is refused and the challenge is consumed (pass or fail, as the step-up does today).
- **AC-1.4** (US-2) Given an assertion whose authenticator data does not carry the user-verified flag, when the PC checks it, then it is refused: presence alone (a tap) does not unlock.
- **AC-1.5** (US-2) Given an unlocked session, when the phone's storage (IndexedDB, local storage, caches) is inspected, then no session token is found there; when the app is closed and opened again, AC-1.1 applies. A token an earlier version left in IndexedDB is deleted the first time this version runs.
- **AC-1.6** (US-1) Given an unlocked session, when the app returns from the background after more than 5 minutes, then the token is dropped from memory and AC-1.1 applies; after 5 minutes or less, the app resumes with no prompt.
- **AC-1.7** (US-1) Given an unlocked session in the foreground, when the bearer session nears its hour, then it is renewed silently, by the device-key signature, with no prompt, and the PC accepts the renewal only because the live session it renews proves it. Given the session is no longer live on the PC (it expired, or the PC restarted), when a renewal or a call is attempted, then the phone shows the unlock screen (AC-1.1) and does not wipe anything.
- **AC-1.8** (US-6) Given the same device, passkey and assertion presented over the Tailscale transport and over the relay, when the PC verifies them, then the verdict is the same: the verifying function takes no transport input (as 026 AC-3.2), and each transport checks the origin and `rpId` the device paired on.
- **AC-1.9** (US-1) Given the phone is opened by tapping a push notification (026 AC-11.1, 033) from a cold start, when it starts, then AC-1.1 applies before the approval or greeting is shown.
- **AC-1.10** (US-1) Given an unlocked session, when the person opens or disarms a sensitive thing, then the step-up of 026 AC-5.13 is still asked for that action (Q6).
- **AC-1.11** (US-1) Given a successful unlock, when it completes, then the PC records one `remote` audit entry for it (outcome ok, `detail.deviceId`, no assertion or challenge material); a silent renewal records none.

### Failures (US-3, US-5)
- **AC-2.1** (US-3) Given the unlock prompt, when the person cancels it or the system reports a failed check, then the phone shows `remote.pwa.unlock.failed` with `remote.pwa.unlock.retry`, keeps its device key and pairing, and fetches nothing; retrying asks for a new challenge.
- **AC-2.2** (US-3) Given repeated failed unlocks, when they continue, then the PC applies no rule beyond today's 60 requests per minute per device (026 BR-31), which counts the session calls too, and audits each failed unlock as a denied entry, throttled (026 BR-30); there is no lockout and no revocation (Q9).
- **AC-2.3** (US-3) Given the PC is unreachable (asleep, Alma closed, transport down), when the app starts, then it shows `remote.pwa.pcUnreachable` and retries as today (026 AC-8.1) without opening the passkey prompt, since no challenge can be fetched.
- **AC-2.4** (US-5) Given a device the PC records with no passkey (none could be created at pairing, 026 AC-4.13), when it asks for a session, then the PC issues it on the device-key signature alone, and the phone, once open, shows the warning `remote.pwa.unlock.noPasskey` where the person sees it on every screen; opening and disarming stay refused for it as before (026 AC-5.21).
- **AC-2.5** (US-5) Given a device the PC records with a passkey and the phone can no longer find it (deleted from the phone's password manager, phone reset, a new phone restored from backup), when the system reports no matching credential, then the phone shows `remote.pwa.unlock.lost` with the way back of §6.1 (remove this phone in Alma on the PC, then pair again); it does not wipe the device key by itself, and the PC does not lower the requirement for this device (BR-12).
- **AC-2.6** (US-3) Given an unlock refusal, when the phone handles it, then it is never treated as the key refusal of 026 AC-5.3: only a refusal of the device key wipes the phone (026 AC-8.5). An earlier version of the phone app that reads the new refusal gets an answer it does not read as a revoke.
- **AC-2.7** (US-7) Given a device the PC records with no passkey, when the person opens the device list in the «Acceso remoto» tab, then that row shows the badge `remote.devices.noPasskey`; a device with a passkey shows none.

### Device lifetime (US-4)
- **AC-3.1** (US-4) Given a device used or unlocked within the last 15 days, when it is exactly 15 days since its last use it still works; past 15 days it is refused as in 026 AC-5.3 and removed by the sweep (026 AC-6.9). Every authenticated call and every unlock renews the 15 days (the clock is the same `lastSeen`, sliding, as today; Q1).
- **AC-3.2** (US-4) Given the "always works" fix of §3 has merged, when the PC restarts or the relay session ends, then a paired phone within its lifetime is asked to unlock (AC-1.1; a phone without a passkey is let in silently, AC-2.4) and is not asked to pair again. [manual] Checked with a paired Android phone across a PC restart, over each transport.

### Existing devices, platforms and records (US-5, US-6)
- **AC-4.1** (US-5) Given devices paired before this spec shipped, when the PC first runs this version, then each one with a recorded passkey starts asking at its next open, and each one without keeps working under AC-2.4 (Q5); no device is made to pair again by this spec.
- **AC-4.2** (US-1) [manual] On a real Android phone (Chrome, installed app) and a real iPhone (Safari, installed to the home screen), over Tailscale and over the relay: cold start asks for the fingerprint or face, cancel shows the retry, success opens the tabs, background past 5 minutes asks again, and the step-up of a lock still asks separately. The same walk records whether iOS accepts the prompt on opening with no tap, and whether the platform tells a cancelled prompt from a missing credential (plan §8).
- **AC-4.3** (US-2) [manual] The same PR updates `docs/security/RISKS.md` (R-14: a stolen unlocked phone now needs the owner's biometric or screen lock), `CONTROLS.md` (the unlock row) and the ADR that amends ADR 0020; every key of §6.1 exists in its dictionaries and their parity tests pass.

## 6. Business rules
- **BR-1** (owner's request (b); amends 026 BR-24) The passkey registered at pairing is used for two things: unlocking the app (this spec) and the step-up of opening and disarming (026 BR-24, unchanged; Q6). It is the same credential; no second passkey is created.
- **BR-2** (owner's request (b), Constitution V) The unlock is enforced by the PC: a session token is issued to a device with a passkey only after the PC verified a fresh unlock assertion with the user-verified flag, bound to that device, or a silent renewal under BR-15. A gate drawn only by the phone does not count.
- **BR-3** (amends 026 BR-23) The phone keeps the session token in memory only. 026 BR-32 ("the phone keeps only its key and the app shell") is thereby stricter, not looser.
- **BR-4** (026 BR-1, BR-14; 027 BR-1, BR-8) The unlock is part of the one remote channel and the same on every transport; reaching the PC over any transport still grants nothing without it.
- **BR-5** (026 BR-22) A failed, cancelled or impossible unlock never wipes the phone: only the PC's refusal of the device key does.
- **BR-6** (026 BR-30; Q9, Q10) Unlock failures are audited as denied, throttled, with `detail.deviceId` and no proof material, and apply no rule beyond the 60 requests per minute per device. Each successful unlock is audited (one `remote` entry per app open, so the remote-activity list shows when the phone was opened); a silent renewal is not.
- **BR-7** (026 BR-15) Unlock challenges and assertions never appear in logs, audit entries, error messages, fixtures or prompts.
- **BR-8** (026 BR-17, BR-20) Phone UI work loads the `console-ui` and `umbra-ui` skills at plan and implement time and the plan names the existing PWA components and tokens it uses (the PWA already has `primary` and `ghost` buttons and `pwa-note` / `pwa-error` text); this spec invents none. Text by key (§6.1).
- **BR-9** (Q4) The unlock is always on for every device with a passkey: there is no setting, no switch in the «Acceso remoto» tab and nothing the phone can send that turns it off.
- **BR-10** (Q7) The PC accepts whatever user verification the phone's system accepts (fingerprint, face, screen-lock PIN or pattern), as long as the assertion carries the user-verified flag. No text in Alma promises "fingerprint only".
- **BR-11** (Q3, option b) A device the PC records without a passkey keeps working with its device key alone, with a visible warning on the phone (`remote.pwa.unlock.noPasskey`) and a badge in the PC's device list (`remote.devices.noPasskey`). It still cannot open or disarm (026 AC-5.21): the step-up has no fallback.
- **BR-12** (reading of Q3 under BR-2 and Q4; flagged to the owner) Whether a device must unlock is decided only by the PC's record of its passkey; what the phone says (no credential found, cancelled, "I have none") never lowers it. A device recorded with a passkey whose passkey was lost on the phone stays refused (AC-2.5) until it is removed on the PC and paired again, which registers a new passkey. Otherwise a person holding a copy of the phone's storage could claim to have no passkey.
- **BR-13** (Q1) The device lifetime is 15 days without use, renewed by every authenticated call and every unlock (sliding, as today). There is no cap counted from pairing.
- **BR-14** (Q2) The phone asks again after a return from the background of more than 5 minutes, and always on a cold start.
- **BR-15** (Q8, made coherent with BR-2) While the app stays in the foreground, the hourly renewal is silent (device-key signature, no prompt), and the PC accepts it only while the session it renews is still live on the PC. A session that lapsed (expired, or the PC restarted) is brought back only by an unlock.

### 6.1 UI text keys
Initial wording; the dictionaries are the source once implemented. Phone keys go in the PWA's dictionaries (`src/remote-client/i18n/`); `remote.devices.noPasskey` goes in the PC's (`src/shared/i18n/{es,en}/remote.ts`).

| Key | es (rioplatense) | en (US) |
|---|---|---|
| `remote.pwa.unlock.title` | Desbloqueá Alma | Unlock Alma |
| `remote.pwa.unlock.button` | Desbloquear | Unlock |
| `remote.pwa.unlock.failed` | No se pudo comprobar que sos vos. | Alma could not confirm it is you. |
| `remote.pwa.unlock.retry` | Probar de nuevo | Try again |
| `remote.pwa.unlock.noPasskey` | Este celular no tiene passkey, así que Alma se abre sin pedir verificación. Para activarla, quitá este celular desde Alma en la PC y emparejalo de nuevo. | This phone has no passkey, so Alma opens without asking you to verify. To turn it on, remove this phone from Alma on the PC and pair it again. |
| `remote.pwa.unlock.lost` | No se encontró la passkey de Alma en este celular. Quitá este celular desde Alma en la PC y emparejalo de nuevo. | Alma's passkey was not found on this phone. Remove this phone from Alma on the PC and pair it again. |
| `remote.devices.noPasskey` | Sin passkey | No passkey |

The draft's `unlock.lost` said to forget the PC "in Settings"; Settings sits behind the unlock, so it is not reachable from that state. The wording above points to the device list on the PC, which already exists (revoking there makes the phone wipe itself and offer to pair, 026 AC-5.3).

## 7. Constraints and risks
- **Layers touched:** `shared/remote` (the session body gains an optional assertion and an optional renewal token, the challenge reply says whether a passkey is recorded, the pure decision function); `shared` (`DeviceView` gains a field); `coordinator/channels/remote` (session issuance, an unlock flow modelled on `StepUpFlow`, audit of unlocks, the 60 per minute budget on session calls, the origin the verifier uses); `remote-client` (unlock screen, in-memory token, background rule, the warning, `ensureToken` in `usePwa.ts`); `renderer` (one badge in the device list). No `main`. The exact files, protected and not, are in the plan §2.
- **Security / privacy:** no new tool and no `ToolRisk` (026 BR-11 still holds). No new secret, no new third party, no new stored personal data on the PC (the passkey public key already exists). Biometric data never leaves the phone's authenticator: Alma sees only a signed assertion. R-14 and `CONTROLS.md` change in the same PR; an ADR is needed because it reverses ADR 0020's "passkey for step-up only" and "a fallback for phones without a passkey: not chosen". The protected files of the 027 layer change; the manifest is recomputed by a human (plan §2).
- **Facts the plan must verify before implementation** (each is a task, plan §8):
  - The passkey was created without `residentKey` and the phone does not keep the credential id; the step-up calls `navigator.credentials.get` with no `allowCredentials`. Whether every target phone finds a non-discoverable credential that way is unverified; the plan's remedy is for the PC to return the credential id (it is inside the attestation it stored) with the challenge.
  - The step-up and pairing verifiers build the expected origin from the PC's `hostName` state (`https://<hostName>`); over the relay the origin is `https://<routing id>.<relay domain>` (027). Which value the verifier gets per transport must be checked, or relay-paired phones will fail every unlock.
  - iOS: WebAuthn in an installed home-screen app, whether it accepts the prompt on opening with no tap, and iOS evicting the storage of a home-screen app not opened for a while (026 known limit), which would look like AC-2.5.
  - Whether the phone's platform tells a cancelled prompt from a missing credential (both may surface as the same error).
  - `visibilitychange` timing on Android and iOS for the background rule (BR-14).
- **Precondition:** the "always works" `/fix` (§3 Out) merges first.
- **Performance / platform:** one extra round trip and one system prompt per open.

### 7.1 Existing rules this spec amends (made when the plan lands, not in this draft)

| Spec | Rule | What changes |
|---|---|---|
| 026 | BR-24, AC-4.13, AC-5.21 | the passkey also unlocks the app (BR-1); a phone without a passkey keeps working with the device key alone, with a warning and a badge (BR-11); it still cannot open or disarm |
| 026 | BR-22, AC-6.8 | a session is issued after signature **and** unlock assertion (or the silent renewal of BR-15); the silent renewal needs the live session |
| 026 | BR-23 | the session mechanism of the ADR gains the unlock step; the token is memory-only (BR-3) |
| 026 | BR-31 | the 60 per minute per device also counts the session calls of a device (AC-2.2) |
| 026 | BR-32 | confirmed and narrowed: no session token in storage |
| 026 | AC-3.6 | the route table is unchanged; the body of `/api/session` and the reply of `/api/session/challenge` change |
| 027 | BR-12, AC-3.10 | read with this: the bearer session above the end-to-end session now needs the unlock; the end-to-end session itself is unchanged |
| 028 | BR-28 | confirmed unchanged: no per-read step-up; the unlock gates the session, not each read |
| 022 | BR-12 | owner-only access gains "and a PC-verified passkey unlock on every app open"; the stolen-phone note of its 028 amendment is narrowed |
| ADR 0020 | "passkey for step-up only"; "a fallback for phones without a passkey: not chosen" | superseded in part by ADR 0025 |

## 8. Open Questions
None open. All ten were answered by the owner on 2026-12-02.

- [x] Q1 **Device lifetime.** Decided (owner, 2026-12-02): option (a), keep it sliding: 15 days without use, renewed by every use, as today. (BR-13, AC-3.1.)
- [x] Q2 **When to ask again after the background.** Decided (owner, 2026-12-02): 5 minutes (option c); a cold start always asks. (BR-14, AC-1.6.)
- [x] Q3 **A device with no usable passkey.** Decided (owner, 2026-12-02): option (b), the device keeps working with the device key alone, with a visible warning on the phone and a badge in the PC's device list. (BR-11, AC-2.4, AC-2.7.) Reading made explicit in BR-12 and AC-2.5, to be confirmed by the owner: "no usable passkey" is decided by the PC's record (none was created at pairing); a phone that lost a passkey the PC has on record stays refused and re-pairs, because the PC cannot tell that phone from a copy of its storage.
- [x] Q4 **Switch or always.** Decided (owner, 2026-12-02): always on, no setting. (BR-9.)
- [x] Q5 **Phones already paired when this ships.** Decided (owner, 2026-12-02): option (a); a device with a recorded passkey starts asking at its next open, one without follows Q3. (AC-4.1.)
- [x] Q6 **Does an unlock replace the step-up?** Decided (owner, 2026-12-02): no, the step-up stays per action. (BR-1, AC-1.10.)
- [x] Q7 **What counts as "fingerprint".** Decided (owner, 2026-12-02): accept whatever the phone's user verification accepts; no "fingerprint only" promise. (BR-10.)
- [x] Q8 **Renewal while the app stays open.** Decided (owner, 2026-12-02): the hourly renewal stays silent. (BR-15, AC-1.7; BR-15 adds that the PC accepts it only while the session it renews is live, which BR-2 requires.)
- [x] Q9 **Failed unlocks.** Decided (owner, 2026-12-02): no extra PC rule beyond 60 requests per minute per device and the throttled audit. (AC-2.2, BR-6.)
- [x] Q10 **Audit of a successful unlock.** Decided (owner, 2026-12-02): audit each successful unlock. (AC-1.11, BR-6.)
