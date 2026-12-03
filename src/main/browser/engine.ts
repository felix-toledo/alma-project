// The Electron shell of Alma's browser (spec 036, ADR 0026): an in-memory session, a view in a window, the page driven through `webContents.debugger`.
// Thin on purpose: every rule is in shared/browser and main/browser/{manager,session}.ts; this file is checked by hand against real pages (tasks T62, T67).
import { app, session as electronSession, type WebContents } from 'electron'
import type { BrowserBarState } from '../../shared/browser/bar'
import { browserUserAgent, explainLoadError } from '../../shared/browser/url'
import type { Language } from '../../shared/i18n/language'
import { axNodesToTree, type CdpAxNode } from './ax'
import type { Engine, EnginePage, EngineRules } from './manager'
import { configureContents, configureSession, ownPartition, type ContentsLike, type SessionLike } from './session'
import { createWatchWindow } from './window'

export interface EngineDeps {
  language(): Language
  barUrl: string
  barPreload: string
  icon?: string
}

const SCROLL = {
  up: 'window.scrollBy(0, -window.innerHeight * N)',
  down: 'window.scrollBy(0, window.innerHeight * N)',
  top: 'window.scrollTo(0, 0)',
  bottom: 'window.scrollTo(0, document.documentElement.scrollHeight)'
} as const
const POSITION = '(() => { const h = document.documentElement.scrollHeight; const y = window.scrollY + window.innerHeight; return { percent: h ? Math.min(100, Math.round((y / h) * 100)) : 100, more: y < h - 2 } })()'

export function electronEngine(deps: EngineDeps): Engine {
  return {
    async create(partitionName: string, rules: EngineRules, showWindow: boolean): Promise<EnginePage> {
      // Not `persist:`: the session lives in memory and goes with the run (AC-3.1, AC-3.2).
      const ses = electronSession.fromPartition(ownPartition(partitionName))
      let fileAnswer = false
      configureSession(ses as unknown as SessionLike, {
        rules: rules.current,
        resolve: async (host) => (await ses.resolveHost(host))?.endpoints.map((endpoint) => endpoint.address) ?? [],
        userAgent: browserUserAgent(ses.getUserAgent(), app.getVersion()),
        language: deps.language(),
        note: rules.note,
        refused: rules.refused,
        file: () => {
          fileAnswer = true
        }
      })
      let bar: BrowserBarState = { address: '', status: { key: 'browser.status.idle' }, language: deps.language(), busy: false }
      const watch = createWatchWindow({ session: ses, show: showWindow, initial: bar, barUrl: deps.barUrl, barPreload: deps.barPreload, icon: deps.icon })
      const contents: WebContents = watch.page.webContents
      const push = (change: Partial<BrowserBarState>): void => {
        bar = { ...bar, ...change, language: deps.language() }
        watch.setBar(bar)
      }
      const navigate = (url: string): void => void contents.loadURL(url).catch(() => {})
      configureContents(contents as unknown as ContentsLike, { note: rules.note, openHere: navigate })
      contents.on('did-navigate', (_event, url) => push({ address: url }))
      contents.on('did-navigate-in-page', (_event, url) => push({ address: url }))

      // The debugger reads the tree, takes the picture and dismisses dialogs and file choosers; it never types or clicks (BR-5).
      contents.debugger.attach('1.3')
      const send = <T>(method: string, params?: object): Promise<T> => contents.debugger.sendCommand(method, params) as Promise<T>
      await send('Page.enable')
      await send('Accessibility.enable')
      await send('Page.setInterceptFileChooserDialog', { enabled: true }).catch(() => {})
      contents.debugger.on('message', (_event, method) => {
        if (method === 'Page.javascriptDialogOpening') {
          rules.note('dialog')
          void send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {})
        } else if (method === 'Page.fileChooserOpened') rules.note('chooser')
      })

      let destroyed = false
      let entry: ((answer: 'allow' | 'deny') => void) | undefined
      watch.onAnswer((allow) => {
        entry?.(allow ? 'allow' : 'deny')
        entry = undefined
        push({ entry: undefined })
      })

      return {
        async load(url, signal) {
          fileAnswer = false
          const stop = (): void => contents.stop()
          signal.addEventListener('abort', stop, { once: true })
          push({ busy: true })
          try {
            await contents.loadURL(url)
            return { finalUrl: contents.getURL(), title: contents.getTitle() }
          } catch (error) {
            if (signal.aborted) throw error
            if (fileAnswer) return { failed: 'file' as const }
            return { failed: explainLoadError((error as { errno?: number }).errno ?? 0) }
          } finally {
            signal.removeEventListener('abort', stop)
            push({ busy: false })
          }
        },
        async tree() {
          const { nodes } = await send<{ nodes: CdpAxNode[] }>('Accessibility.getFullAXTree')
          return axNodesToTree(nodes)
        },
        async screenshot() {
          const { data } = await send<{ data: string }>('Page.captureScreenshot', { format: 'jpeg', quality: 70 })
          return Buffer.from(data, 'base64')
        },
        async scroll(to, screens) {
          // Fixed expressions with a validated whole number: nothing the model wrote is ever evaluated (AC-3.8).
          const amount = Math.max(1, Math.min(10, Math.floor(screens)))
          await send('Runtime.evaluate', { expression: SCROLL[to].replace('N', String(amount)) })
          const { result } = await send<{ result: { value: { percent: number; more: boolean } } }>('Runtime.evaluate', { expression: POSITION, returnByValue: true })
          return result.value
        },
        currentUrl: () => (destroyed ? '' : contents.getURL()),
        title: () => (destroyed ? '' : contents.getTitle()),
        setStatus: (key, params) => push({ status: { key, ...(params ? { params } : {}) } }),
        askEntry(host, category) {
          return new Promise((resolve) => {
            entry = resolve
            // The card is part of the bar view, which a page cannot click (AC-4.9 c).
            push({ entry: { host, category } })
          })
        },
        onClosedByPerson: (cb) => watch.onClosed(cb),
        onStop: (cb) => watch.onStop(cb),
        destroy() {
          if (destroyed) return
          destroyed = true
          if (!contents.isDestroyed()) contents.debugger.detach()
          watch.destroy()
          void ses.clearStorageData().catch(() => {})
          void ses.clearCache().catch(() => {})
        }
      }
    }
  }
}
