// A fake engine for the acting half of Alma's browser (spec 037): it records every input event with a time and can fail on demand.
import type { AuditEvent } from '../../src/shared/audit'
import type { BrowserRun } from '../../src/shared/browser/host'
import type { AxNode } from '../../src/shared/browser/outline'
import { type BrowserReply, browserReply } from '../../src/shared/browser/reply'
import { defaultSettings } from '../../src/shared/defaults'
import type { AnyBrowserRequest } from '../../src/shared/browser/host'
import { BrowserManager, type ControlProbe, type Engine, type EnginePage, type EngineRules, type PageActions, type PanelEvent, type PersistentStorage } from '../../src/main/browser/manager'

export const node = (role: string, name: string, id?: number, extra: Partial<AxNode> = {}, children: AxNode[] = []): AxNode => ({ role, name, hidden: false, ...(id === undefined ? {} : { id }), ...extra, children })

export const NAME = 11
export const PASSWORD = 12
export const COUNTRY = 13
export const SEARCH = 14
export const SEND = 15
export const SAVE = 16
export const LINK = 17
export const FILE = 18

export const defaultTree = (): AxNode[] => [
  node('RootWebArea', '', undefined, {}, [
    node('textbox', 'Name', NAME),
    node('textbox', 'Password', PASSWORD, { secret: true }),
    node('combobox', 'Country', COUNTRY),
    node('button', 'Search', SEARCH),
    node('button', 'Send', SEND),
    node('button', 'Save', SAVE),
    node('link', 'More', LINK, { href: 'https://more.example/' }),
    node('button', 'Choose file', FILE)
  ])
]

const findNode = (nodes: AxNode[], id: number): AxNode | undefined => {
  for (const item of nodes) {
    if (item.id === id) return item
    const inner = findNode(item.children, id)
    if (inner) return inner
  }
  return undefined
}

export interface InputEvent {
  t: number
  kind: 'click' | 'focus' | 'select-content' | 'insert' | 'key' | 'choose' | 'files'
  node?: number
  text?: string
}

const plain: ControlProbe = { found: true, visible: true, covered: false, disabled: false, role: 'button', name: 'Search', insideForm: false, formKey: '', valuesKey: 'v0' }

export class ActPage implements EnginePage {
  url = ''
  pageTitle = ''
  tree_: AxNode[] = defaultTree()
  events: InputEvent[] = []
  loads: string[] = []
  statuses: string[] = []
  handoffs: (string | null)[] = []
  destroyed = 0
  probes = new Map<number, Partial<ControlProbe>>()
  options = ['Argentina', 'Chile']
  window = { visible: true, minimized: false }
  focus_ = { insideForm: false, role: 'textbox', name: 'Name' } as { insideForm: boolean; role: string; name: string; type?: string; formDestinationHost?: string }
  clickEffect: (node: number) => void = () => {}
  clickFails = false
  onKey: (key: string, n: number) => void = () => {}
  keys = 0
  filesSet: string[] = []
  closedCb: () => void = () => {}
  stopCb: () => void = () => {}
  takeCb: () => void = () => {}
  giveCb: () => void = () => {}
  keepAsks: string[] = []
  keepAnswer: 'keep' | 'not-now' = 'not-now'
  entryAsks: string[] = []
  clock: () => number = () => 0
  // Spec 055: what the panel's surface would show and do.
  busy: boolean[] = []
  addressNotes: ({ key: string } | null)[] = []
  panelCb: (event: PanelEvent) => void = () => {}
  nav: string[] = []
  navHook: (what: string) => void = () => {}
  loadHang = false
  constructor(
    readonly partition: string,
    readonly shown: boolean,
    readonly rules: EngineRules,
    readonly persistent: boolean
  ) {}

  async load(url: string, signal?: AbortSignal) {
    this.loads.push(url)
    if (this.loadHang) await new Promise((_, reject) => signal?.addEventListener('abort', () => reject(new Error('aborted'))))
    this.url = url
    this.pageTitle = 'Title'
    return { finalUrl: this.url, title: this.pageTitle }
  }
  async tree() {
    return this.tree_
  }
  async screenshot() {
    return Buffer.from('jpeg')
  }
  async scroll() {
    return { percent: 10, more: true }
  }
  currentUrl() {
    return this.url
  }
  title() {
    return this.pageTitle
  }
  setStatus(key: string) {
    this.statuses.push(key)
  }
  entryAnswer: 'allow' | 'deny' = 'allow'
  entryCategories: string[] = []
  async askEntry(host: string, category = '') {
    this.entryAsks.push(host)
    this.entryCategories.push(category)
    return this.entryAnswer
  }
  async askKeep(question: { kind: 'site'; host: string } | { kind: 'provider'; provider: string }) {
    this.keepAsks.push(question.kind === 'site' ? question.host : question.provider)
    return this.keepAnswer
  }
  setHandoff(reason: string | null) {
    this.handoffs.push(reason)
  }
  onTakeControl(cb: () => void) {
    this.takeCb = cb
  }
  onGiveBack(cb: () => void) {
    this.giveCb = cb
  }
  onClosedByPerson(cb: () => void) {
    this.closedCb = cb
  }
  onStop(cb: () => void) {
    this.stopCb = cb
  }
  setBusy(busy: boolean) {
    this.busy.push(busy)
  }
  setAddressNote(note: { key: string } | null) {
    this.addressNotes.push(note)
  }
  onPanelEvent(cb: (event: PanelEvent) => void) {
    this.panelCb = cb
  }
  trigger(event: PanelEvent) {
    this.panelCb(event)
  }
  goBack() {
    this.nav.push('back')
    this.navHook('back')
  }
  goForward() {
    this.nav.push('forward')
    this.navHook('forward')
  }
  reload() {
    this.nav.push('reload')
    this.navHook('reload')
  }
  stopLoading() {
    this.nav.push('stop-loading')
  }
  destroy() {
    this.destroyed++
  }

  private record(event: Omit<InputEvent, 't'>) {
    this.events.push({ t: this.clock(), ...event })
  }
  of(kind: InputEvent['kind']) {
    return this.events.filter((e) => e.kind === kind)
  }

  acting: PageActions = {
    probe: async (n) => {
      const found = findNode(this.tree_, n)
      return { ...plain, found: !!found, role: found?.role ?? 'none', name: found?.name ?? '', ...(n === COUNTRY ? { options: this.options } : {}), ...(this.probes.get(n) ?? {}) }
    },
    click: async (n) => {
      this.record({ kind: 'click', node: n })
      if (this.clickFails) throw new Error('boom')
      this.clickEffect(n)
    },
    focus: async (n) => this.record({ kind: 'focus', node: n }),
    selectContent: async () => this.record({ kind: 'select-content' }),
    insertText: async (text) => this.record({ kind: 'insert', text }),
    key: async (key) => {
      this.keys++
      this.record({ kind: 'key', text: key })
      this.onKey(key, this.keys)
    },
    focusInfo: async () => this.focus_,
    chooseOption: async (n, label) => this.record({ kind: 'choose', node: n, text: label }),
    setFiles: async (n, path) => {
      this.record({ kind: 'files', node: n, text: path })
      this.filesSet.push(path)
    },
    window: () => this.window
  }
}

export class ActEngine implements Engine {
  pages: ActPage[] = []
  setup: (page: ActPage) => void = () => {}
  storageHosts: string[] = []
  deleted: string[][] = []
  erased = 0
  async create(partition: string, rules: EngineRules, show: boolean, persistent?: boolean) {
    const page = new ActPage(partition, show, rules, persistent === true)
    this.setup(page)
    this.pages.push(page)
    return page
  }
  persistentStorage(): PersistentStorage {
    return {
      hosts: async () => [...this.storageHosts],
      deleteHosts: async (hosts) => {
        this.deleted.push(hosts)
        this.storageHosts = this.storageHosts.filter((host) => !hosts.includes(host))
      },
      eraseAll: async () => {
        this.erased++
        this.storageHosts = []
      }
    }
  }
  get last() {
    return this.pages[this.pages.length - 1] as ActPage
  }
}

export const RUN: BrowserRun = { threadId: 'thread-1', kind: 'attended', origin: 'desktop' }

export interface Rig {
  manager: BrowserManager
  engine: ActEngine
  settings: ReturnType<typeof defaultSettings>
  audits: AuditEvent[]
  stops: string[]
  sinks: Map<string, { accept(value: string): Promise<'ok' | 'rejected'>; discard(): void }>
  saved: unknown[]
  attachments: { saved: { name: string; size: number; threadId: string }[]; known: Set<string> }
  advance(ms: number): void
  now(): number
  call(request: AnyBrowserRequest): Promise<BrowserReply>
  open(url?: string): Promise<BrowserReply>
  ref(name: string, role?: string): Promise<string>
  clearEvents(): void
}

export function rig(configure: (settings: ReturnType<typeof defaultSettings>) => void = () => {}, extra: { cookieEncryption?: boolean } = {}): Rig {
  const settings = defaultSettings()
  settings.browser.actions = true
  configure(settings)
  const engine = new ActEngine()
  const audits: AuditEvent[] = []
  const stops: string[] = []
  const sinks = new Map<string, { accept(value: string): Promise<'ok' | 'rejected'>; discard(): void }>()
  const saved: unknown[] = []
  const attachments = { saved: [] as { name: string; size: number; threadId: string }[], known: new Set<string>(['att-1']) }
  let t = 1_000_000
  const timers: { at: number; fn: () => void; live: boolean }[] = []
  const advance = (ms: number) => {
    t += ms
    for (const timer of timers.filter((x) => x.live && x.at <= t)) {
      timer.live = false
      timer.fn()
    }
  }
  engine.setup = (page) => {
    page.clock = () => t
  }
  let ids = 0
  const manager = new BrowserManager({
    engine,
    settings: () => settings,
    audit: (event) => audits.push(event),
    now: () => t,
    after: (ms, fn) => {
      if (ms <= 1_000) {
        t += ms
        queueMicrotask(fn)
        return () => {}
      }
      const timer = { at: t + ms, fn, live: true }
      timers.push(timer)
      return () => {
        timer.live = false
      }
    },
    stopRun: (threadId) => stops.push(threadId),
    buildFacts: () => ({ cookieEncryption: extra.cookieEncryption === true }),
    registerSink: (requestId, sink) => void sinks.set(requestId, sink),
    newId: () => `id-${++ids}`,
    saveLogin: (entry) => {
      saved.push(entry)
      settings.browser.saved.push(entry)
    },
    clearSensitive: () => {
      settings.browser.saved = []
      settings.browser.alwaysAllow = []
    },
    attachments: {
      save: async (threadId, file) => {
        attachments.saved.push({ name: file.name, size: file.bytes.length, threadId })
        return { id: `att-new-${attachments.saved.length}`, name: file.name, size: file.bytes.length }
      },
      has: (_threadId, id) => attachments.known.has(id),
      ids: () => [...attachments.known],
      pathOf: (_threadId, id) => (attachments.known.has(id) ? `C:\\store\\${id}.pdf` : undefined),
      info: async (path) => ({ name: path.split('\\').pop() ?? '', size: 2048 })
    },
    workspaceOf: () => 'C:\\Work\\proj',
    realPath: async (path) => path
  })
  const call = async (request: AnyBrowserRequest) => browserReply.parse(JSON.parse((await manager.handle(request)).message))
  return {
    manager,
    engine,
    settings,
    audits,
    stops,
    sinks,
    saved,
    attachments,
    advance,
    now: () => t,
    call,
    open: (url = 'https://shop.example/') => call({ action: 'browser.open', run: RUN, url, maxChars: 15_000 }),
    async ref(name, role = 'textbox') {
      const reply = await call({ action: 'browser.read', run: RUN, maxChars: 15_000 })
      const match = new RegExp(`\\[(e\\d+)\\] ${role} "${name}"`).exec(reply.ok ? reply.outline : '')
      if (!match) throw new Error(`no ${role} "${name}" in the outline`)
      return match[1] as string
    },
    clearEvents: () => {
      for (const page of engine.pages) page.events.length = 0
    }
  }
}
