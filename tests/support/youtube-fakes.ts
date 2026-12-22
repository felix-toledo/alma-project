// Fakes for the YouTube flow (spec 046 group 7): a page the engine would show, scripted by address, with no window.
// RECONSTRUCTED page structure (046 T85 not run yet): the trees below are the plan's documented shape, not a recording.
import { BrowserManager, type Engine, type EnginePage, type EngineRules, type PageActions, type PanelEvent } from '../../src/main/browser/manager'
import type { BrowserRun } from '../../src/shared/browser/host'
import type { AxNode } from '../../src/shared/browser/outline'
import { defaultSettings } from '../../src/shared/defaults'

export const ax = (role: string, name: string, extra: Partial<AxNode> = {}, children: AxNode[] = []): AxNode => ({ role, name, hidden: false, children, ...extra })
export const SONG = 'dQw4w9WgXcQ'
export const PLAY_ID = 42
export const REJECT_ID = 11

export const resultsTree = (): AxNode[] => [
  ax('main', '', {}, [
    ax('listitem', '', {}, [ax('link', 'Sponsored thing', { href: 'https://www.youtube.com/watch?v=AAAAAAAAAAA', id: 1 }), ax('StaticText', 'Sponsored')]),
    ax('listitem', '', {}, [ax('link', 'The real song', { href: `https://www.youtube.com/watch?v=${SONG}&pp=x`, id: 2 })]),
    ax('listitem', '', {}, [ax('link', 'Another song', { href: 'https://www.youtube.com/watch?v=BBBBBBBBBBB', id: 3 })])
  ])
]
export const consentTree = (): AxNode[] => [ax('dialog', 'Before you continue', {}, [ax('button', 'Accept all', { id: 10 }), ax('button', 'Reject all', { id: REJECT_ID })])]
export const watchTree = (state: 'paused' | 'playing' | 'unavailable' | 'check'): AxNode[] => [
  ax('main', '', {}, [
    ...(state === 'unavailable' ? [ax('StaticText', 'Video unavailable')] : state === 'check' ? [ax('StaticText', "Sign in to confirm you're not a bot")] : [ax('heading', 'The real song'), ax('button', state === 'playing' ? 'Pause (k)' : 'Play (k)', { id: PLAY_ID })])
  ])
]

export interface Route {
  tree: AxNode[]
  finalUrl?: string
  /** What pressing a node does: the next tree. */
  onClick?: Record<number, AxNode[]>
}

export class YoutubePage implements EnginePage {
  url = ''
  tree_: AxNode[] = []
  loads: string[] = []
  clicks: number[] = []
  /** Every audio switch the manager made, in order. */
  audio: boolean[] = []
  audibleNow = false
  destroyed = 0
  onClicks: Route['onClick']
  constructor(
    private readonly routes: (url: string) => Route | undefined,
    readonly rules: EngineRules
  ) {}
  async load(url: string) {
    this.loads.push(url)
    const route = this.routes(url)
    if (!route) return { failed: 'other' as const }
    this.url = route.finalUrl ?? url
    this.tree_ = route.tree
    this.onClicks = route.onClick
    return { finalUrl: this.url, title: 'Title' }
  }
  async tree() {
    return this.tree_
  }
  async screenshot() {
    return Buffer.from('')
  }
  async scroll() {
    return { percent: 0, more: false }
  }
  currentUrl() {
    return this.url
  }
  title() {
    return 'Title'
  }
  setStatus() {}
  async askEntry() {
    return 'allow' as const
  }
  closedCb: () => void = () => {}
  onClosedByPerson(cb: () => void) {
    this.closedCb = cb
  }
  panelCb: (event: PanelEvent) => void = () => {}
  onPanelEvent(cb: (event: PanelEvent) => void) {
    this.panelCb = cb
  }
  /** The person types an address in the panel: the page moves and the manager hears of it. */
  personGoes(url: string, tree: AxNode[] = []) {
    this.url = url
    this.tree_ = tree
    this.panelCb({ kind: 'navigated' })
  }
  onStop() {}
  setAudio(on: boolean) {
    this.audio.push(on)
  }
  audible() {
    return this.audibleNow
  }
  destroy() {
    this.destroyed++
  }
  acting = {
    click: async (id: number) => {
      this.clicks.push(id)
      const next = this.onClicks?.[id]
      if (next) this.tree_ = next
    }
  } as unknown as PageActions
}

export class YoutubeEngine implements Engine {
  pages: YoutubePage[] = []
  constructor(readonly routes: (url: string) => Route | undefined) {}
  async create(_partition: string, rules: EngineRules) {
    const page = new YoutubePage(this.routes, rules)
    this.pages.push(page)
    return page
  }
}

export function managerRig(routes: (url: string) => Route | undefined, configure: (settings: ReturnType<typeof defaultSettings>) => void = () => {}) {
  const settings = defaultSettings()
  configure(settings)
  const engine = new YoutubeEngine(routes)
  let t = 1_000_000
  const timers: { at: number; fn: () => void; live: boolean }[] = []
  const advance = (ms: number) => {
    t += ms
    for (const timer of timers.filter((x) => x.live && x.at <= t)) {
      timer.live = false
      timer.fn()
    }
  }
  const manager = new BrowserManager({
    engine,
    settings: () => settings,
    audit: () => {},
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
    }
  })
  const run = (over: Partial<BrowserRun> = {}): BrowserRun => ({ threadId: 't1', kind: 'attended', origin: 'desktop', ...over })
  return { manager, engine, settings, advance, run, timers }
}
