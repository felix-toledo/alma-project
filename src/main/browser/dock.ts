// The dock controller (spec 055): the page view's place inside the main window, decided from the slot the renderer reports and the window's own facts.
// No `electron` import: the Electron shell (window.ts) implements `DockHost`, the tests fake it.
import type { BrowserBarState } from '../../shared/browser/bar'
import { pageViewShown, type Rect, showOnOpen, SlotSchema, slotToBounds } from '../../shared/browser/dock'

export interface DockHost {
  attach(): void
  detach(): void
  /** `null` hides the view. */
  setBounds(bounds: Rect | null): void
  windowFacts(): { visible: boolean; minimized: boolean; content: { width: number; height: number }; zoom: number }
  showInactive(): void
  sendState(state: BrowserBarState | null): void
  focusAddress(): void
  focusChat(): void
  focusPage(): void
}

export class PanelDock {
  private slot: Rect | null = null
  private closed = false

  constructor(private readonly host: DockHost) {}

  open(initial: BrowserBarState): void {
    this.host.attach()
    // A window hidden in the tray is shown without taking focus; a minimized one is left alone (AC-1.3).
    if (showOnOpen(this.host.windowFacts()) === 'show-inactive') this.host.showInactive()
    this.host.sendState(initial)
  }

  setState(state: BrowserBarState): void {
    if (!this.closed) this.host.sendState(state)
  }

  /** The renderer's slot, in CSS pixels. Anything that is not a valid slot changes nothing (AC-3.3). */
  setSlot(raw: unknown): void {
    const parsed = SlotSchema.safeParse(raw)
    if (!parsed.success || this.closed) return
    this.slot = parsed.data
    this.refresh()
  }

  /** The window moved, resized, hid or came back: the view follows (AC-2.4, AC-3.4). */
  refresh(): void {
    if (this.closed) return
    const facts = this.host.windowFacts()
    const bounds = this.slot ? slotToBounds(this.slot, facts.zoom, facts.content) : null
    this.host.setBounds(bounds && pageViewShown({ slotShown: true, windowVisible: facts.visible, minimized: facts.minimized }) ? bounds : null)
  }

  /** Watch Mode's fact: the page view is shown (BR-6). */
  windowFacts(): { visible: boolean; minimized: boolean } {
    const facts = this.host.windowFacts()
    const slotShown = !this.closed && this.slot !== null && slotToBounds(this.slot, facts.zoom, facts.content) !== null
    return { visible: pageViewShown({ slotShown, windowVisible: facts.visible, minimized: facts.minimized }), minimized: facts.minimized }
  }

  focusAddress(): void {
    this.host.focusAddress()
  }

  focusChat(): void {
    this.host.focusChat()
  }

  focusPage(): void {
    this.host.focusPage()
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.host.setBounds(null)
    this.host.detach()
    this.host.sendState(null)
  }
}
