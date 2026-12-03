# 041 — Tasks

<!--
One task = one failing test, then the minimum code. `implementer` takes one at a time, top to bottom.
Check a box only when the named test passes and `pnpm run check:fast` is green.
Start T8 onward only after spec 052 slice 1 is built (`settings.apply`, `settings-policy.ts`, `ToolContext.mcp`). T1 to T7 need nothing from 052.
Dictionary keys (es and en together) are added by the task that first uses them.
-->

## Slice 1 — the pure core and the forced-ask step

- [x] **T1** (AC-5.5, BR-8) Test `tests/settings-policy.test.ts` › `AC-5.5 every section of Settings is classified` fails (a `Settings` key that is neither in the registry nor in the exclusions) → `src/shared/settings-registry.ts` with the exclusions of Q2 and Q3
- [x] **T2** (AC-3.1, AC-3.2) Test `AC-3.1 stdio and always-allow owe the native dialog` and `AC-3.2 each Q5 change is sensitive and owes a dialog` fail, one case per reason, plus removing from `alwaysAllowTools` and leaving `always-allow` as ordinary → `sensitiveReasons` and the new `confirmationsOwed` kinds in `src/shared/settings-policy.ts`
- [x] **T3** (AC-2.11) Test `AC-2.11 a mixed change is sensitive as a whole` fails → keep it a property of the whole merged result in `sensitiveReasons`
- [x] **T4** (AC-2.10, AC-2.8, AC-2.9, AC-2.12) Tests in `tests/agent.test.ts`: `AC-2.10 a sensitive change always asks with no Siempre permitir` (in `always-allow`, in auto-review with the reviewer not called, with a rule and with the agent's auto-approve present), `AC-2.8`, `AC-2.9`, `AC-2.12` fail against a fake tool that sets `alwaysAsk` → `AuthorizationRequest.alwaysAsk`, the new step in `authorize` after the `blocked` check, `ToolDefinition.alwaysAsk` and its pass-through in `agent.ts`; amend 004 BR-1 in the docs task
- [x] **T5** (AC-2.4, AC-2.5, AC-2.13, AC-3.4, AC-3.5) Tests `tests/settings-change.test.ts` › `AC-2.4 one field keeps the rest of its section` (every section), `AC-2.5 an invalid change applies nothing and names the setting`, `AC-2.13 adding an MCP server is refused, editing and removing are accepted`, `AC-3.4 remote access is refused`, `AC-3.5 an unpinned npx edit is refused` fail → `SettingsChangeInput`, `changeIssues`, `applyChanges` in `src/shared/settings-change.ts` (registry entries section by section, adding each section's entries in the test that first covers it)
- [x] **T6** (AC-2.1, AC-5.1) Tests `AC-2.1 the card lists each change old to new by label` (shared half: `changeView`) and `AC-5.1 inverseOf restores the old values` fail → `changeView`, `inverseOf`
- [x] **T7** (AC-5.4, AC-5.7) Tests `AC-5.4 interface preferences map to the window patch` (sounds, music, volume steps of 5, motion; 33, 105 and -5 refused) and `AC-5.7 there is no theme setting` fail → `UiPrefsPatchSchema` and the `ui.*` registry entries

## Slice 2 — the read tool

- [x] **T8** (AC-1.1, AC-1.2) Tests `tests/settings-tools.test.ts` › `AC-1.1 get_settings returns the public view without excluded sections` and `AC-1.2 a planted secret appears nowhere` fail → `get_settings` in `src/coordinator/tools/settings.ts`, `offersGetSettings` wired in `appTools`; the result says the interface preferences are not included

## Slice 3 — the change tool for plain values

- [x] **T9** (AC-5.2, AC-5.3) Test `AC-5.2 the change tool is not offered outside the desktop` and `AC-5.3 not offered to a company agent or a subagent; read tool still is` fail → `offersSettingsTools`
- [x] **T10** (AC-2.1, AC-2.2, AC-2.3, AC-2.7, AC-3.3) Tests `AC-2.1 …` (tool half), `AC-2.2 an allowed change is applied and listed by name`, `AC-2.7 audits key names and approvalMode, never a secret`, `AC-3.3 the tool uses settings.apply and never settings.patch`, and `tests/agent.test.ts` › `AC-2.3 a refused change applies nothing` fail against a fake `Host` → `update_settings` (`write`, `previewRequired`, `alwaysAsk`, `validate`, `run` re-reading the settings) and `PendingApproval.preview.settings`
- [x] **T11** (AC-2.6) Test `AC-2.6 update_settings is denied in read-only mode; get_settings works` fails → check the registration order, no new logic expected
- [x] **T12** (AC-3.3) Test `main decides again from the settings of that moment` fails (settings changed while the card waited) → main's `settings.apply` handler uses `sensitiveReasons` and `confirmationsOwed` on the stored settings; Zod acceptors in `SettingsStore.update` for each section the registry added so far (typecheck, lint, manual run; no logic in the handler)
- [x] **T13** Wire the renderer: `ToolCard.tsx` shows the `settings` preview, the sensitive note and the always-allow note; add the `settingsTool.*` keys (no new logic; typecheck, lint, manual run)

## Slice 4 — agents and MCP edits

- [x] **T14** (AC-2.5, AC-3.2, AC-3.5, AC-2.13) Tests for the `agents.<id>.<field>` and `mcpServers.<name>` kinds fail (provider, model, effort, tools, instructions; `run_command` and `allowMcp` sensitive; the default agent and the last agent cannot be deleted, 006 AC-5.5; editing and removing a server) → registry entries and `changeIssues` rules for them

## Slice 5 — interface preferences

- [x] **T15** (AC-5.4) Test `no window answers: nothing changes` fails against a fake `Host` → the `ui.prefs` branch of the tool and the result with the previous values
- [x] **T16** Wire main and the renderer: `ui.prefs` host request, the `ui:prefs.apply` / `ui:prefs.applied` channel in the preload, `useUISound` applies the patch and replies with the previous values (no new logic; typecheck, lint, manual run)

## Slice 6 — secrets

- [x] **T17** (AC-4.1, AC-4.2) Tests `AC-4.1 a secret is never an input and always shows the card` (extra `value` refused, stored "Always allow" present) and `AC-4.2 a key pasted in the text is not stored` fail → the `secret.<slot>` kind in the registry, `alwaysAsk` true for it, the card's password field calling `settings:setApiKey` itself; reuse 052's staged-secret path for MCP values if it exists

## Close-out

- [ ] **T18** `[manual]` (not ticked: needs a person at the running app) AC-5.6 and AC-5.8 in both languages: the walk written in the spec
- [ ] **T19** (docs done by `implementer` on 2026-12-02; the amendments to specs 006, 004, 017 and `.specify/specs/README.md` are `planner`'s and are still open) Update `docs/security/RISKS.md`, `CONTROLS.md`, `PRIVACY.md`, `docs/modules/settings.md`, `approvals.md`, `mcp.md`, `docs/references/tools.md`, `ipc-messages.md`, `settings.md`; amend 006, 004 (BR-1 order, BR-4), 017 per spec §7.1; amend `.specify/specs/README.md`'s line for 041 to its real state
