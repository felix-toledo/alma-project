// Where the page of Alma's browser lives (spec 055, ADR 0027): a view added to the main window for an attended run, a hidden window for an unattended one.
// The bar is part of the main window's own page (React); the page view carries nothing of Alma's and reaches none of it (036 AC-3.9).
import { BrowserWindow, type Session, WebContentsView } from 'electron'
import type { BrowserBarState } from '../../shared/browser/bar'
import { PanelDock, type DockHost } from './dock'
import { PAGE_WEB_PREFERENCES } from './session'

// The page shows its own background until its first paint; Alma's dark base keeps it from flashing white.
const BACKGROUND = '#05070d'
const WINDOW_EVENTS = ['show', 'hide', 'minimize', 'restore', 'maximize', 'unmaximize', 'resize', 'enter-full-screen', 'leave-full-screen'] as const

export interface PageHost {
  page: WebContentsView
  /** Only an attended run has a panel. */
  dock?: PanelDock
  /** What Watch Mode asks (037 AC-1.11): for a docked page, that the page view is shown. */
  window(): { visible: boolean; minimized: boolean }
  /** The main window went away: the session ends with it. */
  onClosed(cb: () => void): void
  destroy(): void
}

function pageView(session: Session): WebContentsView {
  // Nothing of Alma's is injected, no Node, sandboxed with context isolation, and the session of this run only (AC-3.6).
  const page = new WebContentsView({ webPreferences: { ...PAGE_WEB_PREFERENCES, session, backgroundThrottling: false } })
  page.setBackgroundColor(BACKGROUND)
  return page
}

export function createPageHost(options: { session: Session; mainWindow: BrowserWindow | undefined; initial: BrowserBarState; icon?: string }): PageHost {
  const main = options.mainWindow
  return main && !main.isDestroyed() ? dockedHost(options.session, main, options.initial) : hiddenHost(options.session, options.icon)
}

function dockedHost(session: Session, main: BrowserWindow, initial: BrowserBarState): PageHost {
  const page = pageView(session)
  let attached = false
  const send = (channel: string, ...args: unknown[]): void => {
    if (!main.isDestroyed() && !main.webContents.isDestroyed()) main.webContents.send(channel, ...args)
  }
  const host: DockHost = {
    attach() {
      if (attached || main.isDestroyed()) return
      page.setVisible(false)
      main.contentView.addChildView(page)
      attached = true
    },
    detach() {
      if (!attached || main.isDestroyed()) return
      attached = false
      main.contentView.removeChildView(page)
    },
    setBounds(bounds) {
      if (!attached) return
      if (!bounds) return page.setVisible(false)
      page.setBounds(bounds)
      page.setVisible(true)
    },
    windowFacts() {
      if (main.isDestroyed()) return { visible: false, minimized: false, content: { width: 0, height: 0 }, zoom: 1 }
      const [width, height] = main.getContentSize()
      return { visible: main.isVisible(), minimized: main.isMinimized(), content: { width, height }, zoom: main.webContents.getZoomFactor() }
    },
    showInactive: () => main.showInactive(),
    sendState: (state) => send('browserpanel:state', state),
    focusAddress() {
      if (!main.isDestroyed()) main.webContents.focus()
      send('browserpanel:focus-address')
    },
    focusChat() {
      if (!main.isDestroyed()) main.webContents.focus()
      send('browserpanel:focus-chat')
    },
    focusPage() {
      if (!page.webContents.isDestroyed()) page.webContents.focus()
    }
  }
  const dock = new PanelDock(host)
  const follow = (): void => dock.refresh()
  // The union of event names does not fit one overload of `on`.
  const events: NodeJS.EventEmitter = main
  for (const event of WINDOW_EVENTS) events.on(event, follow)
  let closed: () => void = () => {}
  let destroyed = false
  const onMainClosed = (): void => {
    if (!destroyed) closed()
  }
  main.on('closed', onMainClosed)
  dock.open(initial)
  return {
    page,
    dock,
    window: () => dock.windowFacts(),
    onClosed(cb) {
      closed = cb
    },
    destroy() {
      destroyed = true
      if (!main.isDestroyed()) {
        for (const event of WINDOW_EVENTS) events.removeListener(event, follow)
        main.removeListener('closed', onMainClosed)
      }
      dock.close()
      if (!page.webContents.isDestroyed()) page.webContents.close()
    }
  }
}

/** An unattended run: a hidden window that is never shown and holds the page (036 AC-6.2). */
function hiddenHost(session: Session, icon?: string): PageHost {
  const window = new BrowserWindow({ width: 1100, height: 780, show: false, backgroundColor: BACKGROUND, title: 'Alma', autoHideMenuBar: true, ...(icon ? { icon } : {}) })
  window.removeMenu()
  const page = pageView(session)
  window.contentView.addChildView(page)
  const layout = (): void => {
    if (window.isDestroyed()) return
    const { width, height } = window.getContentBounds()
    page.setBounds({ x: 0, y: 0, width, height })
  }
  layout()
  window.on('resize', layout)
  let closed: () => void = () => {}
  let destroyed = false
  window.on('closed', () => {
    if (!destroyed) closed()
  })
  return {
    page,
    window: () => ({ visible: !window.isDestroyed() && window.isVisible(), minimized: !window.isDestroyed() && window.isMinimized() }),
    onClosed(cb) {
      closed = cb
    },
    destroy() {
      destroyed = true
      if (!window.isDestroyed()) window.destroy()
    }
  }
}
