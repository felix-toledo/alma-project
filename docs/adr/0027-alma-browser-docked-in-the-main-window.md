---
status: proposed
---

# Alma's browser is docked inside the main window: the page is a native view over a panel region, the bar is React in the main renderer

The page of Alma's browser (specs [036](../../.specify/specs/036-alma-browser-read-only/spec.md), [037](../../.specify/specs/037-alma-browser-session-and-actions/spec.md)) stops living in a separate operating-system window. For an attended run, the `WebContentsView` that holds the page is added to the **main window's** `contentView`, and main sizes it to a rectangle that the main renderer reports over IPC: the slot of a panel docked on the right of the chat. The bar (address box, back, forward, reload, status line, Stop, Take control, the cards) is a React component of the main renderer that uses the existing `window.desktop` bridge. There is no second renderer view and no second preload. Unattended runs keep what they have today: a hidden window, no UI. Decided on 2026-12-03 by the owner's request ("the browser must show inside Alma's own UI, docked on the right, like a side panel next to the chat") and recorded as spec [055](../../.specify/specs/055-alma-browser-docked-panel/spec.md). It amends only *where the view is attached* in [ADR 0026](0026-alma-browser-in-process-in-main.md); the in-process engine, the session, the debugger and every site rule of that decision stand. `proposed` until the code lands.

## Why

The owner tested the separate window and asked for two changes: to type addresses himself, and for the browser to look like part of Alma. A docked panel next to the chat is what makes "watch her work while the conversation goes on" natural, and it removes the second window that could hide behind other apps (which Watch Mode, 037 AC-1.11, then had to treat as "not visible").

## Considered options

- **The page view in the main window, the bar as React in the main renderer (chosen).** One renderer for every Alma surface: the theme, the language, the sounds, the focus manager and the dictionaries come for free, and the panel can be resized by a splitter that lives in the same DOM as the chat. The cost is that a native view always paints above the DOM, so the renderer must hide it whenever something of Alma has to be drawn over its slot (a modal, a splitter drag).
- **The page view and a second `WebContentsView` for the bar, both over the main window.** Rejected: it is today's design moved into the main window. It keeps a second preload, a second bridge, a second set of sender checks, its own theme and language plumbing, and two overlapping native views fighting for focus and z-order; the splitter could not be part of the chat's layout.
- **Keep the separate window and add an address box to its bar.** Rejected by the owner: the second request is that the browser live inside Alma.
- **An `<iframe>` or `<embed>` of the page in the DOM.** Rejected: many sites forbid framing, and the page would run in the app's own renderer process with no isolation, which breaks 036 AC-3.9.
- **`<webview>`.** Rejected as in ADR 0026: discouraged by Electron and forbidden by `will-attach-webview`.
- **`BrowserView`.** Deprecated in favor of `WebContentsView`.
- **Streaming pictures of the page into the DOM.** Rejected: no real input, latency, and a screenshot of every frame.

## Consequences

- **A native view paints above the DOM.** The renderer reports a slot rectangle, or `null`, and main shows the view only when the slot is not `null`, the main window is visible and not minimized. The renderer reports `null` when the panel is collapsed, no page has loaded, a modal of Alma is open or the splitter is being dragged (a drag that passes over a native view loses its mouse events).
- **Watch Mode maps to the same fact.** "The window is visible to the person" (037 BR-16) becomes "the page view is visible": panel expanded, page loaded, no modal, main window visible and not minimized.
- **Focus lives in two web contents.** Keys typed in the page never reach the chat's DOM. Main listens to the page's `before-input-event` for a short, fixed list of shortcuts (`Ctrl+L`, `F6`, `Alt+Left`, `Alt+Right`) and forwards them to the renderer; everything else belongs to the page. The keys Alma sends (037 AC-1.4) cannot form these shortcuts.
- **IPC trust moves.** The bar's own sender check (an `event.sender === bar.webContents` per window) is replaced by the main window's existing `isTrusted` check on a fixed set of `browserpanel:*` channels, validated with Zod. The page, which has no preload, still cannot reach any channel.
- **Coordinates need care.** The renderer reports CSS pixels; main multiplies by the window's zoom factor, rounds, and clamps the rectangle inside the window's content area.
- **The first page is not a white flash.** Until a page has loaded, the slot shows an Alma placeholder and the view stays hidden.
- **A person-typed address is a navigation, not a message.** It goes through the same request filter and entry rules as every other navigation; it is never sent to the model, never audited beyond the host, and never turned into a search (spec 055 BR-4). No search engine is involved, so no third party sees it.
- **Unattended runs are unchanged.** Their view lives in a hidden window and never touches the main window (036 AC-6.2).
- **To verify with a real window** (spec 055 plan, V-13 to V-16): a screenshot (`Page.captureScreenshot`) of a view whose slot is `null`; that `before-input-event` fires for physical keys and not for the ones the debugger injects; that the view does not flash when it is shown after the panel's opening animation; that high-DPI and zoomed windows keep the view and the slot aligned.
