// The window the person watches (spec 036 AC-2.1): a page view and a slim bar view of Alma's own, in one frameless-menu window.
// The bar is Alma's surface (its own preload and channels, a sender check against its own contents); the page never reaches it.
import { BrowserWindow, ipcMain, type Session, WebContentsView } from 'electron'
import type { BrowserBarState } from '../../shared/browser/bar'
import { PAGE_WEB_PREFERENCES } from './session'

const BAR_HEIGHT = 56
const CARD_HEIGHT = 168

export interface WatchWindow {
  window: BrowserWindow
  page: WebContentsView
  /** Pushes a new state to the bar; the window grows the bar for the entry card. */
  setBar(state: BrowserBarState): void
  onStop(cb: () => void): void
  onAnswer(cb: (allow: boolean) => void): void
  onTake(cb: () => void): void
  onGive(cb: () => void): void
  onKeep(cb: (keep: boolean) => void): void
  onClosed(cb: () => void): void
  destroy(): void
}

export function createWatchWindow(options: { session: Session; show: boolean; initial: BrowserBarState; barUrl: string; barPreload: string; icon?: string }): WatchWindow {
  const window = new BrowserWindow({ width: 1100, height: 780, show: false, backgroundColor: '#05070d', title: 'Alma', autoHideMenuBar: true, ...(options.icon ? { icon: options.icon } : {}) })
  window.removeMenu()
  // No preload, no Node, sandboxed with context isolation, and the session of this run only (AC-3.9).
  const page = new WebContentsView({ webPreferences: { ...PAGE_WEB_PREFERENCES, session: options.session, backgroundThrottling: false } })
  const bar = new WebContentsView({ webPreferences: { preload: options.barPreload, contextIsolation: true, nodeIntegration: false, sandbox: true } })
  window.contentView.addChildView(page)
  window.contentView.addChildView(bar)
  let last = options.initial
  const layout = (): void => {
    if (window.isDestroyed()) return
    const { width, height } = window.getContentBounds()
    const top = last.entry || last.keep ? CARD_HEIGHT : BAR_HEIGHT
    bar.setBounds({ x: 0, y: 0, width, height: top })
    page.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) })
  }
  layout()
  window.on('resize', layout)
  void bar.webContents.loadURL(options.barUrl)
  bar.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  if (options.show) window.show()

  let stop: () => void = () => {}
  let answer: (allow: boolean) => void = () => {}
  let closed: () => void = () => {}
  let take: () => void = () => {}
  let give: () => void = () => {}
  let keep: (keep: boolean) => void = () => {}
  let destroyed = false
  // Only the bar's own contents may press Stop or answer the card: a page cannot (it has no preload and another sender).
  const fromBar = (event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean => event.sender === bar.webContents
  const onStop = (event: Electron.IpcMainEvent): void => {
    if (fromBar(event)) stop()
  }
  const onAnswer = (event: Electron.IpcMainEvent, allow: unknown): void => {
    if (fromBar(event) && typeof allow === 'boolean') answer(allow)
  }
  const onTake = (event: Electron.IpcMainEvent): void => {
    if (fromBar(event)) take()
  }
  const onGive = (event: Electron.IpcMainEvent): void => {
    if (fromBar(event)) give()
  }
  const onKeep = (event: Electron.IpcMainEvent, answer: unknown): void => {
    if (fromBar(event) && typeof answer === 'boolean') keep(answer)
  }
  const onState = (event: Electron.IpcMainInvokeEvent): BrowserBarState => {
    if (!fromBar(event)) throw new TypeError('rejected')
    return last
  }
  ipcMain.on('browserbar:stop', onStop)
  ipcMain.on('browserbar:answer', onAnswer)
  ipcMain.on('browserbar:take', onTake)
  ipcMain.on('browserbar:give', onGive)
  ipcMain.on('browserbar:keep', onKeep)
  ipcMain.handle('browserbar:state', onState)
  const release = (): void => {
    ipcMain.removeListener('browserbar:stop', onStop)
    ipcMain.removeListener('browserbar:answer', onAnswer)
    ipcMain.removeListener('browserbar:take', onTake)
    ipcMain.removeListener('browserbar:give', onGive)
    ipcMain.removeListener('browserbar:keep', onKeep)
    ipcMain.removeHandler('browserbar:state')
  }
  window.on('closed', () => {
    release()
    if (!destroyed) closed()
  })

  return {
    window,
    page,
    setBar(state) {
      last = state
      if (window.isDestroyed()) return
      layout()
      if (!bar.webContents.isDestroyed()) bar.webContents.send('browserbar:state', state)
    },
    onStop(cb) {
      stop = cb
    },
    onAnswer(cb) {
      answer = cb
    },
    onClosed(cb) {
      closed = cb
    },
    onTake(cb) {
      take = cb
    },
    onGive(cb) {
      give = cb
    },
    onKeep(cb) {
      keep = cb
    },
    destroy() {
      destroyed = true
      release()
      if (!window.isDestroyed()) window.destroy()
    }
  }
}
