// The pure rules of Alma's docked browser panel (spec 055): sizing, what the page view shows, the typed address, history flags, shortcuts and the panel's commands.
// No electron, no node: main and the renderer both use it.
import { z } from 'zod'
import { checkUrl } from './url'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export const PANEL = { defaultFraction: 0.45, minPanel: 360, minChat: 360, sideBySideMin: 720, step: 24, splitterHit: 12 } as const

// The stored fraction stays in a range where the pixel limits below can always be met.
const FRACTION_MIN = 0.2
const FRACTION_MAX = 0.8
const finite = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0)

/** AC-2.2: anything that is not a number in range reads as the default. */
export function clampFraction(stored: unknown): number {
  return typeof stored === 'number' && Number.isFinite(stored) && stored >= FRACTION_MIN && stored <= FRACTION_MAX ? stored : PANEL.defaultFraction
}

export function fractionFromWidth(width: number, windowWidth: number): number {
  if (!(windowWidth > 0) || !Number.isFinite(width)) return PANEL.defaultFraction
  return Math.round(Math.min(FRACTION_MAX, Math.max(FRACTION_MIN, width / windowWidth)) * 10000) / 10000
}

/** The panel is on the right, so Left widens it and Right narrows it. */
export function widthForKey(current: number, key: 'ArrowLeft' | 'ArrowRight' | 'Home', limits: { min: number; max: number; fallback: number }): number {
  const next = key === 'Home' ? limits.fallback : current + (key === 'ArrowLeft' ? PANEL.step : -PANEL.step)
  return Math.min(limits.max, Math.max(limits.min, next))
}

export type PanelLayout = { mode: 'side'; width: number } | { mode: 'cover'; width: number } | { mode: 'rail' }

/** AC-2.1, AC-2.3: `areaWidth` is the space right of the sidebar. */
export function panelLayout(input: { windowWidth: number; areaWidth: number; fraction: number; expanded: boolean }): PanelLayout {
  if (!input.expanded) return { mode: 'rail' }
  const area = Math.floor(finite(input.areaWidth))
  if (area < PANEL.sideBySideMin) return { mode: 'cover', width: area }
  const wanted = Math.round(finite(input.windowWidth) * clampFraction(input.fraction))
  return { mode: 'side', width: Math.min(area - PANEL.minChat, Math.max(PANEL.minPanel, wanted)) }
}

export const initialExpanded = (areaWidth: number): boolean => areaWidth >= PANEL.sideBySideMin

export interface ViewFacts {
  expanded: boolean
  hasPage: boolean
  modalOpen: boolean
  dragging: boolean
}

/** The renderer's half of AC-3.1: the slot, or `null` when the page view must be hidden. */
export function slotToReport(facts: ViewFacts, rect: Rect): Rect | null {
  return facts.expanded && facts.hasPage && !facts.modalOpen && !facts.dragging ? rect : null
}

export function placeholderFor(facts: ViewFacts): 'waiting' | 'paused' | null {
  if (!facts.expanded) return null
  if (!facts.hasPage) return 'waiting'
  return facts.modalOpen || facts.dragging ? 'paused' : null
}

/** Main's half of AC-3.1, and what Watch Mode means (BR-6). */
export function pageViewShown(facts: { slotShown: boolean; windowVisible: boolean; minimized: boolean }): boolean {
  return facts.slotShown && facts.windowVisible && !facts.minimized
}

const whole = z.number().int().nonnegative().max(100000)
export const SlotSchema = z.object({ x: whole, y: whole, width: whole, height: whole }).strict().nullable()

/** AC-3.3: CSS pixels to the window's units (scaled by zoom, rounded), clamped inside the content; `null` when nothing remains. */
export function slotToBounds(slot: Rect, zoom: number, content: { width: number; height: number }): Rect | null {
  const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const x = Math.min(Math.round(slot.x * scale), content.width)
  const y = Math.min(Math.round(slot.y * scale), content.height)
  const width = Math.min(Math.round(slot.width * scale), content.width - x)
  const height = Math.min(Math.round(slot.height * scale), content.height - y)
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

/** AC-1.3: a hidden main window is shown without taking focus; a minimized one is left alone. */
export function showOnOpen(facts: { visible: boolean; minimized: boolean }): 'show-inactive' | 'leave' {
  return !facts.visible && !facts.minimized ? 'show-inactive' : 'leave'
}

export type TypedAddress = { ok: true; url: string } | { ok: false; reason: 'empty' | 'not-an-address' | 'scheme' | 'windows-path' | 'malformed' }

const HOSTPORT = /^[^\s/?#:[]+:\d+(?:[/?#]|$)/
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const NAME = /^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}[\p{L}\p{N}-]*$/u
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/
const IPV6 = /^\[[0-9a-f:.]+\]$/i

/** AC-4.3 to AC-4.5: `https://` goes only in front of host-like text; a bare word is never a search. */
export function normalizeTypedAddress(raw: string): TypedAddress {
  const text = raw.trim()
  if (!text) return { ok: false, reason: 'empty' }
  if (/^[a-zA-Z]:[\\/]/.test(text)) return { ok: false, reason: 'windows-path' }
  const withScheme = SCHEME.test(text) && !HOSTPORT.test(text)
  if (!withScheme) {
    if (/\s/.test(text)) return { ok: false, reason: 'not-an-address' }
    const host = text.split(/[/?#]/, 1)[0].replace(/:\d+$/, '')
    if (!NAME.test(host) && !IPV4.test(host) && !IPV6.test(host)) return { ok: false, reason: 'not-an-address' }
  }
  const checked = checkUrl(withScheme ? text : `https://${text}`)
  return checked.ok ? { ok: true, url: checked.url.href } : { ok: false, reason: checked.reason }
}

export interface AddressBoxState {
  text: string
  current: string
  editing: boolean
}
export type AddressBoxEvent = { type: 'page'; address: string } | { type: 'edit'; text: string } | { type: 'escape' } | { type: 'submit' }

/** AC-4.1: the page's address never overwrites what the person is typing. */
export function addressBox(state: AddressBoxState, event: AddressBoxEvent): { state: AddressBoxState; submit?: string; focusPage?: true } {
  switch (event.type) {
    case 'page':
      return { state: { ...state, current: event.address, text: state.editing ? state.text : event.address } }
    case 'edit':
      return { state: { ...state, text: event.text, editing: true } }
    case 'escape':
      return { state: { ...state, text: state.current, editing: false }, focusPage: true }
    case 'submit':
      return state.text.trim() ? { state: { ...state, editing: false }, submit: state.text } : { state }
  }
}

const BLANK = 'about:blank'

/** AC-4.8: never back to the initial blank document. */
export function historyFlags(urls: string[], index: number): { canBack: boolean; canForward: boolean } {
  if (!Number.isInteger(index) || index < 0 || index >= urls.length) return { canBack: false, canForward: false }
  const first = urls[0] === BLANK ? 1 : 0
  return { canBack: index > first, canForward: index < urls.length - 1 }
}

export function navControls(s: { callRunning: boolean; personHasIt: boolean; loadingByPerson: boolean; canBack: boolean; canForward: boolean }): {
  address: boolean
  back: boolean
  forward: boolean
  reload: 'reload' | 'stop-loading'
  reloadEnabled: boolean
} {
  const free = !s.callRunning || s.personHasIt
  return { address: free, back: free && s.canBack, forward: free && s.canForward, reload: s.loadingByPerson ? 'stop-loading' : 'reload', reloadEnabled: free || s.loadingByPerson }
}

export function isInsecure(address: string): boolean {
  try {
    return new URL(address).protocol === 'http:'
  } catch {
    return false
  }
}

export type PanelShortcut = 'address' | 'toggle-focus' | 'back' | 'forward'

/** AC-6.1: exactly four shortcuts are taken from the page. */
export function shortcutFor(input: { type: string; key: string; control: boolean; alt: boolean; shift: boolean; meta: boolean }): PanelShortcut | null {
  if (input.type !== 'keyDown' || input.meta) return null
  if (input.control && !input.alt && !input.shift && input.key.toLowerCase() === 'l') return 'address'
  if (!input.control && !input.alt && input.key === 'F6') return 'toggle-focus'
  if (input.alt && !input.control && !input.shift && input.key === 'ArrowLeft') return 'back'
  if (input.alt && !input.control && !input.shift && input.key === 'ArrowRight') return 'forward'
  return null
}

/** One schema for every channel of the panel (AC-5.3). */
export const PanelCommandSchema = z.discriminatedUnion('cmd', [
  z.object({ cmd: z.enum(['stop', 'take', 'give', 'close', 'back', 'forward', 'reload', 'stop-loading', 'focus-page']) }),
  z.object({ cmd: z.enum(['answer-entry', 'answer-keep']), value: z.boolean() }),
  z.object({ cmd: z.literal('navigate'), address: z.string().max(4096) }),
  z.object({ cmd: z.literal('slot'), slot: SlotSchema })
])
export type PanelCommand = z.infer<typeof PanelCommandSchema>
