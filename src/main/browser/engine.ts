// The Electron shell of Alma's browser (spec 036, ADR 0026): an in-memory session, a view in a window, the page driven through `webContents.debugger`.
// Thin on purpose: every rule is in shared/browser and main/browser/{manager,session}.ts; this file is checked by hand against real pages (tasks T62, T67).
import { randomUUID } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { app, type BrowserWindow, session as electronSession, type DownloadItem, type WebContents } from 'electron'
import { ATTACH_LIMITS } from '../../shared/attach/rules'
import type { BrowserBarState } from '../../shared/browser/bar'
import { historyFlags, shortcutFor } from '../../shared/browser/dock'
import type { AxNode } from '../../shared/browser/outline'
import { hostMatches } from '../../shared/browser/url'
import { browserUserAgent, explainLoadError } from '../../shared/browser/url'
import type { Language } from '../../shared/i18n/language'
import { axNodesToTree, type CdpAxNode } from './ax'
import type { Engine, EnginePage, EngineRules, PanelEvent } from './manager'
import { pageActions } from './page-actions'
import { configureContents, configureSession, ownPartition, PERSISTENT_PARTITION, type ContentsLike, type SessionLike } from './session'
import { createPageHost } from './window'

export interface EngineDeps {
  language(): Language
  /** The main window, where an attended run's page is docked (spec 055). */
  mainWindow(): BrowserWindow | undefined
  icon?: string
}

const SCROLL = {
  up: 'window.scrollBy(0, -window.innerHeight * N)',
  down: 'window.scrollBy(0, window.innerHeight * N)',
  top: 'window.scrollTo(0, 0)',
  bottom: 'window.scrollTo(0, document.documentElement.scrollHeight)'
} as const
const POSITION = '(() => { const h = document.documentElement.scrollHeight; const y = window.scrollY + window.innerHeight; return { percent: h ? Math.min(100, Math.round((y / h) * 100)) : 100, more: y < h - 2 } })()'

const FIELDS = new Set(['textbox', 'searchbox', 'combobox'])

/** The nodes of text fields the page marks as taking a secret: the outline reads them as hidden and the manager refuses to type into them (037 AC-3.2). */
async function markSecrets(tree: AxNode[], isSecret: (id: number) => Promise<boolean>): Promise<void> {
  const fields: AxNode[] = []
  const walk = (node: AxNode): void => {
    if (FIELDS.has(node.role) && node.id !== undefined && !node.hidden) fields.push(node)
    for (const child of node.children) walk(child)
  }
  for (const root of tree) walk(root)
  // ponytail: the first 150 fields; a page with more shows the rest as ordinary fields, and main still refuses password-typed ones at typing time.
  for (const node of fields.slice(0, 150)) if (await isSecret(node.id as number)) node.secret = true
}

/** A download goes to a temporary file, is read back and removed; the manager judges the bytes and saves them to the attachment store (037 AC-5.1). Over the limit it is cancelled unread. */
function keepDownload(item: DownloadItem, rules: EngineRules): void {
  const name = item.getFilename()
  const total = item.getTotalBytes()
  if (total > ATTACH_LIMITS.maxFileBytes) {
    item.cancel()
    void rules.downloaded?.({ name, tooBig: total })
    return
  }
  const path = join(tmpdir(), `alma-dl-${randomUUID()}`)
  item.setSavePath(path)
  item.once('done', (_event, state) => {
    if (state !== 'completed') return void rm(path, { force: true })
    void readFile(path)
      .then((bytes) => (bytes.length > ATTACH_LIMITS.maxFileBytes ? rules.downloaded?.({ name, tooBig: bytes.length }) : rules.downloaded?.({ name, bytes })))
      .catch(() => {})
      .finally(() => void rm(path, { force: true }))
  })
}

export function electronEngine(deps: EngineDeps): Engine {
  const persistentSession = () => electronSession.fromPartition(PERSISTENT_PARTITION)
  return {
    persistentStorage: () => ({
      async hosts() {
        const cookies = await persistentSession().cookies.get({})
        return [...new Set(cookies.map((cookie) => (cookie.domain ?? '').replace(/^[.]/, '')).filter(Boolean))]
      },
      async deleteHosts(hosts) {
        const ses = persistentSession()
        for (const cookie of await ses.cookies.get({})) {
          const domain = (cookie.domain ?? '').replace(/^[.]/, '')
          if (hosts.some((host) => hostMatches(host, domain))) await ses.cookies.remove(`https://${domain}${cookie.path ?? '/'}`, cookie.name).catch(() => {})
        }
        for (const host of hosts) await ses.clearStorageData({ origin: `https://${host}` }).catch(() => {})
      },
      async eraseAll() {
        const ses = persistentSession()
        await ses.clearStorageData().catch(() => {})
        await ses.clearCache().catch(() => {})
      }
    }),
    async create(partitionName: string, rules: EngineRules, showWindow: boolean, persistent = false): Promise<EnginePage> {
      // A run's session lives in memory and goes with it (AC-3.1, AC-3.2); only the persistent one of 037 has `persist:` and a name of its own.
      const ses = electronSession.fromPartition(persistent ? PERSISTENT_PARTITION : ownPartition(partitionName))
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
        },
        submitting: rules.submitting,
        download: { on: rules.downloadsOn, take: (item) => void keepDownload(item as DownloadItem, rules) }
      })
      // An attended run with the actions on may hand the browser over; the manager decides whether it is one.
      let bar: BrowserBarState = { address: '', status: { key: 'browser.status.idle' }, language: deps.language(), busy: false, canTakeControl: true, canBack: false, canForward: false, loading: false }
      const host = createPageHost({ session: ses, mainWindow: showWindow ? deps.mainWindow() : undefined, initial: bar, icon: deps.icon })
      const contents: WebContents = host.page.webContents
      const push = (change: Partial<BrowserBarState>): void => {
        bar = { ...bar, ...change, language: deps.language() }
        host.dock?.setState(bar)
      }
      const navigate = (url: string): void => void contents.loadURL(url).catch(() => {})
      configureContents(contents as unknown as ContentsLike, { note: rules.note, openHere: navigate })
      // The debugger's commands wait for a first document, so a contents that never loaded would hang here for good: give it a blank one (it never reaches the request filter).
      await contents.loadURL('about:blank')
      let panelEvent: (event: PanelEvent) => void = () => {}
      const history = (): Pick<BrowserBarState, 'canBack' | 'canForward'> => {
        const { navigationHistory } = contents
        return historyFlags(navigationHistory.getAllEntries().map((entry) => entry.url), navigationHistory.getActiveIndex())
      }
      const moved = (url: string): void => {
        push({ address: url, ...history() })
        panelEvent({ kind: 'navigated' })
      }
      // A page that is being left makes no sound while the next one loads; the manager turns it on again only for the page it started (046 AC-7.3).
      contents.on('did-start-navigation', (event) => {
        if (event.isMainFrame && !event.isSameDocument) contents.setAudioMuted(true)
      })
      contents.on('did-navigate', (_event, url) => moved(url))
      contents.on('did-navigate-in-page', (_event, url) => moved(url))
      contents.on('did-start-loading', () => push({ loading: true }))
      contents.on('did-stop-loading', () => push({ loading: false, ...history() }))
      // Four shortcuts are taken from the page and never delivered to it (AC-6.1); every other key is the page's.
      contents.on('before-input-event', (event, input) => {
        const shortcut = shortcutFor({ type: input.type, key: input.key, control: input.control, alt: input.alt, shift: input.shift, meta: input.meta })
        if (!shortcut || !host.dock) return
        event.preventDefault()
        if (shortcut === 'address') host.dock.focusAddress()
        else if (shortcut === 'toggle-focus') host.dock.focusChat()
        else panelEvent({ kind: shortcut })
      })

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

      const acting = pageActions(contents, host.window, send)
      let destroyed = false
      let keep: ((answer: 'keep' | 'not-now') => void) | undefined
      let entry: ((answer: 'allow' | 'deny') => void) | undefined
      // A history move settles when the page stops loading or fails; a move the page cannot make settles at once.
      const navigating = (can: () => boolean, start: () => void): Promise<void> => {
        if (!can()) return Promise.resolve()
        return new Promise((resolve) => {
          const done = (): void => {
            clearTimeout(timer)
            contents.removeListener('did-stop-loading', done)
            contents.removeListener('did-fail-load', done)
            resolve()
          }
          const timer = setTimeout(done, 15_000)
          contents.once('did-stop-loading', done)
          contents.once('did-fail-load', done)
          start()
        })
      }

      return {
        async load(url, signal) {
          fileAnswer = false
          const stop = (): void => contents.stop()
          signal.addEventListener('abort', stop, { once: true })
          try {
            await contents.loadURL(url)
            return { finalUrl: contents.getURL(), title: contents.getTitle() }
          } catch (error) {
            if (signal.aborted) throw error
            if (fileAnswer) return { failed: 'file' as const }
            return { failed: explainLoadError((error as { errno?: number }).errno ?? 0) }
          } finally {
            signal.removeEventListener('abort', stop)
          }
        },
        async tree() {
          const { nodes } = await send<{ nodes: CdpAxNode[] }>('Accessibility.getFullAXTree')
          const tree = axNodesToTree(nodes)
          await markSecrets(tree, acting.isSecretField)
          return tree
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
        setBusy: (busy) => push({ busy }),
        setAudio: (on) => contents.setAudioMuted(!on),
        audible: () => !destroyed && contents.isCurrentlyAudible(),
        setAddressNote: (note) => push({ addressNote: note ?? undefined }),
        onPanelEvent: (cb) => {
          panelEvent = cb
        },
        goBack: () => navigating(() => contents.navigationHistory.canGoBack(), () => contents.navigationHistory.goBack()),
        goForward: () => navigating(() => contents.navigationHistory.canGoForward(), () => contents.navigationHistory.goForward()),
        reload: () => navigating(() => true, () => contents.reload()),
        stopLoading: () => contents.stop(),
        askEntry(site, category, typed) {
          return new Promise((resolve) => {
            entry = resolve
            // The card is part of the panel, which a page cannot click (AC-4.9 c).
            push({ entry: { host: site, category, ...(typed ? { typed } : {}) } })
          })
        },
        acting,
        askKeep(question) {
          return new Promise((resolve) => {
            keep = resolve
            push({ keep: question })
          })
        },
        setHandoff: (reason) => push({ handoff: reason === null ? undefined : { reason }, status: { key: reason === null ? 'browser.status.idle' : 'browser.status.handoff' } }),
        surface: host.dock
          ? {
              setSlot: (raw) => host.dock?.setSlot(raw),
              focusPage: () => host.dock?.focusPage(),
              state: () => bar,
              answerEntry(allow) {
                entry?.(allow ? 'allow' : 'deny')
                entry = undefined
                push({ entry: undefined })
              },
              answerKeep(answer) {
                keep?.(answer ? 'keep' : 'not-now')
                keep = undefined
                push({ keep: undefined })
              }
            }
          : undefined,
        // Stop, Take control and Give back reach the manager straight from the panel's commands; the engine has nothing to relay.
        onTakeControl: () => {},
        onGiveBack: () => {},
        onClosedByPerson: (cb) => host.onClosed(cb),
        onStop: () => {},
        destroy() {
          if (destroyed) return
          destroyed = true
          if (!contents.isDestroyed()) contents.debugger.detach()
          host.destroy()
          // The persistent session is cleaned by the manager, site by site (037 AC-4.2).
          if (!persistent) {
            void ses.clearStorageData().catch(() => {})
            void ses.clearCache().catch(() => {})
          }
        }
      }
    }
  }
}
