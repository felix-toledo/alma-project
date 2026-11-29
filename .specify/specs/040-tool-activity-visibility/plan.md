# 040 — Plan

<!-- Spec 040 is `ready` (every question decided by the owner on 2026-11-28, recommended options). Contracts and signatures only; no logic. AC-x.y and BR-n are the spec's. -->

## 1. Approach
One new setting, `settings.chat.showToolActivity` (default on, in `settings.json`, Q1), and every decision about it in one new pure `shared` module: whether a tool block is `show` or `fold` (AC-3.1), how the blocks of one assistant message become cards plus at most one summary line (Q3), and what the live draft shows. The renderer only passes the setting down (`ChatView` → `MessageList` → `ToolCard` → the nested `MessageList` of a subagent) and draws what `shared` says. Nothing in `coordinator` reads the setting, so what is stored, audited and sent to the model cannot change (BR-1, AC-2.10).

Rejected: (a) a React context for the setting: the nested `MessageList` is already rendered by `ToolCard` with props, so one more prop keeps the dependency visible and needs no provider; (b) per-window `localStorage` (Q1 decided against); (c) a new CSS class or the catalog `Toggle` for the switch and the summary line: the app already has `check touch-target` (the Dream switch uses it), `thinking-toggle` (the "Reasoning" fold button) and `working` (spinner line), all re-themed by `umbra/plain-app.css`, so no token, class or component is invented. No ADR: nothing hard to reverse (one settings field).

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | NEW `src/shared/chat/toolActivity.ts` (`ChatSettings`, `sanitizeChatSettings`, `acceptChatPatch`, `toolVisibility`, `planToolSlots`, `draftToolsView`, `hasPersonOutput`); `src/shared/cards.ts` (`knowledgeNotePath` moves here from `renderer/lib/format.ts`, so the rule that says "this card carries a saved-note link" is shared); `src/shared/types.ts` (`Settings.chat`); `src/shared/defaults.ts` (default `{ showToolActivity: true }`); `src/shared/i18n/{es,en}/general.ts` (`settings.chat.*`) and `chat.ts` (`chat.tools.*`) | pure rules used by `main` (load, patch) and `renderer` (drawing) |
| main | `src/main/settings.ts` (load: `sanitizeChatSettings(stored.chat)`; `update`: take `chat` out of `rest` and apply `acceptChatPatch`, as `dream` does) | settings on disk and the shallow-merge trap |
| renderer | `src/renderer/src/components/SettingsDialog.tsx` (a `ChatCard` in `GeneralTab`); `ChatView.tsx` (passes `settings.chat.showToolActivity`); `MessageList.tsx`; `ToolCard.tsx` (new prop, nested `MessageList`, import of `knowledgeNotePath` from `shared`); `lib/format.ts` (loses `knowledgeNotePath`) | display and asking only |
| coordinator | none | BR-1: display only |

`MessageList` is drawn by `ChatView` only (main chat, company conversations and the vault panel all go through `ChatView` with the same `settings`, `App.tsx` lines 227 and 379) and by `ToolCard` for subagent runs, so passing the prop in those two places covers Q5. New arrows: `renderer → shared/chat/toolActivity` and `shared/cards` (allowed); `shared/cards → shared/i18n/names` (inside `shared`). `renderer` still imports no `main`, `coordinator`, `electron` or `node:*`.

## 3. Contracts
Signatures only. Names are fixed here so tasks and tests agree.

```ts
// src/shared/types.ts
chat: ChatSettings                      // required on Settings; PublicSettings inherits it

// src/shared/chat/toolActivity.ts
export interface ChatSettings { showToolActivity: boolean }                       // default true
export function sanitizeChatSettings(stored: unknown): ChatSettings               // not a boolean -> true (AC-1.3)
export function acceptChatPatch(previous: ChatSettings, patch: unknown): ChatSettings   // an invalid value keeps the previous one

export type ToolVisibility = 'show' | 'fold'
export interface ToolBlockView {
  id: string
  status: ToolStatus | undefined          // from thread.toolStates[id]
  hasPendingApproval: boolean             // its own approval, or one of its subagent's (delegate_task)
  hasPersonOutput: boolean                // see hasPersonOutput below
}
export function toolVisibility(block: Omit<ToolBlockView, 'id'>, showToolActivity: boolean): ToolVisibility   // AC-3.1

export interface ToolSlot {
  card: boolean                           // draw the ToolCard of this block
  summary?: { count: number; live: boolean }   // draw the summary line before this block's card (first folded block of the message only)
}
export function planToolSlots(blocks: ToolBlockView[], showToolActivity: boolean, expanded: boolean): ToolSlot[]
export function draftToolsView(uncommittedTools: number, showToolActivity: boolean): 'cards' | 'line' | 'none'

export function hasPersonOutput(use: { name: string; input: unknown }, result: { content: string; is_error?: boolean } | undefined, language: Language): boolean
// true for generate_image / compose_image with a saved path (generatedImagePath) and for save_knowledge / remember with a note path (knowledgeNotePath); false for an error result or no result
```

**Decision table** for `toolVisibility` (the only rule; `showToolActivity` on returns `show` for everything, AC-1.1):

| setting | hasPendingApproval | status | hasPersonOutput | result |
|---|---|---|---|---|
| on | any | any | any | `show` |
| off | true | any | any | `show` (BR-2, AC-2.2) |
| off | false | `pending-approval` | any | `show` (an approval whose card is not at hand still never hides) |
| off | false | `error` | any | `show` (BR-3, AC-2.3) |
| off | false | `denied` | any | `show` (Q4, AC-2.4) |
| off | false | `undefined` (no state) | any | `show` (a block that cannot be classified is never hidden) |
| off | false | `done` | true | `show` (AC-2.6; see open item 1) |
| off | false | `done` | false | `fold` (AC-2.1, AC-2.8) |
| off | false | `running` or `reviewing` | any | `fold`, counted as live (AC-2.5) |

**Decision rules** for `planToolSlots` (the order of blocks is the order in the message; Q3 "one collapsed summary line per assistant message"):
- Blocks that are `show` get `{ card: true }`. Blocks that are `fold` get `{ card: expanded }`.
- The first `fold` block also carries `summary: { count, live }`: `count` is the number of `fold` blocks of the message, `live` is true when any of them is `running` or `reviewing`. A message with no `fold` block has no summary.
- `expanded` only matters when there is a `fold` block; it is the person's toggle for that message, held in the renderer, never in settings (AC-2.7).
- With the setting on, every block is `{ card: true }` and there is no summary (AC-1.1).

`draftToolsView`: setting on -> `cards` when there are uncommitted draft tools, else `none`; setting off -> `line` when there are, else `none` (AC-2.5, one line whatever the number).

**Dictionary keys** (es and en, same keys in both; Spanish stays rioplatense; the spec's copy, the implementer keeps the meaning):

| Key | es | en |
|---|---|---|
| `settings.chat.title` | Chat | Chat |
| `settings.chat.showTools` | Mostrar las herramientas que usa Alma | Show the tools Alma uses |
| `settings.chat.showToolsHint` | Si lo apagás, las acciones terminadas se pliegan; las que esperan tu aprobación y las que fallan siguen a la vista. | When off, finished actions fold away; the ones waiting for your approval and the ones that failed stay visible. |
| `chat.tools.used` | `{ one: 'Usó {count} herramienta', other: 'Usó {count} herramientas' }` | `{ one: 'Used {count} tool', other: 'Used {count} tools' }` |
| `chat.tools.working` | Usando herramientas… | Using tools… |

`chat.tools.used` is a plural message (`one` / `other`), like `mcp.tools`; its only param is `count`.

## 4. Data and persistence
- `settings.json` gains `chat: { showToolActivity: boolean }`. Nothing else on disk, no new file, no secret.
- Files written by earlier versions have no `chat`: the loader gives `{ showToolActivity: true }` (AC-1.1). A stored non-boolean also loads as on (AC-1.3). The file is not rewritten just for this (the next normal save writes it).
- `SettingsStore.update` replaces top-level keys whole; `chat` has one key today, but the patch still goes through `acceptChatPatch`, so a malformed patch cannot turn the setting into something the renderer misreads.
- Older versions reading a newer file ignore `chat` (they have no such field).
- Docs that describe the shape: `docs/references/settings.md` (a `chat` row and the load sentence), `docs/modules/settings.md` (General tab row, merge text).

## 5. Dependency injection
No new dependency. `toolVisibility`, `planToolSlots`, `draftToolsView` and `hasPersonOutput` take everything as arguments (no clock, no settings read, no I/O). `MessageList` and `ToolCard` receive `showToolActivity` as a prop. `SettingsStore` tests use the `vi.mock('electron')` + temp `userData` pattern of `tests/dream-settings.test.ts`.

## 6. Test strategy
Test titles start with the AC id and `(040)`, e.g. `AC-2.2 (040) …`, because the ids repeat across specs. Files (all new): `tests/chat-tool-activity.test.ts` (pure rules and dictionary), `tests/chat-settings-store.test.ts` (`SettingsStore`), `tests/chat-display-only.test.ts` (display-only guard). The renderer has no component tests; its parts are `[manual]`.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `chat-tool-activity` → `AC-1.1 (040) defaults are on, and with the setting on every block is a card with no summary`; `chat-settings-store` → `AC-1.1 (040) a file from before this spec loads with the setting on` | no `chat` key; `chat: {}`; a long message with every status |
| AC-1.2 | `chat-tool-activity` → `AC-1.2 (040) the new keys exist in es and en and chat.tools.used has one and other`; the switch and the live update are [manual] | key in only one language; missing `other` |
| AC-1.3 | `chat-tool-activity` → `AC-1.3 (040) a value that is not a boolean is on`; `chat-settings-store` → `AC-1.3 (040) a stored non-boolean loads as on and a bad patch keeps the previous value` | `'false'`, `0`, `null`, `[]`, `{}`, `undefined` |
| AC-2.1 | `chat-tool-activity` → `AC-2.1 (040) finished calls fold into one summary line carrying their count` | one call; many; mixed with text blocks between them; a message with no tools |
| AC-2.2 | `chat-tool-activity` → `AC-2.2 (040) a pending approval, its own or a subagent's, is always shown` | `delegate_task` done with `hasPendingApproval`; `status` done but approval pending |
| AC-2.3 | `chat-tool-activity` → `AC-2.3 (040) an error is always shown` | error with person output (still shown) |
| AC-2.4 | `chat-tool-activity` → `AC-2.4 (040) a denied call is always shown` | denied by cancel / mode / expiry all arrive as `denied` |
| AC-2.5 | `chat-tool-activity` → `AC-2.5 (040) running and reviewing fold into a live line, and the draft shows one line whatever the number`; the spinner is [manual] | one running among done ones (live wins); draft with 0, 1 and 5 tools |
| AC-2.6 | `chat-tool-activity` → `AC-2.6 (040) a finished call with a picture or a saved-note link stays shown`; `hasPersonOutput` in the same file | image path in Spanish and English results; `read_note` has a path but is not an output; error result; no result |
| AC-2.7 | `chat-tool-activity` → `AC-2.7 (040) expanding draws the folded cards and keeps the summary on the first one`; the click, Enter and controller A are [manual] | expanded on and off; nothing folded |
| AC-2.8 | `chat-tool-activity` → `AC-2.8 (040) a finished delegate_task folds like any other call`; the nested list is [manual] | delegate with pending subagent approval is shown (AC-2.2) |
| AC-2.9 | [manual] company conversation and vault panel; the structural half is the one prop path in `ChatView` (plan §2) | — |
| AC-2.10 | `chat-display-only` → `AC-2.10 (040) nothing in coordinator, thread storage or the audit reads the setting` (with a negative fixture) | a fixture file reading `showToolActivity` in `src/coordinator` fails the check |
| AC-3.1 | `chat-tool-activity` → `AC-3.1 (040) toolVisibility covers every ToolStatus, a pending subagent approval and the setting on` (table-driven over the decision table) | every row of the table; an unknown status |
| AC-3.2 | [manual] switch, summary line, live line, 20 tool calls, keyboard only, both languages (T12) | — |

BR-1 is covered by AC-2.10; BR-2 and BR-3 by AC-2.2 and AC-2.3; BR-4 by AC-1.2 and the existing parity and hardcoded-text tests; BR-5 by AC-3.1.

Pure logic extracted from UI: everything with a rule in it (which blocks fold, the count, live or not, the draft line, what counts as person output) is in `shared/chat/toolActivity.ts`, tested above.

## 7. Security and privacy impact
- No new tool, no `ToolRisk`, no secret, no third party, no new data (§7 of the spec). `docs/security/` needs no change (Q4 keeps denied calls visible, so nothing hides a refused action).
- The only risk is that folded work is easier to miss; BR-2, BR-3, the audit trail and the summary line are the mitigation, and they are tested (AC-2.2, AC-2.3, AC-2.1, AC-2.10).

## 8. Rollout
- No flag: the setting is the switch. Default on, so an update changes nothing until the person turns it off (AC-1.1). Turning it off: Settings → General → Chat, "Show the tools Alma uses". It applies live in the open conversations because `App` re-renders every `ChatView` from the same settings state.
- Restart is not needed (renderer and `main` only; the coordinator is untouched).
- Spec 041 (Alma edits settings from the chat) may later list this field; today the coordinator does not read it, which AC-2.10 pins.

## 9. Open items for the owner
None blocks a task; each has a default the owner may overturn.
1. **Finished call with person-facing output.** AC-3.1 returns `show | fold`, so a finished `generate_image`, `compose_image`, `save_knowledge` or `remember` card is drawn in full (head, picture or note link, foot). Q4 says "the rest of those cards fold", which would mean drawing only the picture or the note link. Default: the whole card (the literal AC-3.1). Changing it later adds a third value `output` to `toolVisibility` and a `ToolCard` variant that hides the head and body.
2. **Where the summary line sits and what it says while tools run.** Default: at the position of the first folded block of the message; while any folded block is `running` or `reviewing` it shows `chat.tools.working` with a spinner instead of the count (one line, as AC-2.5 asks), and the count appears once they finish.
3. **A tool block with no recorded state** (history from before states existed) is shown, never folded: the safe direction. Not in the spec; a one-row change in the table if the owner prefers to fold it.
4. **Nested approvals.** `hasPendingApproval` for a `delegate_task` is true when an approval names that subagent (`approvals.some(a => a.subagentId === run.id)`), the same check `ToolCard` already uses to force the card open. It names the direct subagent only: an approval of a subagent of a subagent is not seen by the outer card, exactly as the force-open of today. Default: keep that limit; the implementer must check in T12 whether `delegate_task` can nest and, if it can, tell the owner before widening the check.
5. **Several windows.** The app has one chat window; "every open window" (AC-1.2) is met by the shared `App` state. Task T12 checks that no other window renders a `MessageList`.

## 10. Findings from the code check (T12, implementer, 2026-11-28)
- Item 4: `delegate_task` cannot nest. `src/coordinator/agent.ts` line 245 offers it only when `ctx.depth === 0`, so a subagent never has a subagent; the direct-subagent check of `hasPendingApproval` is complete.
- Item 5: only `mainWindow` (`src/main/index.ts`) loads the renderer; the other `BrowserWindow`s (`instagram.ts`, `render.ts`) show no chat. `MessageList` is drawn only by `ChatView` and by `ToolCard` (nested runs), so the setting reaches every desktop conversation.
- The manual walk of T12 (20 tool calls, keyboard, both languages, themes, reduced motion) still needs the owner.
