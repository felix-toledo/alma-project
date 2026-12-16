---
status: implemented
---

# 040 — Tool activity visibility in the chat

<!-- Written by `planner` on 2026-11-28 from the owner's request (translated): "I want a place in settings to hide the logs — the commands we see in the chat that the AI is running", with a screenshot of a long column of cards "Read email {"uid":55147} · Done · Read only".
The owner was not available for a grill-with-docs round; every undecided rule is an Open Question with a recommended default. UI planned with the `console-ui` and `umbra-ui` skills loaded. Amends 006 (a new setting) and, depending on Q5, 002 (what a conversation shows). -->

## 1. Summary
A new switch in Settings, "Show the tools Alma uses" (on by default), lets the person hide the tool cards that fill the conversation while Alma works: every "Read email · Done · Read only" line, every file listed, every search. With the switch off, the cards of tools that finished without trouble are folded away; what still needs the person (an approval to answer) and what went wrong (an error, an action that was not run) stays in sight, and what Alma made for the person (a picture, a saved note) is not lost. Nothing changes in what Alma does, in what is saved in the conversation or in the audit trail: only what the desktop chat draws.

## 2. Problem and goal
A run that reads mail or searches files draws one card per call, so a reply can sit under tens of identical cards and the conversation becomes a log. Facts (verified in code on 2026-11-28):
- Every tool call of a desktop conversation is drawn by `renderTool` in `src/renderer/src/components/MessageList.tsx` (line 52) as a `ToolCard` (`ToolCard.tsx`): head with status icon, tool label and input summary, an optional media strip (generated pictures), a "saved note" foot (`save_knowledge`, `remember`), the approval block (Allow / Always / Deny, or a company proposal), and a foot "status · note" (e.g. "Done · Read only", 004 BR-7). While the model is still writing the call, the draft shows a "preparing" card per tool (lines 108-116).
- `delegate_task` cards hold a nested `MessageList` of the subagent's run; a subagent waiting for approval forces its card open.
- `ToolStatus` is `pending-approval | reviewing | running | done | denied | error` (`src/shared/types.ts`).
- The same `MessageList` draws the main chat, company conversations and the vault chat panel.
- Telegram draws no tool cards: it edits one placeholder "Pensando… (tool name)" at most every 1.5 s (010 AC-3.3, BR-4). The phone app draws no tool cards either: it shows only user and assistant text (028 History scope; `src/remote-client` has no tool rendering). Voice speaks no tool names.
- Settings has no Chat tab; the tabs are fixed in `SettingsDialog.tsx` (`TABS`), and the sound and motion preferences are per-window `localStorage`, not `settings.json` (006 AC-9.4).

Done means: with the switch off, a conversation shows Alma's words, the approvals waiting for the person and the failures, and the finished tool work only on request; with it on, nothing changes from today.

## 3. Scope
**In:**
- One setting, its default and where it lives (Q1, Q2).
- A pure function in `shared` deciding, for each tool block, whether it is shown, folded or always visible.
- The desktop rendering of folded tool work (hidden entirely or one summary line, Q3), for committed messages, the live draft and nested subagent runs.
- Dictionary keys for the switch and the summary line.

**Out (and why):**
- Telegram's "Pensando… (tool)" placeholder: one edited line, not a log; changing it is pending Q6 and, if wanted, amends 010.
- The phone app and voice: they draw no tool cards today (facts above).
- Changing what is stored in a thread, the audit trail or what the model sees: the request is about display only.
- Hiding Alma's reasoning block ("Razonamiento"): already folded by default; not asked for.

## 4. Users and stories
- **US-1** As the person, I want to hide the routine tool cards, so that a conversation reads as a conversation and not as a log.
- **US-2** As the person, I want approvals and failures to stay visible whatever I chose, so that hiding the noise never hides something I must act on.
- **US-3** As the person, I want to see the hidden work again when I need it, without changing the setting, so that I can check what Alma did (pending Q3).
- **US-4** As the maintainer, I want the show / fold decision in a pure tested function in `shared`, so that the rule is testable without the renderer (Constitution III).

## 5. Acceptance criteria
Draft criteria; those marked (pending Qn) use the recommended default. Test citations or `[gap]` tags are added at plan time.

- **AC-1.1** (US-1) Given a new install or an update from a version without this spec, then the setting is on and every conversation looks exactly as today. Test: tests/chat-tool-activity.test.ts › "AC-1.1 (040) defaults are on", "…with the setting on every block is a card with no summary"; tests/chat-settings-store.test.ts › "AC-1.1 (040) a file from before this spec loads with the setting on"
- **AC-1.2** (US-1) Given the settings dialog (pending Q2: the General tab, a new "Chat" group), then a switch labelled `settings.chat.showTools` with the hint `settings.chat.showToolsHint` changes the setting; the change applies live to every open conversation and window, with no reload. Test: tests/chat-tool-activity.test.ts › "AC-1.2 (040) the new keys exist in es and en and chat.tools.used has one and other" (the switch and the live update are manual)
- **AC-1.3** (US-1) Given the setting saved with a value that is not a boolean, when settings load, then it takes the default (on) without throwing, as 006 AC-1.5 treats missing sections. Test: tests/chat-tool-activity.test.ts › "AC-1.3 (040) a value that is not a boolean is on"; tests/chat-settings-store.test.ts › "AC-1.3 (040) a stored non-boolean loads as on and a bad patch keeps the previous value"
- **AC-2.1** (US-1) Given the setting off and an assistant message with tool calls whose state is `done`, then their cards are not drawn as cards; they are folded as Q3 decides (pending Q3: one summary line per assistant message, `chat.tools.used` with the count, collapsed). Test: tests/chat-tool-activity.test.ts › "AC-2.1 (040) finished calls fold into one summary line carrying their count"
- **AC-2.2** (US-2) Given the setting off and a tool call with a pending approval (its own or a subagent's inside a `delegate_task`), then its card is drawn in full, with the approval block and its buttons, exactly as with the setting on. Test: tests/chat-tool-activity.test.ts › "AC-2.2 (040) a pending approval, its own or one in a subagent, is always shown"
- **AC-2.3** (US-2) Given the setting off and a tool call whose state is `error`, then its card is drawn in full. Test: tests/chat-tool-activity.test.ts › "AC-2.3 (040) an error is always shown"
- **AC-2.4** (US-2) Given the setting off and a tool call whose state is `denied` (by the person, the mode, a cancel or, with 035, an expiry), then its card is drawn in full (pending Q4). Test: tests/chat-tool-activity.test.ts › "AC-2.4 (040) a denied call is always shown"
- **AC-2.5** (US-1) Given the setting off and tool calls still `running` or `reviewing`, or still being prepared in the live draft, then no per-tool card is drawn; one live line with a spinner (`chat.tools.working`) shows that Alma is using tools (pending Q3). Test: tests/chat-tool-activity.test.ts › "AC-2.5 (040) running and reviewing fold into a live line, and the draft shows one line whatever the number"
- **AC-2.6** (US-1) Given the setting off and a finished call whose result is something made for the person (a picture from `generate_image` or `compose_image`, the "open note" foot of `save_knowledge` or `remember`), then that output stays visible (pending Q4). Test: tests/chat-tool-activity.test.ts › "AC-2.6 (040) a finished call with a picture or a saved-note link stays shown"
- **AC-2.7** (US-3) Given the summary line of AC-2.1, when the person activates it (click, Enter or controller A), then the folded cards of that message are drawn as today, and activating it again folds them; this does not change the setting (pending Q3). Test: tests/chat-tool-activity.test.ts › "AC-2.7 (040) expanding draws the folded cards and keeps the summary on the first one"
- **AC-2.8** (US-1) Given the setting off and a `delegate_task` that finished, then it folds like any finished call, and its nested run, when opened, follows the same rule (pending Q5). Test: tests/chat-tool-activity.test.ts › "AC-2.8 (040) a finished delegate_task folds like any other call"
- **AC-2.9** (US-1) Given the setting off, then company conversations and the vault chat panel follow the same rule as the main chat (pending Q5).
- **AC-2.10** (US-1) Given the setting toggled, then the thread file, the audit trail and the history sent to the model are byte-for-byte unchanged. Test: tests/chat-display-only.test.ts › "AC-2.10 (040) nothing in coordinator, thread storage or the audit reads the setting"
- **AC-3.1** (US-4) Given the decision, then it is one pure exported function in `shared` taking a tool block's state, whether it has a pending approval, whether its result carries person-facing output, and the setting, and returning `show | fold`; its tests cover each state of `ToolStatus`, a pending approval in a subagent, and the setting on. Test: tests/chat-tool-activity.test.ts › "AC-3.1 (040) toolVisibility covers every ToolStatus, a pending subagent approval and the setting on"
- **AC-3.2** [manual] (US-1) The switch, the summary line and the live line follow `umbra-ui`: the switch is the same native checkbox, re-themed by `umbra/plain-app.css`, that the other switches of the dialog use (the catalog's `Toggle` component is not in the app; adopting it would be an explicit extension decided at plan), with the `toggle-on` / `toggle-off` sound; the summary line is a native button with `aria-expanded`, at least 44 px high, the focus halo, the `select` sound; only token variables (`--text-secondary`, `--surface-glass`, `--r-sm`); readable with `prefers-reduced-motion`. Checked by walking a conversation with 20 tool calls, switch on and off, keyboard only, in both languages.

## 6. Business rules
- **BR-1** (request) The setting is display only: it never changes which tools run, how they are approved, what is stored or what the model sees.
- **BR-2** (design direction given with the request, to confirm in Q7) A tool call waiting for the person's approval is always drawn in full, whatever the setting.
- **BR-3** (design direction given with the request, to confirm in Q7) A failed tool call is always drawn in full, whatever the setting.
- **BR-4** (006 BR-12, CLAUDE.md) User-facing text by dictionary key in `es` and `en`; UI planned with `console-ui` and `umbra-ui`, inventing no token or component.
- **BR-5** (Constitution III) The rule lives in a pure function in `shared`; the renderer only applies it.
- Every other rule is an Open Question below.

Proposed dictionary keys (es / en): `settings.chat.title` Chat / Chat; `settings.chat.showTools` Mostrar las herramientas que usa Alma / Show the tools Alma uses; `settings.chat.showToolsHint` Si lo apagás, las acciones terminadas se pliegan; las que esperan tu aprobación y las que fallan siguen a la vista. / When off, finished actions fold away; the ones waiting for your approval and the ones that failed stay visible.; `chat.tools.used` {one: Usó {count} herramienta, other: Usó {count} herramientas} / {one: Used {count} tool, other: Used {count} tools}; `chat.tools.working` Usando herramientas… / Using tools…

## 7. Constraints and risks
- **Layers touched:** `shared` (setting type and default, the decision function, dictionary keys); `main` (persistence and default merge in `settings.ts`, only if Q1 picks `settings.json`); `renderer` (`MessageList.tsx` `renderTool` and the draft block, `ToolCard.tsx` untouched or a folded variant, `SettingsDialog.tsx`). No coordinator change.
- **Security / privacy:** no new data, no new flow, no tool, no `ToolRisk`. Risk: hiding work makes it easier not to notice what an agent did; mitigated by BR-2, BR-3, the audit trail and the summary line (Q3). No `docs/security/` change unless Q4 hides denied calls.
- **Performance / platform:** folding reduces DOM for long runs; the decision must be computed per render without re-walking the whole history more than `MessageList` already does (it builds a result map with `useMemo`).
- **Spec 041:** if 041 lets Alma change settings from the chat, this setting is one more it can change; Q1 affects whether the coordinator can reach it.

### 7.1 Specs to amend (later, in the implementation PR)
| Spec | Under this spec |
|---|---|
| 006 settings (AC-1.1 defaults, AC-9.x General tab) | The new setting, its default and its place (Q1, Q2) |
| 002 chat | Tool cards are folded when the setting is off (§5) |
| 010 Telegram AC-3.3 | Only if Q6 decides the placeholder follows the setting |

## 8. Open Questions
- [x] Q1 Where the setting lives. Recommended: `settings.json` (for example `chat.showToolActivity`), so every window agrees, it survives reinstalling the renderer cache, and spec 041 can change it from the chat. Option: per-window `localStorage` like the sound and motion preferences (006 AC-9.4), then 041 cannot reach it. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q2 Where the switch appears. Recommended: the General tab, under a new "Chat" group (`settings.chat.title`), to avoid a sixteenth tab. Options: a new "Chat" tab; also a quick toggle in the conversation header. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q3 Hidden entirely or one summary line. Recommended: one collapsed summary line per assistant message ("Used 12 tools") that expands in place, plus one live line while tools run; nothing hidden without a trace. Options: hidden entirely (no line); one line per run instead of per message; the line also lists tool names. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q4 What else stays visible with the switch off. Recommended: denied calls stay visible (something the person may have expected did not happen) and person-facing output stays visible (generated pictures, the saved-note link), while the rest of those cards fold. Options: hide denied calls by the person (they already know); fold person-facing output too; hide only `read`-risk tools and keep every write, command and publish visible. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q5 Reach of the setting. Recommended: every desktop `MessageList` (main chat, company conversations, vault chat panel) and nested subagent runs. Options: main chat only; leave subagent cards always drawn. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q6 Telegram's "Pensando… (tool name)" placeholder. Recommended: unchanged (one edited line, already compact). Options: show only "Pensando…" with no tool name when the switch is off; a separate Telegram switch. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q7 Confirm the direction given with the request: with the switch off, a call waiting for approval and a failed call are always drawn in full (BR-2, BR-3). Recommended: confirm. Option: failed calls fold too, with a red mark on the summary line. **Decided (owner, 2026-11-28): the recommended option.**
