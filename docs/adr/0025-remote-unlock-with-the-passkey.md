---
status: proposed
---

# The phone app unlocks with the passkey on every open, enforced by the PC, with the session token in memory only

Spec [039](../../.specify/specs/039-remote-unlock-and-device-lifetime/spec.md) makes the passkey registered at pairing do a second job: every cold start of the phone app, and every return from the background after more than 5 minutes, asks for it, and the PC issues a session token only after verifying a fresh assertion with the user-verified flag. This amends [ADR 0020](0020-remote-access-one-security-layer-transport-strategy.md), which said "passkey for step-up only" and listed "a fallback for phones without a passkey" as not chosen.

Status is `proposed` (2026-12-02): decided by the owner and planned, not built. It becomes `accepted` when the code lands (039 T32).

## Why

- A paired phone that is unlocked and in someone else's hand opened Alma with no further check. A lock drawn only by the page can be skipped by reading the phone's storage, so the PC must be the one that checks.
- The session token no longer sits in IndexedDB: it lives in the app's memory, so a copy of the phone's storage yields the device key but no session, and the silent hourly renewal is accepted only while the session it renews is still live on the PC.
- Alma cannot demand a fingerprint: WebAuthn user verification lets the phone use fingerprint, face or the screen lock. The owner accepted that (039 Q7).

## Considered options

- A UI-only lock screen: rejected, bypassable from storage.
- A PIN typed into Alma as the fallback for phones without a passkey: rejected by the owner (039 Q3).
- Refusing phones that have no passkey: rejected by the owner (039 Q3, option b): a device the PC records without a passkey keeps working with its device key alone, with a warning on the phone and a badge in the PC's device list. It still cannot open or disarm (the step-up has no fallback).
- A setting to turn the unlock off: rejected by the owner (039 Q4).
- An unlock that replaces the step-up for a few minutes: rejected (039 Q6); the step-up still binds one assertion to one thing and one action.
- New `/api/unlock` routes: rejected in the plan; the existing session challenge carries the passkey information and `/api/session` takes the assertion, so the closed route table does not change.

## Consequences

- Hard to reverse: sessions in memory only, and the PC refusing a device with a passkey that presents no assertion, change what every phone does on every open.
- The PC decides whether a device must unlock from its own record of the passkey (039 BR-12). A phone that lost its passkey stays refused until it is removed on the PC and paired again, because the PC cannot tell it from a copy of its storage.
- A phone with no passkey is the documented hole: anyone with a copy of its storage can open a session. The warning and the badge make it visible; the way out is to pair it again.
- The 027 security layer's protected files change (`api.ts`, `channel.ts`, `session.ts`, `store.ts`, and `pairing-flow.ts` if the verifying origin needs fixing); the manifest is recomputed by a human (039 T33, T34).
- `docs/security/RISKS.md` (R-14) and `CONTROLS.md` change in the same PR.
- Revisit by: a second factor that is not a passkey (a PIN) if phones without a passkey turn out to be common.
