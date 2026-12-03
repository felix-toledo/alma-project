// Spec 055: the pure rules of Alma's docked browser panel (src/shared/browser/dock.ts).
import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'
import { patchFromPrefs, prefsFromPatch, readBrowserPanel, type WindowPrefs } from '../src/shared/ui-prefs'
import {
  addressBox,
  clampFraction,
  fractionFromWidth,
  historyFlags,
  initialExpanded,
  isInsecure,
  navControls,
  normalizeTypedAddress,
  PANEL,
  PanelCommandSchema,
  pageViewShown,
  panelLayout,
  placeholderFor,
  shortcutFor,
  showOnOpen,
  SlotSchema,
  slotToBounds,
  slotToReport,
  widthForKey
} from '../src/shared/browser/dock'

const layout = (windowWidth: number, fraction: number = PANEL.defaultFraction, expanded = true, areaWidth = windowWidth - 260) => panelLayout({ windowWidth, areaWidth, fraction, expanded })

describe('the panel size', () => {
  it('AC-2.1 panelLayout: 45% by default, never under 360, the chat never under 360', () => {
    expect(layout(1280)).toEqual({ mode: 'side', width: 576 })
    expect(layout(1920)).toEqual({ mode: 'side', width: 864 })
    // 980: the area is 720, so the chat keeps 360 and the panel 360 exactly
    expect(layout(980)).toEqual({ mode: 'side', width: 360 })
    expect(layout(1280, 0.8)).toEqual({ mode: 'side', width: 660 })
    expect(layout(1280, 0.2)).toEqual({ mode: 'side', width: 360 })
    for (const absurd of [0, Number.NaN, -5, Number.POSITIVE_INFINITY]) {
      const result = layout(absurd, absurd, true, absurd)
      expect(result.mode).not.toBe('side')
    }
  })

  it('AC-2.2 splitter keys and the stored fraction', () => {
    for (const bad of [undefined, null, Number.NaN, '0.5', -1, 0, 5, Number.POSITIVE_INFINITY, {}]) expect(clampFraction(bad)).toBe(PANEL.defaultFraction)
    expect(clampFraction(0.5)).toBe(0.5)
    expect(fractionFromWidth(576, 1280)).toBeCloseTo(0.45, 3)
    expect(fractionFromWidth(1, 1280)).toBeGreaterThan(0)
    expect(fractionFromWidth(5000, 1280)).toBeLessThan(1)
    expect(fractionFromWidth(100, 0)).toBe(PANEL.defaultFraction)
    const limits = { min: 360, max: 660, fallback: 576 }
    expect(widthForKey(500, 'ArrowLeft', limits)).toBe(524)
    expect(widthForKey(500, 'ArrowRight', limits)).toBe(476)
    expect(widthForKey(500, 'Home', limits)).toBe(576)
    expect(widthForKey(650, 'ArrowLeft', limits)).toBe(660)
    expect(widthForKey(370, 'ArrowRight', limits)).toBe(360)
  })

  it('AC-2.3 a narrow window gives a rail, expanded a cover', () => {
    expect(layout(979, 0.45, false)).toEqual({ mode: 'rail' })
    expect(layout(979, 0.45, true)).toEqual({ mode: 'cover', width: 719 })
    expect(layout(980, 0.45, true).mode).toBe('side')
    expect(layout(1920, 0.45, false)).toEqual({ mode: 'rail' })
    expect(initialExpanded(719)).toBe(false)
    expect(initialExpanded(720)).toBe(true)
  })

  it('AC-2.4 the layout is recomputed on resize', () => {
    expect(layout(1280).mode).toBe('side')
    expect(layout(900)).toEqual({ mode: 'cover', width: 640 })
    expect(layout(1280)).toEqual(layout(1280))
  })
})

describe('what the page view shows', () => {
  const ok = { expanded: true, hasPage: true, modalOpen: false, dragging: false }
  const rect = { x: 10, y: 20, width: 300, height: 400 }

  it('AC-3.1 the page view is shown only when all conditions hold', () => {
    expect(slotToReport(ok, rect)).toEqual(rect)
    for (const key of ['expanded', 'hasPage'] as const) expect(slotToReport({ ...ok, [key]: false }, rect)).toBeNull()
    for (const key of ['modalOpen', 'dragging'] as const) expect(slotToReport({ ...ok, [key]: true }, rect)).toBeNull()
    expect(pageViewShown({ slotShown: true, windowVisible: true, minimized: false })).toBe(true)
    expect(pageViewShown({ slotShown: false, windowVisible: true, minimized: false })).toBe(false)
    expect(pageViewShown({ slotShown: true, windowVisible: false, minimized: false })).toBe(false)
    expect(pageViewShown({ slotShown: true, windowVisible: true, minimized: true })).toBe(false)
  })

  it('AC-2.5 dragging hides the page view', () => {
    expect(slotToReport({ ...ok, dragging: true }, rect)).toBeNull()
    expect(slotToReport({ ...ok, dragging: false }, rect)).toEqual(rect)
  })

  it('AC-3.2 placeholderFor', () => {
    expect(placeholderFor({ ...ok, hasPage: false })).toBe('waiting')
    expect(placeholderFor({ ...ok, modalOpen: true })).toBe('paused')
    expect(placeholderFor({ ...ok, dragging: true })).toBe('paused')
    expect(placeholderFor(ok)).toBeNull()
    expect(placeholderFor({ ...ok, expanded: false, hasPage: false })).toBeNull()
  })

  it('AC-3.3 slot validation, zoom and clamp', () => {
    expect(SlotSchema.safeParse(null).success).toBe(true)
    expect(SlotSchema.safeParse({ x: 0, y: 0, width: 10, height: 10 }).success).toBe(true)
    for (const bad of [{ x: -1, y: 0, width: 1, height: 1 }, { x: Number.NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 1 }, { x: 0.5, y: 0, width: 1, height: 1 }, { x: '1', y: 0, width: 1, height: 1 }, [1, 2, 3, 4], 'x', 5, { x: 0, y: 0, width: 1 }]) {
      expect(SlotSchema.safeParse(bad).success).toBe(false)
    }
    const content = { width: 1000, height: 800 }
    expect(slotToBounds({ x: 100, y: 50, width: 400, height: 300 }, 1, content)).toEqual({ x: 100, y: 50, width: 400, height: 300 })
    expect(slotToBounds({ x: 100, y: 50, width: 400, height: 300 }, 1.25, content)).toEqual({ x: 125, y: 63, width: 500, height: 375 })
    expect(slotToBounds({ x: 900, y: 0, width: 500, height: 5000 }, 1, content)).toEqual({ x: 900, y: 0, width: 100, height: 800 })
    expect(slotToBounds({ x: 1200, y: 0, width: 100, height: 100 }, 1, content)).toBeNull()
    expect(slotToBounds({ x: 0, y: 0, width: 0, height: 100 }, 1, content)).toBeNull()
    expect(slotToBounds({ x: 10, y: 10, width: 10, height: 10 }, Number.NaN, content)).toEqual({ x: 10, y: 10, width: 10, height: 10 })
  })

  it('AC-1.3 showOnOpen', () => {
    expect(showOnOpen({ visible: false, minimized: false })).toBe('show-inactive')
    expect(showOnOpen({ visible: false, minimized: true })).toBe('leave')
    expect(showOnOpen({ visible: true, minimized: true })).toBe('leave')
    expect(showOnOpen({ visible: true, minimized: false })).toBe('leave')
  })
})

describe('the typed address', () => {
  it('AC-4.3 normalizeTypedAddress adds https only to host-like text', () => {
    const url = (raw: string) => {
      const result = normalizeTypedAddress(raw)
      return result.ok ? result.url : result
    }
    expect(url('example.com')).toBe('https://example.com/')
    expect(url('  example.com  ')).toBe('https://example.com/')
    expect(url('example.com:8080/a?b#c')).toBe('https://example.com:8080/a?b#c')
    expect(url('1.2.3.4')).toBe('https://1.2.3.4/')
    expect(url('[::1]')).toBe('https://[::1]/')
    expect(url('http://x.example')).toBe('http://x.example/')
    expect(url('HTTPS://X.EXAMPLE')).toBe('https://x.example/')
    expect(url('example.com')).not.toMatch(/^http:/)
  })

  it('AC-4.4 a bare word is not an address', () => {
    for (const raw of ['hello', 'localhost', 'localhost:3000', 'two words', 'what is 2.5 times 3', '.', 'example.', '2.5', 'a b.com']) {
      expect(normalizeTypedAddress(raw), raw).toEqual({ ok: false, reason: 'not-an-address' })
    }
  })

  it('AC-4.5 other schemes and Windows paths are refused', () => {
    for (const raw of ['javascript:alert(1)', 'file:///c:/x', 'data:text/html,x', 'blob:https://x/y', 'ftp://x', 'chrome://x', 'devtools://x', 'view-source:https://x', 'about:blank', 'mailto:a@b.c']) {
      expect(normalizeTypedAddress(raw), raw).toEqual({ ok: false, reason: 'scheme' })
    }
    expect(normalizeTypedAddress('C:\\x')).toEqual({ ok: false, reason: 'windows-path' })
    expect(normalizeTypedAddress('')).toEqual({ ok: false, reason: 'empty' })
    expect(normalizeTypedAddress('   ')).toEqual({ ok: false, reason: 'empty' })
    expect(normalizeTypedAddress('http://a b')).toEqual({ ok: false, reason: 'malformed' })
  })

  it('AC-4.1 the address box', () => {
    const idle = { text: 'https://a.example/', current: 'https://a.example/', editing: false }
    expect(addressBox(idle, { type: 'page', address: 'https://b.example/' }).state).toEqual({ text: 'https://b.example/', current: 'https://b.example/', editing: false })
    const typing = addressBox(idle, { type: 'edit', text: 'exa' }).state
    expect(typing).toEqual({ text: 'exa', current: 'https://a.example/', editing: true })
    expect(addressBox(typing, { type: 'page', address: 'https://b.example/' }).state).toEqual({ text: 'exa', current: 'https://b.example/', editing: true })
    expect(addressBox(typing, { type: 'escape' })).toEqual({ state: { text: 'https://a.example/', current: 'https://a.example/', editing: false }, focusPage: true })
    const submitted = addressBox(typing, { type: 'submit' })
    expect(submitted.submit).toBe('exa')
    expect(submitted.state.editing).toBe(false)
    const empty = addressBox({ text: '  ', current: 'https://a.example/', editing: true }, { type: 'submit' })
    expect(empty.submit).toBeUndefined()
  })
})

describe('history and controls', () => {
  it('AC-4.8 historyFlags', () => {
    expect(historyFlags(['about:blank'], 0)).toEqual({ canBack: false, canForward: false })
    expect(historyFlags(['https://a/'], 0)).toEqual({ canBack: false, canForward: false })
    expect(historyFlags(['about:blank', 'https://a/'], 1)).toEqual({ canBack: false, canForward: false })
    expect(historyFlags(['about:blank', 'https://a/', 'https://b/'], 2)).toEqual({ canBack: true, canForward: false })
    expect(historyFlags(['about:blank', 'https://a/', 'https://b/'], 1)).toEqual({ canBack: false, canForward: true })
    expect(historyFlags(['https://a/', 'https://b/'], 1)).toEqual({ canBack: true, canForward: false })
    expect(historyFlags(['https://a/'], 5)).toEqual({ canBack: false, canForward: false })
    expect(historyFlags(['https://a/'], -1)).toEqual({ canBack: false, canForward: false })
  })

  it('AC-4.9 navControls', () => {
    const base = { callRunning: false, personHasIt: false, loadingByPerson: false, canBack: true, canForward: true }
    expect(navControls({ ...base, callRunning: true })).toEqual({ address: false, back: false, forward: false, reload: 'reload', reloadEnabled: false })
    expect(navControls({ ...base, callRunning: true, personHasIt: true })).toEqual({ address: true, back: true, forward: true, reload: 'reload', reloadEnabled: true })
    expect(navControls({ ...base, canBack: false, canForward: false })).toEqual({ address: true, back: false, forward: false, reload: 'reload', reloadEnabled: true })
  })

  it('AC-4.10 reload becomes stop loading', () => {
    expect(navControls({ callRunning: false, personHasIt: false, loadingByPerson: true, canBack: false, canForward: false })).toMatchObject({ reload: 'stop-loading', reloadEnabled: true })
  })

  it('AC-4.11 isInsecure', () => {
    expect(isInsecure('http://a.example/')).toBe(true)
    expect(isInsecure('HTTP://a.example/')).toBe(true)
    expect(isInsecure('https://a.example/')).toBe(false)
    expect(isInsecure('')).toBe(false)
    expect(isInsecure('not an address')).toBe(false)
  })
})

describe('keys and commands', () => {
  const key = (k: string, over: Partial<Parameters<typeof shortcutFor>[0]> = {}) => shortcutFor({ type: 'keyDown', key: k, control: false, alt: false, shift: false, meta: false, ...over })

  it('AC-6.1 shortcutFor takes exactly four shortcuts', () => {
    expect(key('l', { control: true })).toBe('address')
    expect(key('L', { control: true })).toBe('address')
    expect(key('F6')).toBe('toggle-focus')
    expect(key('ArrowLeft', { alt: true })).toBe('back')
    expect(key('ArrowRight', { alt: true })).toBe('forward')
    expect(key('l', { control: true, alt: true })).toBeNull()
    expect(key('ArrowUp', { alt: true })).toBeNull()
    expect(key('w', { control: true })).toBeNull()
    expect(key('l')).toBeNull()
    expect(key('l', { control: true, type: 'keyUp' })).toBeNull()
    expect(key('l', { meta: true })).toBeNull()
    expect(key('ArrowLeft')).toBeNull()
  })

  it('AC-5.3 PanelCommandSchema', () => {
    for (const cmd of ['stop', 'take', 'give', 'close', 'back', 'forward', 'reload', 'stop-loading', 'focus-page']) expect(PanelCommandSchema.safeParse({ cmd }).success, cmd).toBe(true)
    expect(PanelCommandSchema.safeParse({ cmd: 'answer-entry', value: true }).success).toBe(true)
    expect(PanelCommandSchema.safeParse({ cmd: 'answer-keep', value: false }).success).toBe(true)
    expect(PanelCommandSchema.safeParse({ cmd: 'navigate', address: 'example.com' }).success).toBe(true)
    expect(PanelCommandSchema.safeParse({ cmd: 'slot', slot: null }).success).toBe(true)
    expect(PanelCommandSchema.safeParse({ cmd: 'slot', slot: { x: 1, y: 2, width: 3, height: 4 } }).success).toBe(true)
    for (const bad of [{ cmd: 'format' }, {}, null, 'stop', { cmd: 'navigate' }, { cmd: 'navigate', address: 5 }, { cmd: 'answer-entry', value: 'yes' }, { cmd: 'answer-entry' }, { cmd: 'slot' }, { cmd: 'slot', slot: { x: -1, y: 0, width: 1, height: 1 } }]) {
      expect(PanelCommandSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false)
    }
  })
})

describe('the stored panel width', () => {
  it('AC-2.2 the stored preferences read the browser panel width', () => {
    expect(readBrowserPanel({ muted: false })).toBe(PANEL.defaultFraction)
    expect(readBrowserPanel({ browserPanel: 'wide' })).toBe(PANEL.defaultFraction)
    expect(readBrowserPanel({ browserPanel: 0.5 })).toBe(0.5)
    expect(readBrowserPanel(null)).toBe(PANEL.defaultFraction)
    expect(readBrowserPanel('{}')).toBe(PANEL.defaultFraction)
    // It is a layout number of the window: the chat cannot set it and never reads it back.
    const prefs: WindowPrefs = { muted: false, volume: 0.7, music: true, motion: true, theme: 'dark', browserPanel: 0.5 }
    expect(prefsFromPatch({ sounds: true, theme: 'light' })).not.toHaveProperty('browserPanel')
    expect(patchFromPrefs(prefs, { sounds: true, music: true, volume: 1, motion: true, theme: 'dark' })).not.toHaveProperty('browserPanel')
  })
})

const DOCK_KEYS = [
  'browser.dock.title', 'browser.dock.back', 'browser.dock.forward', 'browser.dock.reload', 'browser.dock.stopLoading', 'browser.dock.close',
  'browser.dock.collapse', 'browser.dock.expand', 'browser.dock.chat', 'browser.dock.address', 'browser.dock.addressPlaceholder', 'browser.dock.splitter',
  'browser.dock.waiting', 'browser.dock.paused', 'browser.dock.refused.notAddress', 'browser.dock.refused.scheme', 'browser.dock.refused.windowsPath',
  'browser.dock.refused.malformed', 'browser.dock.refused.private', 'browser.dock.refused.ownList', 'browser.dock.refused.loadFailed', 'browser.dock.insecure',
  'browser.dock.busy', 'browser.dock.card.person.text', 'browser.status.reloadRefused'
] as const

describe('the panel texts', () => {
  it('BR-11 every browser.dock key exists in Spanish and English', () => {
    for (const key of DOCK_KEYS) {
      for (const [language, dictionary] of [['es', es], ['en', en]] as const) {
        const text = (dictionary as unknown as Record<string, unknown>)[key]
        expect(typeof text, `${language} ${key}`).toBe('string')
        expect((text as string).length, `${language} ${key}`).toBeGreaterThan(0)
      }
    }
    // The card text names the category with the same parameter the entry card uses.
    expect(en['browser.dock.card.person.text']).toContain('{category}')
    expect(es['browser.dock.card.person.text']).toContain('{category}')
  })

  it('BR-10 the window-hidden text and the hidden status say panel', () => {
    for (const dictionary of [en, es] as unknown as Record<string, string>[]) {
      for (const key of ['browser.status.hidden', 'tool.browser.act.windowHidden']) {
        expect(dictionary[key], key).toMatch(/panel/i)
        expect(dictionary[key], key).not.toMatch(/window|ventana/i)
      }
    }
  })
})
