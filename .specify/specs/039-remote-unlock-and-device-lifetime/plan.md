# 039 — Plan

<!-- Written 2026-12-02, after the owner answered Q1 to Q10. Contracts and signatures only. Skills loaded for the phone and renderer parts: `console-ui` and `umbra-ui`. -->

## 1. Approach
One challenge, two proofs. The phone already asks `/api/session/challenge` for a nonce and signs it with the device key. The same nonce becomes the WebAuthn challenge: the phone asks the system for a passkey assertion over it and sends both to `/api/session`. The PC verifies the device signature first (a bad key keeps today's 401), then the assertion with the step-up's `verifyAssertion`, and only then issues the token. A silent renewal (Q8) is the same call with no assertion but with the current token in the body: the PC accepts it only if that token is live for the same device (BR-15), so a copy of the phone's storage, which holds no token, can never renew. A device the PC records without a passkey is issued on the signature alone (Q3, option b). The decision is one pure function in `shared/remote`; the flow that verifies and the handler that issues are thin shells around it. No new route: the route table stays byte-identical (026 AC-3.6), only two bodies change.

Rejected: (1) new `/api/unlock*` routes (a bigger change to the closed route table and the protected `api.ts`/`channel.ts` for no gain); (2) a UI-only lock (bypassable from storage, spec §3); (3) keeping the token in storage sealed with a key (the key would sit beside it); (4) a new refusal code for "unlock failed" (it would edit the protected `Refusal` union and `REFUSAL_STATUS`): the existing `invalid` (400) is used, which an earlier phone shell reads as "not ok" and never as a revoke (AC-2.6), and which the pipeline does not audit by itself (the handler audits with the device id, BR-6). ADR 0025 records the reversal of ADR 0020's "passkey for step-up only" and "no fallback for phones without a passkey".

## 2. Layers touched
**P** = in `tests/support/remote-protected.json` today. **P+** = new file inside the security layer that the manifest should list (owner's call, T34). **U** = unprotected.

| Layer | Files (new **N** / changed **C**) | Why it lives there |
|---|---|---|
| shared | `src/shared/remote/unlock.ts` **N, P+**: `decideSession` (pure), the unlock/renewal body types | the verdict has no transport input (AC-1.8), used by the coordinator and tested alone |
| shared | `src/shared/remote/api.ts` **C, P**: `sessionBody` gains optional `assertion` and `renew`; the challenge reply type | the one place the narrow API's bodies are declared |
| shared | `src/shared/types.ts` **C, U**: `DeviceView.hasPasskey` | the device list row |
| shared | `src/shared/i18n/es/remote.ts`, `src/shared/i18n/en/remote.ts` **C, U**: `remote.devices.noPasskey` | PC text goes through the shared dictionaries |
| coordinator | `src/coordinator/channels/remote/unlock.ts` **N, P+**: `UnlockFlow` (verifies one assertion, updates the passkey counter) | modelled on `StepUpFlow`, inside the one security layer |
| coordinator | `src/coordinator/channels/remote/session.ts` **C, P**: `SessionStore.isLive(token, deviceId)` | the renewal proof (BR-15); nothing else changes |
| coordinator | `src/coordinator/channels/remote/channel.ts` **C, P**: `sessionChallenge` (reply gains the passkey), `session` (calls `decideSession`, audits, counts the device's 60 a minute), the origin the unlock verifies against, wiring of `UnlockFlow` | the pipeline owns audit and limits |
| coordinator | `src/coordinator/channels/remote/store.ts` **C, P**: `deviceViews` fills `hasPasskey` | the one place that builds device rows |
| coordinator | `src/coordinator/channels/remote/pairing-flow.ts` **C, P, conditional**, and `stepup.ts` **C, U, conditional**: take the verifying origin from the same provider as the unlock | only if T3 proves they check against the wrong origin on a transport with another address; otherwise untouched |
| coordinator | `src/coordinator/index.ts`, `src/main/index.ts`, `src/main/messages.ts` **C, U** only where typecheck shows a `DeviceView` is built without the new field | none expected |
| main | none | |
| renderer | `src/renderer/src/remote/DevicesCard.tsx` **C, U**: one `<span className="badge warn">` | reuses `.badge` and `.badge.warn` (as `remote-dormant` reuses `.badge`); no new class, color or token |
| remote-client (phone) | `lib/memory-session.ts` **N**, `lib/lock.ts` **N**, `lib/unlock.ts` **N**, `lib/browser-assert.ts` **N** (the `navigator.credentials.get` wrapper moved out of `Home.tsx`, now with `allowCredentials`), `lib/session.ts` **C**, `lib/stepup.ts` **C** (getter takes an optional credential id), `lib/storage.ts` **C** (no session in `PwaStorage`), `idb.ts` **C** (deletes the legacy `session` key), `usePwa.ts` **C**, `App.tsx` **C**, `screens/Unlock.tsx` **N**, `screens/Home.tsx` **C** (uses the moved wrapper), `i18n/es.ts`, `i18n/en.ts` **C** | phone-only; `remote-client` imports `shared` and nothing sideways |

**Protected files that change (exactly):** `src/shared/remote/api.ts`, `src/coordinator/channels/remote/channel.ts`, `src/coordinator/channels/remote/session.ts`, `src/coordinator/channels/remote/store.ts`; and `src/coordinator/channels/remote/pairing-flow.ts` only if T3 says so. **Protected files that do not change:** `webauthn.ts` (the user-verified flag and the counter rule are already enforced by `verifyAssertion`), `audit.ts` (`ROUTE_OPS` already maps `/api/session` to `remote.session`), `transport.ts`, `authorize.ts`, `limits.ts`, `devices-admin.ts`, `tailscale*.ts` and every other file in the manifest. The manifest has no `stepup.ts`; it is edited only conditionally, and T34 asks the owner whether to pin it with the two new files.

Edit rules for every protected file (spec 031 T-notes, enforced by `tests/remote-relay-contract.test.ts` and `tests/verify-027-optin-unchanged-channel.test.ts`): the words "relay", "routing id" and "shell manifest" must not appear in any added or removed line, not even a comment; no branch on a transport id. The origin provider is therefore named neutrally (`liveOrigin`).

Until the human task T34 recomputes the hashes, `tests/remote-relay-contract.test.ts` › "the security layer is byte-identical to the manifest" and `tests/verify-031-gates.test.ts` › AC-9.4 are EXPECTED red after any protected edit; they are the only red allowed. Do not touch `tests/support/remote-protected.json` before T34.

No new arrow breaks `docs/architecture.md`: `shared` stays a leaf; the coordinator and the phone import `shared/remote/unlock.ts`; the renderer reads `DeviceView` only.

## 3. Contracts
Signatures only.

```ts
// shared/remote/api.ts (P) — the challenge reply is a type here; the route body of `/api/session/challenge` is unchanged
export const unlockAssertion = z.object({ authenticatorData: z.string(), clientDataJSON: z.string(), signature: z.string() }).strict()
export const sessionBody = z.object({
  deviceId: z.string(),
  signature: z.string(),
  assertion: unlockAssertion.optional(),            // the passkey proof, absent for a silent renewal or a device with no passkey
  renew: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).optional() // the live session being renewed
}).strict()
export interface SessionChallengeReply { nonce: string; passkey: { credentialId: string } | null }

// shared/remote/unlock.ts (P+) — pure, no I/O, no transport
export type SessionProof = {
  keySignature: 'valid' | 'invalid'
  deviceHasPasskey: boolean            // the PC's record only (BR-12)
  assertion: 'absent' | 'valid' | 'invalid'
  renewal: 'absent' | 'live' | 'not-live'
}
export type SessionVerdict =
  | { issue: true; via: 'assertion' | 'renewal' | 'device-key' }
  | { issue: false; reason: 'key' | 'unlock' }   // 'key' answers 401 as today; 'unlock' answers `invalid` (400)
export function decideSession(proof: SessionProof): SessionVerdict

// coordinator/channels/remote/unlock.ts (P+)
export interface UnlockDeps { store: DeviceStore; liveOrigin(): { origin: string; rpId: string } | null }
export class UnlockFlow {
  constructor(deps: UnlockDeps)
  /** One attempt: the nonce was already consumed by `SessionStore.attempt`; verifies with `verifyAssertion` and stores the new counter on success. */
  verify(deviceId: string, nonce: Uint8Array, assertion: z.infer<typeof unlockAssertion>): Promise<'valid' | 'invalid'>
}

// coordinator/channels/remote/session.ts (P)
//   SessionStore.isLive(token: string, deviceId: string): boolean   // true only for an unexpired token of that device

// shared/types.ts: DeviceView { …; hasPasskey: boolean }
```

HTTP behavior of `/api/session` (answers, in this order): unknown or expired device, no pending nonce, bad base64, or a key signature that does not verify: `unknown-device` 401, as today (the phone wipes, 026 AC-5.3). A valid key and `decideSession` says `unlock`: `invalid` 400 (never wipes, AC-2.6). Issued: 200 with the token as today. Every attempt consumes the nonce (AC-1.3). Every `/api/session` call takes one of the device's 60 a minute (BR-6, AC-2.2); over the budget: `rate-limited` 429. Audit by the handler through `auditRemote` with `ROUTE_OPS['/api/session']`: `denied` (throttled) with the device id for a failed unlock, `ok` with the device id for an issued token whose `via` is `assertion` or `device-key`, nothing for `renewal` (AC-1.11); an unknown device is audited `denied` with no id.

Phone (`remote-client/lib`):

```ts
// memory-session.ts — module memory only, never serialized
export interface SessionHolder { get(now: number): { token: string; expiresAt: number } | null; set(s: { token: string; expiresAt: number }): void; clear(): void }
export function createSessionHolder(): SessionHolder

// lock.ts — pure
export const UNLOCK_AFTER_BACKGROUND_MS = 300_000
export function shouldRelock(input: { hiddenAt: number | null; now: number }): boolean   // strictly more than 5 minutes (AC-1.6)

// session.ts (changed): one challenge call, then what the reply says
export type AcquireOutcome =
  | { ok: true; session: { token: string; expiresAt: number }; passkey: boolean }   // passkey=false drives the warning (AC-2.4)
  | { ok: false; reason: 'needs-unlock' | 'unlock-failed' | 'refused' | 'network' | 'rate-limited'; credentialId?: string }
export function acquireSession(deps: { fetch: FetchLike; deviceId: string; sign(b: Uint8Array): Promise<Uint8Array>; now(): number;
  live: { token: string } | null;                       // the in-memory session, for a silent renewal
  assert?: (nonce: Uint8Array, credentialId: string) => Promise<EncodedStepUpAssertion | null> // supplied only by an unlock the person started
}): Promise<AcquireOutcome>

// unlock.ts — the phone-side orchestration, DOM-free
export type UnlockOutcome = AcquireOutcome | { ok: false; reason: 'cancelled' | 'lost' }
export function unlockWithPasskey(deps: { acquire: typeof acquireSession; … }): Promise<UnlockOutcome>

// stepup.ts (changed): AssertionGetter.get(challenge: Uint8Array, rpId: string, credentialId?: string)
```

`PwaStatus` gains `'locked'`; `Pwa` gains `unlock(): Promise<UnlockOutcome>` and `passkey: boolean | null`. The phone's `PwaStorage` loses `loadSession`/`saveSession`; `StoredSession` moves to `memory-session.ts`.

## 4. Data and persistence
- PC: nothing new is stored. The device record already holds `passkey { credentialId, publicKey, counter }` and `lastSeen`; a successful unlock updates `counter` (as the step-up does) and `lastSeen` (through `store.touch`, which keeps the sliding 15 days, Q1). Session tokens and challenges stay memory-only.
- Phone: no session anywhere in storage (BR-3). `idb.ts` deletes the `session` key from the `kv` store the first time the new version runs (AC-1.5); `DB_VERSION` stays 1. The device key, the PC key and the app shell are untouched.
- Devices already paired (Q5, AC-4.1): no migration. A device with a recorded passkey is asked at its next open; one without is let in with the warning.

## 5. Dependency injection
- `UnlockFlow` receives the `DeviceStore` and `liveOrigin()` (the channel passes the origin of the address it started on; neutral naming). Tests fake both, plus the existing fakes for time and randomness; assertions come from `tests/support/webauthn-fake.ts` (`fakeAssertion`).
- `acquireSession` receives `fetch`, `sign`, `now`, the live session and the `assert` function; nothing reaches for `navigator` or a singleton. The thin `browser-assert.ts` wrapper (UI glue) is the only place that calls `navigator.credentials.get`.
- The hook keeps `hiddenAt` in a ref and the holder in a module-level closure; both are memory only.

## 6. Test strategy
Test titles carry the AC id. Files: **A** `tests/remote-unlock.test.ts` (new: the pure decision, `UnlockFlow`, and the channel through the harness), **B** `tests/remote-client-unlock.test.ts` (new: phone libs), **C** `tests/remote-client.test.ts` (updated for the storage change), **D** `tests/remote-i18n.test.ts`, **E** `tests/remote-view.test.ts`, **F** `tests/remote-relay-contract.test.ts` and `tests/remote-attach-manifest.test.ts` (manifest, human task), **G** `tests/remote-audit.test.ts`, **H** `tests/remote-channel.test.ts` (existing session tests, adjusted).

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | B → `AC-1.1 a device with a passkey and no live session gets needs-unlock and nothing else is fetched` | only `/api/session/challenge` is called; the prompt wrapper is not called by `acquireSession` itself; `[manual]` part in AC-4.2 |
| AC-1.2 | A → `AC-1.2 a valid key with no assertion, a wrong one or another device's gets no token` ; `decideSession` table | assertion made for another device; a stored token with no assertion; a thief with the key but no token |
| AC-1.3 | A → `AC-1.3 the assertion cannot be replayed, late, with a lower counter or for another device` | replay, 61 s, counter back, wrong device; challenge consumed in every case |
| AC-1.4 | A → `AC-1.4 an assertion without the user-verified flag is refused` | flags `UP` only |
| AC-1.5 | B → `AC-1.5 no session reaches storage and the legacy session key is deleted` ; C updated | memory storage double records every write; stale token present before start |
| AC-1.6 | B → `AC-1.6 relock only after strictly more than five minutes in the background` | 300 000 ms exactly, 300 001, `hiddenAt` null, clock going backwards |
| AC-1.7 | A → `AC-1.7 a renewal with the live token issues silently; with a dead or other device's token it is refused` ; B → `AC-1.7 a lapsed session asks the unlock and wipes nothing` | expired token, PC restart (empty store), token of another device, renewal with no signature |
| AC-1.8 | A → `AC-1.8 the verdict is the same for a Tailscale-form and a relay-form address` | decision and flow take no transport input; origin mismatch refused; T3 characterization |
| AC-1.9 | B → `AC-1.9 a cold start with a passkey is locked before any data` (the same pure start step as AC-1.1) | |
| AC-1.10 | existing `tests/remote-home.test.ts` › the step-up tests stay green; A → `AC-1.10 an unlocked session still needs the step-up assertion for an opening` | a session issued by unlock does not carry step-up |
| AC-1.11 | G → `AC-1.11 a successful unlock is audited with the device id and no proof; a renewal is not` | no challenge, assertion or token in the entry (BR-7) |
| AC-2.1 | B → `AC-2.1 a cancelled or failed prompt keeps the device and fetches nothing; retry asks a new challenge` | cancel, system error, second retry |
| AC-2.2 | A → `AC-2.2 failed unlocks are denied, throttled and counted in the 60 a minute, with no lockout` | 61st call is 429; after the budget returns, a valid unlock still works (no lockout) |
| AC-2.3 | B → `AC-2.3 an unreachable PC never opens the prompt` | challenge fetch throws |
| AC-2.4 | A → `AC-2.4 a device recorded without a passkey is issued on the signature alone` ; B → `AC-2.4 the reply with passkey null yields passkey=false for the warning` ; step-up for it stays refused (existing `tests/remote-home.test.ts` AC-5.21) | bad signature still 401 |
| AC-2.5 | B → `AC-2.5 a missing credential shows lost and wipes nothing` ; A → `AC-2.5 the PC does not lower the requirement for a device with a passkey` (BR-12) | phone sends no assertion claiming none; the platform cannot tell lost from cancelled (plan §8) |
| AC-2.6 | A → `AC-2.6 an unlock refusal is 400 and a key refusal is 401` ; B → `AC-2.6 only 401 wipes` ; A → `AC-2.6 an old-shell request is refused without a 401` | old shell body `{deviceId, signature}` for a device with a passkey |
| AC-2.7 | E → `AC-2.7 deviceViews marks a device without a passkey` ; D → key parity | `hasPasskey` false/true; renderer glue is `[manual]` with AC-4.2 walk |
| AC-3.1 | H → `AC-3.1 a device unused exactly 15 days works, 15 days and a millisecond is refused; an unlock renews` | boundary, sweep removes it |
| AC-3.2 | `[manual]` | Android phone across a PC restart, each transport |
| AC-4.1 | A → `AC-4.1 devices recorded before this version keep their records and follow the passkey rule` | record with and without passkey, no migration step |
| AC-4.2 | `[manual]` | the walk in the spec plus the §8 questions |
| AC-4.3 | `[manual]`; D → every key of §6.1 in both dictionaries | |

Pure logic stays in `shared/remote/unlock.ts` and `remote-client/lib/*`; the screens and the hook are glue (typecheck, lint, the manual walk).

## 7. Security and privacy impact
- No new tool, no `ToolRisk`. No new secret or third party; no new stored personal data. The assertion and the challenge never reach logs, audit, errors or fixtures (BR-7): the audit entry carries only the device id.
- Attack surface: the two bodies of the session routes. The PC verifies the key first, so the assertion verifier is never an oracle for someone without the device key. The challenge reply tells anyone who knows a device id whether it has a passkey and its credential id (public by design in WebAuthn). The 60 a minute budget keyed by a device id lets someone who knows that id spend the owner's budget (a nuisance, not an access); the id is not shown on the wire outside TLS.
- A copy of the phone's storage now yields the device key but no session: it cannot unlock (needs the passkey), cannot renew (needs a live token), and a device with no passkey is the documented exception (Q3, with the warning and badge).
- Docs in the same PR (T31, T32): `docs/security/RISKS.md` (R-14), `CONTROLS.md` (unlock row; the "passkey for step-up only" line), `PRIVACY.md` only if it describes the session token location; ADR 0025 (amends ADR 0020 lines on "step-up only" and "no fallback"); `docs/context.md` already holds the **Unlock** term.
- The protected files change (§2); the owner reviews the diff and recomputes the manifest (T33, T34).

## 8. Rollout and facts to verify
- No flag, no setting (BR-9). It ships with the phone app shell, which the PC serves. A phone still on the old shell after the PC updated gets a 400 from `/api/session` (it has no assertion to send), reads it as "not ok", and shows `pcUnreachable` without wiping, until the shell updates on its next load (AC-2.6). The always-works fix must merge first.
- First run on a phone with a passkey: the unlock screen; without one: straight in, with the warning note.
- Verify before the rest is trusted (spec §7), each a task: (1) T2 returns the credential id and T30 checks on real phones that the credential is found with `allowCredentials`; (2) T3 which origin the verifiers use per address form, and whether pairing and step-up need the same provider; (3) T30 on real phones: iOS accepting the prompt on opening with no tap (if not, the screen waits for the tap on `remote.pwa.unlock.button`, which changes AC-1.1's "asks" to "asks on the tap": back to the spec), cancel versus missing credential, `visibilitychange` timing, eviction of iOS storage.
- UI components and tokens (BR-8): `Unlock.tsx` uses the existing `PwaHeader`, `StateMessage` (icon `KeyRound`, already used for `remote.pwa.revoked`), `button.primary` under `.pwa`, `.pwa-state`, `.pwa-spinner` and `.pwa-note` / `.pwa-error`; the warning is a `.pwa-note` paragraph with `role="status"` at the top of the open app. The renderer badge is `.badge.warn`. No new color, spacing or component; if the warning's look proves insufficient, it is extended explicitly in `pwa.css` from the existing tokens, not invented here. Touch targets stay at the 44 px minimum the PWA buttons already have.
