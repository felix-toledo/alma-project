import { useEffect, useRef, useState } from 'react'
import type { BrowserBarState, BrowserPanelApi } from '../../../shared/browser/bar'
import { fractionFromWidth, initialExpanded, PANEL, type PanelLayout, panelLayout, type Rect, shortcutFor, slotToReport, type ViewFacts, widthForKey } from '../../../shared/browser/dock'
import { playUISound, useUISound } from '../umbra/useUISound'

/** The sidebar's width in `.app` (styles.css); the panel and the chat share what is right of it. */
const SIDEBAR_WIDTH = 260
const api = (): BrowserPanelApi => window.desktop.browser.panel

/** A modal of Alma outside the panel: the page view paints above the DOM, so it must be hidden while one is open (BR-3). */
function useModalOpen(): boolean {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const check = (): void => setOpen([...document.querySelectorAll('[aria-modal="true"]')].some((el) => !el.closest('.browser-dock')))
    check()
    const observer = new MutationObserver(check)
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-modal'] })
    return () => observer.disconnect()
  }, [])
  return open
}

const reducedMotion = (motionOn: boolean): boolean => !motionOn || window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Everything the app needs to dock the browser (spec 055): its state, its size, whether it is expanded, and what is drawn over its slot. */
export function useBrowserPanel() {
  const { browserPanel: stored, setBrowserPanel, motion } = useUISound()
  const [state, setState] = useState<BrowserBarState | null>(null)
  const [appWidth, setAppWidth] = useState(() => window.innerWidth)
  const [expanded, setExpanded] = useState(true)
  const [dragFraction, setDragFraction] = useState<number | null>(null)
  const [settled, setSettled] = useState(false)
  const modalOpen = useModalOpen()
  const open = state !== null
  const wasOpen = useRef(false)

  useEffect(() => {
    let live = true
    void api().state().then((initial) => live && setState(initial))
    const off = api().onState(setState)
    return () => {
      live = false
      off()
    }
  }, [])

  // `.app` fills the window, so the window's width is the app's.
  useEffect(() => {
    const onResize = (): void => setAppWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // A session starts: the panel opens expanded, or as a rail in a window too narrow for both (AC-2.3); it fades in and is reported only after (AC-7.2).
  useEffect(() => {
    if (open && !wasOpen.current) {
      setExpanded(initialExpanded(appWidth - SIDEBAR_WIDTH))
      setSettled(reducedMotion(motion))
      playUISound('page-transition')
    }
    if (!open) setSettled(false)
    wasOpen.current = open
  }, [open, appWidth, motion])

  // The fade ends the opening (`onAnimationEnd` of the panel); this is the net for a window where it never runs.
  useEffect(() => {
    if (!open) return
    const timer = setTimeout(() => setSettled(true), 600)
    return () => clearTimeout(timer)
  }, [open])

  const fraction = dragFraction ?? stored
  const layout: PanelLayout | null = open ? panelLayout({ windowWidth: appWidth, areaWidth: appWidth - SIDEBAR_WIDTH, fraction, expanded }) : null
  const width = layout?.mode === 'side' ? layout.width : 0
  const limits = { min: PANEL.minPanel, max: Math.max(PANEL.minPanel, appWidth - SIDEBAR_WIDTH - PANEL.minChat), fallback: Math.round(appWidth * PANEL.defaultFraction) }

  const setWidth = (next: number, commit: boolean): void => {
    const value = fractionFromWidth(next, appWidth)
    if (commit) {
      setDragFraction(null)
      setBrowserPanel(value)
    } else setDragFraction(value)
  }
  const keyWidth = (key: 'ArrowLeft' | 'ArrowRight' | 'Home'): void => setWidth(widthForKey(width, key, { ...limits, fallback: Math.min(limits.max, Math.max(limits.min, limits.fallback)) }), true)

  // Ctrl+L and F6 from the DOM side, Alt+Left and Alt+Right too; the page's side is taken in main (AC-6.1).
  useEffect(() => {
    if (!open || layout?.mode === 'rail') return
    const onKey = (event: KeyboardEvent): void => {
      const shortcut = shortcutFor({ type: event.type === 'keydown' ? 'keyDown' : 'keyUp', key: event.key, control: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey })
      if (!shortcut) return
      event.preventDefault()
      if (shortcut === 'address') window.dispatchEvent(new CustomEvent('browser-dock:focus-address'))
      else if (shortcut === 'toggle-focus') api().focusPage()
      else if (shortcut === 'back') api().back()
      else api().forward()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, layout?.mode])

  useEffect(() => api().onFocusAddress(() => window.dispatchEvent(new CustomEvent('browser-dock:focus-address'))), [])
  useEffect(() => api().onFocusChat(() => document.querySelector<HTMLElement>('[data-chat-composer]')?.focus()), [])

  const facts: ViewFacts = { expanded: layout?.mode !== 'rail' && open, hasPage: !!state?.address, modalOpen, dragging: dragFraction !== null }
  return { state, layout, width, expanded, setExpanded, limits, setWidth, keyWidth, facts, settled, setSettled, appWidth }
}

/** Reports the slot to main: at most once per animation frame, and only when it changed (AC-3.1, AC-3.3). */
export function useSlotReporter(slotRef: React.RefObject<HTMLElement | null>, facts: ViewFacts, active: boolean): void {
  const { expanded, hasPage, modalOpen, dragging } = facts
  useEffect(() => {
    const el = slotRef.current
    if (!active || !el) {
      api().setSlot(null)
      return
    }
    let frame = 0
    let last = ''
    const report = (): void => {
      frame = 0
      const box = el.getBoundingClientRect()
      const rect: Rect = { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }
      const slot = slotToReport({ expanded, hasPage, modalOpen, dragging }, rect)
      const key = JSON.stringify(slot)
      if (key === last) return
      last = key
      api().setSlot(slot)
    }
    const schedule = (): void => {
      if (!frame) frame = requestAnimationFrame(report)
    }
    const observer = new ResizeObserver(schedule)
    observer.observe(el)
    window.addEventListener('resize', schedule)
    schedule()
    return () => {
      if (frame) cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [slotRef, active, expanded, hasPage, modalOpen, dragging])
}
