# 052 — Tasks

<!--
One task = one failing test, then the minimum code. `implementer` takes one at a time, top to bottom.
Check a box only when the named test passes and `pnpm run check:fast` is green.
Dictionary keys (es and en together) are added by the task that first uses them.
-->

## Slice 1 — connect a server, with no secret values

- [x] **T1** (AC-5.1) Test `tests/mcp-connect.test.ts` › `AC-5.1 npx needs an exact version` fails (`@latest`, `^1.2.3`, `1.x`, no version, scoped package, `npx.cmd`) → `pinnedNpx` in `src/shared/mcp-connect.ts`
- [x] **T2** (AC-5.2, AC-5.3) Tests `AC-5.2 only npx is accepted` and `AC-5.3 no npx option but -y` fail → extend `pinnedNpx`
- [x] **T3** (AC-2.3) Test `AC-2.3 invalid proposals are refused before the card` fails (empty name or command, `ftp://`, bad header or env name, spaces in the name) → `ConnectMcpInput`, `normalizeServerName`, `proposalIssues`
- [x] **T4** (AC-4.1) Test `AC-4.1 an existing name shows old and new and keeps values by name` fails (dropped name removes its value, masked value kept, the old entry's values never in the view) → `toServerConfig`, `serverView`
- [x] **T5** (AC-2.1, BR-2) Test `AC-2.1 the card shows the exact command and names, never values` fails with a planted token → finish `serverView` (command line, URL, names, tools, npx package and version)
- [x] **T6** (AC-3.1, AC-3.2, AC-3.4) Test `tests/settings-policy.test.ts` › `AC-3.1 a stdio server owes the program dialog`, `AC-3.2 a remote server owes the address dialog`, `AC-3.4 the window origin owes no remote dialog` fail → `confirmationsOwed` in `src/shared/settings-policy.ts`; `remoteServers` in `src/main/guard.ts` only if the policy reuses it
- [x] **T7** (AC-3.3, BR-1) Test `AC-3.3 main decides again from the settings of that moment` fails (settings changed while the card waited) → `agentMayTouch` and the deciding function used by main; the model's patch is never trusted for sensitivity
- [x] **T8** (AC-1.4, BR-8) Test `AC-1.4 offered only on the desktop to an attended top-level agent` fails (telegram, remote, voice, depth 1, company seat, unattended) → `offersMcpConnect`
- [x] **T9** (AC-2.1, AC-2.3, AC-2.4, AC-3.3, AC-6.1) Tests `AC-2.1 …`, `AC-2.4 says the agent has no MCP access and never changes it`, `AC-3.3 the tool uses settings.apply, never settings.patch`, `AC-6.1 a secret is never a tool input` fail against a fake `Host` and `ToolContext.mcp` → `connect_mcp` in `src/coordinator/tools/mcp-connect.ts` (`defineTool`, `publish`, `previewRequired`, `auditAction: 'mcp.connect'`); add `HostRequest` `settings.apply` and `PendingApproval.preview.mcpServer` types
- [x] **T10** (AC-2.2, AC-2.5) Tests `tests/agent.test.ts` › `AC-2.2 connect_mcp is denied in read-only mode`, `AC-2.5 a refused card saves nothing` fail → register the tool in `appTools` with the offer rule from T8
- [x] **T11** (AC-7.3) Test `AC-7.3 the result names the state within 30 s` fails (connected with tool names, error text, timeout, abort) → `McpManager.waitFor` in `src/coordinator/mcp.ts` and `ToolContext.mcp` wiring; the result text for the model
- [x] **T12** (AC-7.4, AC-7.5) Tests `AC-7.4 a planted value appears nowhere` and `AC-7.5 audits mcp.connect with name, type, outcome` fail → close the leaks (error texts, audit detail); add `mcp.connect` to 022's audit list
- [x] **T13** (AC-1.1, AC-1.2, AC-1.3) Tests `AC-1.1 a page text never becomes a proposal without the card`, `AC-1.2 no card when nothing was found`, `AC-1.3 a given URL needs no lookup` fail → tool description and the errors the model gets (no logic beyond T9)
- [x] **T14** Slice 1 decline: a proposal that lists a header name or env key is declined with a pointer to Settings → MCP connectors (test `AC-6.1 slice 1 declines a proposal that needs a value` fails first; removed in T20) (declined in slice 1, removed in T20; its test was replaced by AC-6.1 `a proposal that lists a header name or env key is valid`)
- [x] **T15** Wire main: `host.request` case `settings.apply` in `src/main/index.ts` (validate again, `confirmationsOwed`, dialogs via `securityDialog` kind `mcpRemote`, `updateSettings` gets an actor argument, audit actor `agent`); `settings.patch` stays as is. No new logic (typecheck, lint, manual run)
- [x] **T16** Wire the renderer: `ToolCard.tsx` shows `mcpServer` side by side with the npx warning (no new logic; typecheck, lint, manual run), then `[manual]` AC-7.7 in both languages (code done; the `[manual]` AC-7.7 run in both languages is still to do by hand)

## Slice 1b — hand-off to the login (blocked on 051 slice 2)

- [x] **T17** (AC-7.1, AC-7.2) Tests `AC-7.1 a 401 server asks main to start the login and tells the person`, `AC-7.2 a login that cannot start says where to press` fail → call 051's `mcp.login` host request from the tool; `needs-login` in the result. Do not start before 051's `needs-login` and `mcp.login` exist
- [ ] **T18** `[manual]` AC-7.6 against monday.com once T17 is done, in both languages (not done: manual, needs monday.com and the app running)

## Slice 2 — secret fields

- [x] **T19** (AC-6.2) Test `AC-6.2 an empty secret field is reported` fails → staged secrets in main (memory only, dropped on refusal, abort and after the apply), the window sends each value to main directly (never through the coordinator), the result names the empty slot; shared with 041 AC-4.1
- [x] **T20** Remove the slice 1 decline (T14) and render the password fields on the card (typecheck, lint, manual run)

## Close-out

- [x] **T21** Update `docs/security/RISKS.md` (R-12), `CONTROLS.md`, `docs/modules/mcp.md`, `docs/references/tools.md`, `docs/references/ipc-messages.md` as plan §7 says; amend 017, 004 BR-4, 022 per spec §7.1; list the new spec in `.specify/specs/README.md` (docs done by the implementer: RISKS R-12, CONTROLS, mcp.md, tools.md, ipc-messages.md; *planner, 2026-12-03: amended 017 (§3, BR-15, BR-16), 004 (BR-4, AC-5.3) and 022 (AC-3.11, BR-6) as dated notes; the 052 row was already in `.specify/specs/README.md` and is now updated to the built state; nothing decided: every text restates a rule already in this spec*)
