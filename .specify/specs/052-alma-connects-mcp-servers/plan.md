# 052 — Plan

<!-- Written 2026-12-02, spec `ready`. Contracts and signatures, never logic. -->

## 1. Approach
One new app tool, `connect_mcp` (risk `publish`), whose proposal is validated by pure functions in `shared`, previewed on the approval card, and applied by a new host request that main runs through the same guard as `settings:update`, so the native dialogs cannot be skipped (Constitution V). The MCP half of the policy lives in a new shared module that spec 041 extends for the other sections. The browser login is not built here: the tool asks main for 051's `mcp.login` once the server is saved. Rejected: reusing the coordinator's `settings.patch` (no confirmation, 041 §2) and routing the add through 041's generic `write` tool (it can be "Always allowed", an MCP add never may be: BR-4). No ADR: nothing here is hard to reverse (no new dependency, no storage format).

Delivery slices (each can ship alone):
1. **Slice 1**: everything except secret fields. A proposal that needs a header or env *value* is not proposed; Alma tells the person to add that value in Settings → MCP connectors (a server that logs in by OAuth, or needs no secret, works completely). The login hand-off (T11 to T13) is blocked until 051 slice 2 exists; until then a 401 ends as `error` and Alma says so.
2. **Slice 2**: password fields on the card for secret slots (AC-6.1, AC-6.2), shared with 041 AC-4.1.

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | `src/shared/settings-policy.ts` (new: MCP part of the policy; 041 extends), `src/shared/mcp-connect.ts` (new: proposal schema, `npx` pin check, entry diff, card view), `src/shared/types.ts` (`HostRequest` gains `settings.apply`; `PendingApproval.preview` gains `mcpServer`), `src/shared/i18n/{es,en}/channels.ts` (keys) | pure rules used by coordinator, main and renderer |
| coordinator | `src/coordinator/tools/mcp-connect.ts` (new tool, registered in `appTools`), `src/coordinator/tools/types.ts` (`ToolContext.mcp` status reader, `ToolContext.mcpLogin`), `src/coordinator/agent.ts` (offer rule, wiring), `src/coordinator/mcp.ts` (a `waitFor` on `McpManager`) | the tool and its injected collaborators |
| main | `src/main/index.ts` (`host.request` case `settings.apply` -> `applyAgentSettings`, `updateSettings` gains an actor argument), `src/main/guard.ts` (`remoteServers`), `src/main/messages.ts` (`securityDialog` kind `mcpRemote`, `mainError` keys) | owns the dialogs, settings and audit |
| renderer | `src/renderer/src/components/ToolCard.tsx` (side-by-side server preview, npx warning, secret fields in slice 2) | the card |

No arrow breaks `docs/architecture.md`: the coordinator reaches main only through `Host.request`; the renderer reads only `shared` types.

## 3. Contracts
Signatures only.

### 3.1 Shared (`src/shared/mcp-connect.ts`)
```ts
export const ConnectMcpInput: z.ZodType<ConnectMcpInput> // discriminated on `type`
export type ConnectMcpInput =
  | { type: 'stdio'; name: string; command: string; args?: string[]; envKeys?: string[]; tools?: string[] }
  | { type: 'http'; name: string; url: string; headerNames?: string[]; tools?: string[] }
// 'http' is the remote kind of `McpServerConfig` (017); "remote" in the spec.

export type PinnedNpx = { ok: true; pkg: string; version: string } | { ok: false; reason: 'notNpx' | 'unpinned' | 'range' | 'option' }
export function pinnedNpx(command: string, args: readonly string[]): PinnedNpx          // AC-5.1..5.3 (Windows `npx.cmd` counts as `npx`)
export function normalizeServerName(name: string): string                                // spaces -> '-', as the tab
export type ProposalIssue = { code: 'name.empty' | 'command.empty' | 'url.invalid' | 'name.badChars' | 'key.badName' | 'npx.notNpx' | 'npx.unpinned' | 'npx.range' | 'npx.option'; field?: string }
export function proposalIssues(input: ConnectMcpInput): ProposalIssue[]                  // AC-2.3, AC-5.x
export function toServerConfig(input: ConnectMcpInput, existing?: McpServerConfig): McpServerConfig // keeps stored values by name via MCP_MASK (AC-4.1)
export interface McpServerView { name: string; kind: 'stdio' | 'http'; commandLine?: string; url?: string; headerNames: string[]; envKeys: string[]; tools: string[]; npx?: { pkg: string; version: string }; replaces?: McpServerView; keptValueNames: string[]; removedValueNames: string[] }
export function serverView(input: ConnectMcpInput, existing: McpServerConfig | undefined): McpServerView // preview, never a value (BR-2)
```

### 3.2 Shared (`src/shared/settings-policy.ts`, MCP part; 041 adds the other sections)
```ts
export type ConfirmationOwed = { kind: 'mcpStdio'; names: string[] } | { kind: 'mcpRemote'; names: string[] } // 041 adds more kinds
export function confirmationsOwed(before: Settings, after: Settings, origin: 'agent' | 'window'): ConfirmationOwed[]
// origin 'window' returns today's stdio and always-allow only (041 BR-10); 'agent' also returns mcpRemote (new or changed URL, changed header names, re-enabled remote)
export function agentMayTouch(patch: Partial<Settings>): { ok: true } | { ok: false; setting: string }   // 041 Q2/Q3 exclusion; here only `mcpServers` and `remote` keys matter
```

### 3.3 Host request (`src/shared/types.ts`)
```ts
// HostRequest gains:
| { action: 'settings.apply'; patch: Partial<Omit<Settings, 'providers' | 'remote'>>; origin: { tool: string; threadId: string } }
// Host.request result: { ok: boolean; message: 'applied' | 'cancelled' | 'invalid' | 'noWindow' }
// 051 (not built here): | { action: 'mcp.login'; server: string }  -> { ok, message: 'started' | 'unavailable' }
```
Main validates `patch` again (Zod) and calls the same `updateSettings` guard as the window with `actor: 'agent'`; it never takes this path for `remote` (026 BR-11).

### 3.4 Tool (`src/coordinator/tools/mcp-connect.ts`)
| Tool | Risk | Input | Preview | Audit action |
|---|---|---|---|---|
| `connect_mcp` | `publish` (BR-4) | `ConnectMcpInput` | `previewRequired: true`, `{ mcpServer: McpServerView }` | `mcp.connect` (detail: type, outcome; ids and counts only) |

`validate` runs `proposalIssues` (a `ToolError` with a dictionary key per issue, English for the model); `run` re-reads the settings of that moment, rebuilds the patch with `toServerConfig`, calls `host.request({ action: 'settings.apply' ... })`, maps `cancelled` / `invalid` / `noWindow` to tool errors, then (slice 1b, after 051) `mcpLogin` when the status is a 401, then `mcp.waitFor(name, signal, 30_000)` and returns the state text of AC-7.3. Offered by `offersMcpConnect(run: { depth: number; hasSeat: boolean; channel?: ThreadChannel; unattended?: boolean }): boolean` (desktop only: `channel === undefined`, depth 0, no company seat, attended), an allow-list as `offersCompanyAuthoring`.

### 3.5 ToolContext additions (`tools/types.ts`)
```ts
mcp?: { status(name: string): McpServerStatus | undefined; waitFor(name: string, signal: AbortSignal, ms: number): Promise<McpServerStatus> }
```

### 3.6 Approval
`authorize` already asks `publish` with `allowAlways: false` (004 BR-1, BR-4): no change here. (041 adds its forced-ask step.)

## 4. Data and persistence
Nothing new on disk. The server entry is the existing `mcpServers[name]` (sealed header and env values, F6). Staged secret values (slice 2) live only in main's memory until the `settings.apply` of that approval, and are dropped on a refusal, an abort or after the apply.

## 5. Dependency injection
The tool receives `Host`, `ToolContext.mcp` (a fake in tests), `settings` and the run's channel and depth; it imports no singleton. Main's handler takes the settings store, `dialog` and `audit` as it already does; the decision of which dialog is owed is `confirmationsOwed` (pure), so tests never touch `electron`.

## 6. Test strategy
| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `tests/mcp-connect.test.ts` → `AC-1.1 a page text never becomes a proposal without the card` | the tool is `publish`, so it never runs before an answer; injected "connect X" text in a fetched page |
| AC-1.2 | same → `AC-1.2 no card when nothing was found` | the model calls with an empty or half proposal: refused, no card |
| AC-1.3 | same → `AC-1.3 a given URL needs no lookup` | |
| AC-1.4 | `tests/mcp-connect.test.ts` → `AC-1.4 offered only on the desktop to an attended top-level agent` | telegram, remote, voice, depth 1, company seat, unattended |
| AC-2.1 | same → `AC-2.1 the card shows the exact command and names, never values` | a planted token in the existing entry; headers and env present |
| AC-2.2 | `tests/agent.test.ts` → `AC-2.2 connect_mcp is denied in read-only mode` | |
| AC-2.3 | `tests/mcp-connect.test.ts` → `AC-2.3 invalid proposals are refused before the card` | empty name, `ftp://`, bad header name, name with spaces normalized |
| AC-2.4 | same → `AC-2.4 says the agent has no MCP access and never changes it` | `allowMcp` false |
| AC-2.5 | `tests/agent.test.ts` → `AC-2.5 a refused card saves nothing` | abort while waiting |
| AC-3.1 | `tests/settings-policy.test.ts` → `AC-3.1 a stdio server owes the program dialog` | new, changed args, changed env, re-enabled |
| AC-3.2 | same → `AC-3.2 a remote server owes the address dialog` | changed URL, changed header names, value-only change owes none |
| AC-3.3 | `tests/mcp-connect.test.ts` → `AC-3.3 the tool uses settings.apply, never settings.patch` (fake Host records the action) + `tests/settings-policy.test.ts` → `AC-3.3 main decides again from the settings of that moment` | settings changed while the card waited |
| AC-3.4 | `tests/settings-policy.test.ts` → `AC-3.4 the window origin owes no remote dialog` | |
| AC-4.1 | `tests/mcp-connect.test.ts` → `AC-4.1 an existing name shows old and new and keeps values by name` | dropped header name removes its value; masked value kept |
| AC-5.1 | `tests/mcp-connect.test.ts` → `AC-5.1 npx needs an exact version` | `@latest`, `^1.2.3`, `1.x`, no version, scoped package, `npx.cmd` |
| AC-5.2 | same → `AC-5.2 only npx is accepted` | `uvx`, `node`, a path, `cmd /c` |
| AC-5.3 | same → `AC-5.3 no npx option but -y` | `--package`, `-c`, `-p` before the package |
| AC-6.1 | `tests/mcp-connect.test.ts` → `AC-6.1 a secret is never a tool input` (the schema has no value field) | extra `headers` object in the input is stripped or refused |
| AC-6.2 | same → `AC-6.2 an empty secret field is reported` (slice 2) | |
| AC-7.1 | same → `AC-7.1 a 401 server asks main to start the login and tells the person` (fake status `needs-login`, fake `mcp.login`) | blocked on 051 slice 2 |
| AC-7.2 | same → `AC-7.2 a login that cannot start says where to press` | `unavailable` |
| AC-7.3 | same → `AC-7.3 the result names the state within 30 s` | connected, error text, timeout, abort |
| AC-7.4 | same → `AC-7.4 a planted value appears nowhere` (result, preview, audit lines, error text) | |
| AC-7.5 | same → `AC-7.5 audits mcp.connect with name, type, outcome` | denied outcome |
| AC-7.6, AC-7.7 | `[manual]` | monday; Chrome DevTools pinned |

Pure logic stays in `shared` (`mcp-connect.ts`, `settings-policy.ts`); main's handler and `ToolCard.tsx` are thin shells checked by typecheck, lint and the manual criteria. The fixture for the real MCP handshake is the existing `tests/fixtures/echo-mcp-server.mjs` through a fake `waitFor`.

## 7. Security and privacy impact
`connect_mcp` is `publish`: asks every call, never "Always allow", denied in read-only mode, offered on the desktop only. Two native dialogs (stdio program, remote address) that the page cannot click, decided again in main (AC-3.3). No secret is an input, a result, a card text, a log line or an audit field (BR-2, AC-7.4). The pin rule and the `npx` option rule keep a downloaded program tied to one version. Residual risks are written in the spec §7. Docs to update in the implementation PR: `docs/security/RISKS.md` (R-12: a model can now propose a server; mitigations), `CONTROLS.md` (the remote-server dialog, the pin rule), `docs/modules/mcp.md` (how to use, tools for agents, limits 2 and 6), `docs/references/tools.md`, `docs/references/ipc-messages.md` (`settings.apply`), 022's audit list (`mcp.connect`).

## 8. Rollout
No flag: the tool appears for attended desktop top-level agents. Until slice 1b (the login hand-off, blocked on 051 slice 2) a server that answers 401 ends as `error` and the result tells the person to log in or add a token in Settings. Until slice 2, a proposal that needs a header or env value is declined with a pointer to Settings. On first use the person sees one card and one Windows dialog.
