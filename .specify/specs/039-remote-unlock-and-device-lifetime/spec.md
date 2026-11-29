---
status: draft
---

# 039 — Remote unlock with the passkey, and device lifetime

<!-- Written by `planner` on 2026-11-28 from the owner's request (translated from Spanish): "Once remote access works I want it to (a) last 15 days, (b) ask for my fingerprint every time I enter, (c) always work."
The owner was not available: no grill-with-docs round was run. Every undecided rule is an unchecked Open Question in §8 with the planner's recommended default and the options. The spec cannot go to `ready` until each is answered by the owner. No plan.md or tasks.md until then.
(c) is a separate /fix, already diagnosed, and a precondition of this spec, not part of it (§3).
Depends on 026 (`implemented`), 027 (`ready`, built and deployed) and 028. Amends them explicitly in §7.1; it edits none of them. -->

## 1. Summary
Today a paired phone opens Alma straight into its tabs: the device key in the phone's storage signs a challenge, the PC hands back a one-hour bearer token, and nobody is asked who is holding the phone. With this spec, every time the phone app is opened (a cold start, and a return from the background after a number of minutes still to be decided) the phone asks for the passkey it already registered at pairing, which the phone's system unlocks with the fingerprint, the face or the phone's own screen lock, and the PC hands out a session token only after it verified that passkey assertion. The token lives only in the app's memory. A UI-only lock screen is rejected on purpose: it is cheap but anyone who reads the phone's storage could skip it. The device lifetime of 15 days stays as it is today (15 days without use, renewed by every use) unless the owner chooses a fixed 15 days from pairing (§8 Q1). The step-up for opening and disarming (026 BR-24) is unchanged.

## 2. Problem and goal
What hurts today:
- A paired phone that is unlocked and in someone else's hand opens Alma with no further check: chat, approvals, the house, cameras, notes and conversations, as far as the scopes the owner switched on allow (022 BR-12 and its 028 amendment already record that a stolen unlocked phone can start runs in desktop conversations).
- The passkey created at pairing (`src/remote-client/screens/Pair.tsx`, `lib/webauthn.ts`; `userVerification: 'required'`, `rpId` = `location.hostname`) is only used for the step-up of opening a lock, an alarm or a gate (`lib/stepup.ts`, `src/coordinator/channels/remote/stepup.ts`). 026 BR-24 says so explicitly ("passkey for step-up only", ADR 0020).
- The bearer token is kept in the phone's IndexedDB (`usePwa.ts`, `saveSession`), so it outlives closing the app for up to an hour.
- The owner reads "it does not last" as a lifetime problem. The real device lifetime is already 15 days idle, sliding (`DEVICE_IDLE_MS`, `src/coordinator/channels/remote/store.ts:59`, refreshed on every authenticated call); what makes the phone pair again on every launch is the bug of §3 Out.

Done means: a paired phone cannot read or do anything on the PC after a cold start, or after the background time of Q2, until the person passed the passkey check on that phone, and this is enforced by the PC, so a copy of the phone's storage alone gets no session; failures say why and never wipe the phone's pairing; the lifetime rule is the one the owner chose, written once.

## 3. Scope
**In:**
- A PC-verified unlock: a new unlock challenge on the narrow API, reusing the step-up's assertion verifier (`verifyAssertion` in `src/shared/remote/webauthn.ts`), bound to the device, single use.
- `/api/session` issues a token only after a valid device signature **and** a valid unlock assertion (the order and the exact contract are plan decisions).
- The phone keeps the session token in memory only; nothing about the session is written to IndexedDB or any other storage.
- The unlock screen on the phone (cold start and return from the background), its failure states, and what a phone with no usable passkey does (Q3).
- The device lifetime rule (Q1), restated once.
- Both transports: Tailscale and the relay (027). The unlock lives in the one security layer; neither transport changes.
- What happens to phones already paired when this ships (Q5).
- `docs/security/` (R-14, `CONTROLS.md`) in the same PR as the code; an ADR that amends ADR 0020's "passkey for step-up only".

**Out (and why):**
- **The "always works" bug** (owner's (c)): a separate `/fix`, already diagnosed, and a **precondition** that merges before this spec's implementation starts. Diagnosis, for the record: the spent pairing fragment is baked into the installed PWA's start URL, so every launch re-pairs (`App.tsx:36`); the PC forgets bearer tokens on restart and the phone wipes its device key on the resulting 401 (`usePwa.ts`); the relay's handshake answer `410` (hs3) is read as a revoke (`relay/client.ts`). Building the unlock on top of that bug would make every launch look like a failed unlock.
- A UI-only lock screen (a gate drawn by the page with no PC check): rejected, bypassable by reading the phone's storage.
- A PIN or password typed into Alma as a fallback: not requested; it is an option of Q3 only if the owner picks it.
- Changing the step-up of 026 BR-24 (opening and disarming): stays per action, with no window (Q6 confirms).
- Forcing a fingerprint specifically: WebAuthn lets the phone's system choose fingerprint, face or the screen-lock PIN or pattern; Alma cannot demand one of them (Q7).
- Per-device unlock settings, remote-side configuration of the unlock, a "remember this phone" option: not requested.
- Changing the 1-hour relay end-to-end session (027 BR-25): unaffected, it sits beneath the bearer session.

## 4. Users and stories
- **US-1** As the owner, I want the phone app to ask for my fingerprint every time I open it, so that someone holding my unlocked phone cannot use Alma.
- **US-2** As the owner, I want the check to be enforced by my PC, not only drawn on the phone, so that copying the phone's storage is not enough to get in.
- **US-3** As the owner, I want a failed or cancelled fingerprint to let me try again and never unpair my phone, so that a wet finger does not cost me a new QR scan.
- **US-4** As the owner, I want a paired phone to stay paired for 15 days, so that I do not scan a QR every few days.
- **US-5** As the owner, I want a clear message and a way back when my phone has no passkey or the passkey was deleted, so that I am not stuck.
- **US-6** As the maintainer, I want the unlock to work the same over Tailscale and over the relay, inside the one security layer, so that no transport gets a weaker path.

## 5. Acceptance criteria
Tests name the id: `it('AC-1.1 …')`. Phone text is cited by its key in the PWA's own dictionaries (`src/remote-client/i18n/`, §6.1). A criterion that depends on an open answer names it "(Qn)".

### The unlock gate (US-1, US-2, US-6)
- **AC-1.1** (US-1) Given a paired device with a passkey and no session in memory, when the phone app starts cold, then it shows `remote.pwa.unlock.title` and asks the phone's system for the passkey before it fetches any state, conversation, note, house or camera data.
- **AC-1.2** (US-2) Given a device that presents a valid device-key signature but no unlock assertion, a wrong one, or one made for another device, when it asks `/api/session` for a token, then the PC refuses and issues no token; no operation that needs a session answers it.
- **AC-1.3** (US-2) Given an unlock challenge, when its assertion is presented a second time, after the challenge lifetime (the 60 seconds of `CHALLENGE_MS`), with a signature counter that went backwards, or for a different device, then it is refused and the challenge is consumed (pass or fail, as the step-up does today).
- **AC-1.4** (US-2) Given an assertion whose authenticator data does not carry the user-verified flag, when the PC checks it, then it is refused: presence alone (a tap) does not unlock.
- **AC-1.5** (US-2) Given an unlocked session, when the phone's storage (IndexedDB, local storage, caches) is inspected, then no session token is found there; when the app is closed and opened again, AC-1.1 applies.
- **AC-1.6** (US-1) Given an unlocked session, when the app returns from the background after more than the time of Q2, then the token is dropped from memory and AC-1.1 applies; after less than that time, the app resumes with no prompt.
- **AC-1.7** (US-1) Given an unlocked session in the foreground, when the bearer session nears its hour, then it is renewed as decided in Q8 (silently by signing, or with a new unlock).
- **AC-1.8** (US-6) Given the same device, passkey and assertion presented over the Tailscale transport and over the relay, when the PC verifies them, then the verdict is the same: the verifying function takes no transport input (as 026 AC-3.2), and each transport checks the origin and `rpId` the device paired on.
- **AC-1.9** (US-1) Given the phone is opened by tapping a push notification (026 AC-11.1, 033), when it starts, then AC-1.1 applies before the approval or greeting is shown.
- **AC-1.10** (US-1) Given an unlocked session, when the person opens or disarms a sensitive thing, then the step-up of 026 AC-5.13 is still asked for that action (Q6).

### Failures (US-3, US-5)
- **AC-2.1** (US-3) Given the unlock prompt, when the person cancels it or the system reports a failed check, then the phone shows `remote.pwa.unlock.failed` with `remote.pwa.unlock.retry`, keeps its device key and pairing, and fetches nothing; retrying asks for a new challenge.
- **AC-2.2** (US-3) Given repeated failed unlocks, when they continue, then the PC applies what Q9 decides (today's 60 requests per minute per device, 026 BR-31, or a lockout) and audits them as denied failures, throttled (026 BR-30).
- **AC-2.3** (US-3) Given the PC is unreachable (asleep, Alma closed, transport down), when the app starts, then it shows `remote.pwa.pcUnreachable` and retries as today (026 AC-8.1) without opening the passkey prompt, since no challenge can be fetched.
- **AC-2.4** (US-5) Given a device the PC records with no passkey (none could be created at pairing, 026 AC-4.13), when it asks for a session, then the PC does what Q3 decides, and the phone shows `remote.pwa.unlock.noPasskey` with the way back that Q3 names.
- **AC-2.5** (US-5) Given a device whose passkey the phone can no longer find (deleted from the phone's password manager, phone reset, a new phone restored from backup), when the system reports no matching credential, then the phone shows `remote.pwa.unlock.lost` with the steps to pair again (Q3); it does not wipe the device key by itself.
- **AC-2.6** (US-3) Given an unlock refusal, when the phone handles it, then it is never treated as the key refusal of 026 AC-5.3: only a refusal of the device key wipes the phone (026 AC-8.5).

### Device lifetime (US-4)
- **AC-3.1** (US-4) Given the rule chosen in Q1, when a device has gone unused for exactly 15 days, then it still works; past 15 days it is refused as in 026 AC-5.3 and removed by the sweep (026 AC-6.9). With option (b) of Q1, "unused" reads "since pairing", and a device past 15 days from pairing is refused even if used yesterday.
- **AC-3.2** (US-4) Given the "always works" fix of §3 has merged, when the PC restarts or the relay session ends, then a paired phone within its lifetime is asked to unlock (AC-1.1) and is not asked to pair again. [manual] Checked with a paired Android phone across a PC restart, over each transport.

### Existing devices, platforms and records (US-5, US-6)
- **AC-4.1** (US-5) Given devices paired before this spec shipped, when the PC first runs this version, then each one follows Q5 (devices with a passkey start asking; devices without follow Q3).
- **AC-4.2** (US-1) [manual] On a real Android phone (Chrome, installed app) and a real iPhone (Safari, installed to the home screen), over Tailscale and over the relay: cold start asks for the fingerprint or face, cancel shows the retry, success opens the tabs, background past Q2 asks again, and the step-up of a lock still asks separately.
- **AC-4.3** (US-2) [manual] The same PR updates `docs/security/RISKS.md` (R-14: a stolen unlocked phone now needs the owner's biometric or screen lock), `CONTROLS.md` (the unlock row) and the ADR that amends ADR 0020; every key of §6.1 exists in both PWA dictionaries and their parity test passes.

## 6. Business rules
- **BR-1** (owner's request (b); amends 026 BR-24) The passkey registered at pairing is used for two things: unlocking the app (this spec) and the step-up of opening and disarming (026 BR-24, unchanged). It is the same credential; no second passkey is created.
- **BR-2** (owner's request (b), Constitution V) The unlock is enforced by the PC: a session token is issued only after the PC verified a fresh unlock assertion with the user-verified flag, bound to that device. A gate drawn only by the phone does not count.
- **BR-3** (amends 026 BR-23) The phone keeps the session token in memory only. 026 BR-32 ("the phone keeps only its key and the app shell") is thereby stricter, not looser.
- **BR-4** (026 BR-1, BR-14; 027 BR-1, BR-8) The unlock is part of the one remote channel and the same on every transport; reaching the PC over any transport still grants nothing without it.
- **BR-5** (026 BR-22) A failed, cancelled or impossible unlock never wipes the phone: only the PC's refusal of the device key does.
- **BR-6** (026 BR-30) Unlock failures are audited as denied, throttled, with `detail.deviceId` and no proof material; whether a successful unlock is audited is Q10.
- **BR-7** (026 BR-15) Unlock challenges and assertions never appear in logs, audit entries, error messages, fixtures or prompts.
- **BR-8** (026 BR-17, BR-20) Phone UI work loads the `console-ui` and `umbra-ui` skills at plan and implement time and the plan names the existing PWA components and tokens it uses (the PWA already has `primary` and `ghost` buttons and `pwa-note` / `pwa-error` text); this spec invents none. Text by key (§6.1).
- Every other rule of this feature is open: §8.

### 6.1 UI text keys (PWA dictionaries)
Initial wording; the dictionaries are the source once implemented.

| Key | es (rioplatense) | en (US) |
|---|---|---|
| `remote.pwa.unlock.title` | Desbloqueá Alma | Unlock Alma |
| `remote.pwa.unlock.button` | Desbloquear | Unlock |
| `remote.pwa.unlock.failed` | No se pudo comprobar que sos vos. | Alma could not confirm it is you. |
| `remote.pwa.unlock.retry` | Probar de nuevo | Try again |
| `remote.pwa.unlock.noPasskey` | Este celular no tiene passkey para Alma. (texto final según Q3) | This phone has no passkey for Alma. (final text per Q3) |
| `remote.pwa.unlock.lost` | No se encontró la passkey de Alma en este celular. Olvidá esta PC en Ajustes y emparejalo de nuevo. | Alma's passkey was not found on this phone. Forget this PC in Settings and pair again. |

## 7. Constraints and risks
- **Layers touched:** `shared/remote` (route schema for the unlock challenge, the session body gaining an assertion, the pure verify-and-decide function); `coordinator/channels/remote` (session issuance, a challenge flow modelled on `StepUpFlow`); `remote-client` (unlock screen, in-memory token, background timer, `ensureToken` in `usePwa.ts`). No `main`, no `renderer` unless Q3 or Q5 adds a device badge in the «Acceso remoto» tab. The 026 route snapshot test (AC-3.6) changes.
- **Security / privacy:** no new tool and no `ToolRisk` (026 BR-11 still holds). No new secret, no new third party, no new stored personal data on the PC (the passkey public key already exists). Biometric data never leaves the phone's authenticator: Alma sees only a signed assertion. R-14 and `CONTROLS.md` change in the same PR; ADR needed because it reverses ADR 0020's "passkey for step-up only".
- **Facts the plan must verify before implementation:**
  - The passkey was created without `residentKey` and the phone does not keep the credential id; the step-up calls `navigator.credentials.get` with no `allowCredentials`. Whether every target phone finds a non-discoverable credential that way is unverified; the likely remedy is for the PC to return the credential id (it is inside the attestation it stored) with the challenge. Plan decision, not a rule.
  - The step-up verifier builds the expected origin from the PC's `hostName` state (`https://<hostName>`); over the relay the origin is `https://<routing id>.<relay domain>` (027). Which value the verifier gets per transport must be checked, or relay-paired phones will fail every unlock.
  - iOS: WebAuthn in an installed home-screen app, and iOS evicting the storage of a home-screen app not opened for a while (026 known limit), which would look like AC-2.5.
  - `visibilitychange` timing on Android and iOS for the background rule (Q2).
- **Precondition:** the "always works" `/fix` (§3 Out) merges first.
- **Performance / platform:** one extra round trip and one system prompt per open; the 60-per-minute limit (026 BR-31) is not changed by this spec unless Q9 says so.

### 7.1 Existing rules this spec amends (made when the plan lands, not in this draft)

| Spec | Rule | What changes |
|---|---|---|
| 026 | BR-24, AC-4.13, AC-5.21 | the passkey also unlocks the app (BR-1); a phone without a passkey follows Q3 instead of "still pairs, cannot open or disarm" only |
| 026 | BR-22, AC-6.8 | a session is issued after signature **and** unlock assertion; renewal per Q8 |
| 026 | BR-23 | the session mechanism of the ADR gains the unlock step; the token is memory-only (BR-3) |
| 026 | BR-22, AC-6.7, AC-6.9 | only if Q1 picks (b) or (c): the 15-day clock counts from pairing or gains a cap |
| 026 | BR-32 | confirmed and narrowed: no session token in storage |
| 026 | AC-3.6 | the route snapshot gains the unlock challenge |
| 027 | BR-12, AC-3.10 | read with this: the bearer session above the end-to-end session now needs the unlock; the end-to-end session itself is unchanged |
| 028 | BR-28 | confirmed unchanged: no per-read step-up; the unlock gates the session, not each read |
| 022 | BR-12 | owner-only access gains "and a PC-verified passkey unlock on every app open"; the stolen-phone note of its 028 amendment is narrowed |
| ADR 0020 | "passkey for step-up only" | superseded in part by a new ADR |

## 8. Open Questions
Unchecked items block `ready`. Each carries the planner's recommendation; the owner answers.

- [ ] Q1 **Device lifetime.** Today: 15 days without use, renewed by every authenticated call (026 AC-6.7). Options: (a) keep it sliding (no change; the "does not last" the owner sees is the bug of §3 Out); (b) 15 days from pairing, then scan a new QR whatever the use; (c) sliding 15 days idle plus an absolute cap from pairing (for example 90 days). **Recommended: (a)**, since with an unlock on every open a forced re-scan adds friction and little security.
- [ ] Q2 **When to ask again after the background.** Cold start always asks. After the app was in the background for: (a) any time (every return asks); (b) 1 minute; (c) 5 minutes; (d) 15 minutes; (e) never, only cold starts. **Recommended: (c) 5 minutes.**
- [ ] Q3 **A device with no usable passkey** (the phone could not create one at pairing, or it was later deleted). Options: (a) no session at all: the phone must forget the PC and pair again with a passkey, and a phone that cannot make one cannot use remote access; (b) it keeps working with the device key alone, with a visible warning on the phone and a badge in the PC's device list; (c) a PIN set at pairing as a fallback (new secret to store and rate-limit). **Recommended: (a)**, because (b) leaves exactly the hole the owner wants closed and (c) adds a weaker second path.
- [ ] Q4 **Switch or always.** (a) The unlock is always on, no setting; (b) a switch in the «Acceso remoto» tab, on by default, whose turning off widens access and therefore needs a native confirmation (026 BR-29). **Recommended: (a)**, the owner asked for "every time".
- [ ] Q5 **Phones already paired when this ships.** (a) A device with a recorded passkey starts asking at its next open; a device without one follows Q3; (b) every device must pair again. **Recommended: (a).**
- [ ] Q6 **Does an unlock replace the step-up?** (a) No: opening or disarming still asks the passkey for that action (026 BR-24 unchanged); (b) an unlock within the last N minutes counts as the step-up. **Recommended: (a)**, the step-up binds the assertion to one thing and one action.
- [ ] Q7 **What counts as "fingerprint".** WebAuthn user verification lets the phone use fingerprint, face, or the screen-lock PIN or pattern, and Alma cannot tell which or require one. (a) Accept whatever the phone's system accepts as user verification; (b) do not ship the unlock if biometrics cannot be forced. **Recommended: (a)**; the copy must not promise "fingerprint only".
- [ ] Q8 **Renewal while the app stays open.** (a) The hourly renewal stays silent (device-key signature) while the app is in the foreground; the Q2 timeout and a cold start are what bring the prompt back; (b) every renewal needs a new unlock (a prompt at least hourly during long use). **Recommended: (a).**
- [ ] Q9 **Failed unlocks.** The phone's system already limits biometric retries. (a) No extra PC rule beyond 60 requests per minute per device and the throttled audit; (b) after N failed assertions in a row, the device is refused for M minutes; (c) after N failures the device is revoked. **Recommended: (a).**
- [ ] Q10 **Audit of a successful unlock.** Session openings are not audited today (`/api/session` audit `none`). (a) Keep it so: only failures are audited; (b) audit each successful unlock (one `remote` entry per app open) so the remote-activity list shows when the phone was opened. **Recommended: (b)**, it answers "when was my phone used".
