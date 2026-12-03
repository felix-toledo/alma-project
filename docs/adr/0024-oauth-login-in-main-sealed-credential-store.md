---
status: accepted
---

# OAuth logins run through `main` and live in a separate sealed credential store

Remote MCP servers that need an account (spec 051), and later Google calendars (specs 050 and 053), are signed in with an authorization-code login with PKCE in the system browser and a loopback redirect on `127.0.0.1`. The login plumbing is split by what each layer may touch: `main` owns the loopback listener, the call to the system browser and the **credential store** (`<userData>/oauth-credentials.json`, one sealed slot per `kind:name@origin`); the coordinator owns the protocol (the SDK's `OAuthClientProvider` for MCP) and asks `main` through host requests (`oauth.listen`, `oauth.authorize`, `oauth.cancel`, `credential.get`, `credential.set`, `credential.delete`). Pure rules (callback validation, URL guard, failure classification, slot keys) live in `shared` so both layers and the tests use one copy. Nothing here is MCP-specific on the `main` side, so the Google stage reuses it.

## Why

- Constitution V and ADR 0013: secrets only sealed with `safeStorage`, which only `main` can call; `electron`'s `shell` and a local `http` listener also belong to `main` (layer rules, Constitution IV).
- Owner's answer to 051 Q4 (2026-12-02): a separate store, not `settings.json`.
- A token refresh happens often and must not rewrite settings, push them to the coordinator or reconnect the server (051 BR-5): the server entry that `sync` compares must not contain credentials.

## Considered options

- Sealed fields inside `settings.json`: simpler, but every refresh would rewrite settings and push them to the coordinator, and credentials would sit in the same object the window receives (masking mistakes become leaks).
- Windows Credential Manager: a new dependency (a native module), a second secret mechanism next to `safeStorage`, no gain in protection (both are bound to the Windows user). Would need its own ADR.
- Running the listener in the coordinator: the coordinator cannot import `electron` to open the browser, and a second process holding a listening socket widens the surface; rejected.

## Consequences

- One new file in the user data folder and one new category of stored secrets: `docs/security/CONTROLS.md`, `RISKS.md`, `PRIVACY.md` and `docs/references/data.md` change in the same PR (051 AC-10.1).
- With no secure storage the store lives in memory only; the person logs in again after a restart (051 AC-3.11).
- The credentials pass through the coordinator process in memory (it needs the access token to call the server); they never reach the window, the model, the logs or the audit trail.
- Accepted (2026-12-03): 051's login slice landed (credential store, loopback listener, login, refresh and logout). The host requests also include `credential.deleteWhere`.
