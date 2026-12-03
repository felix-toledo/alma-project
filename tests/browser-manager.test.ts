import { describe, expect, it } from 'vitest'
import type { AuditEvent } from '../src/shared/audit'
import type { BrowserRun } from '../src/shared/browser/host'
import type { AxNode } from '../src/shared/browser/outline'
import { type BrowserReply, browserReply } from '../src/shared/browser/reply'
import type { LoadFailure } from '../src/shared/browser/url'
import { defaultSettings } from '../src/shared/defaults'
import { BrowserManager, type Engine, type EnginePage, type EngineRules, type PanelEvent } from '../src/main/browser/manager'
import type { BrowserHostRequest } from '../src/shared/browser/host'

const node = (role: string, name: string, children: AxNode[] = []): AxNode => ({ role, name, hidden: false, children })
const pageTree = (text: string): AxNode[] => [node('RootWebArea', '', [node('heading', text), node('link', 'More'), node('button', 'Go')])]

interface Script {
  finalUrl?: string
  title?: string
  tree?: AxNode[]
  failed?: LoadFailure | 'file'
  /** Called on the engine's request filter while this load runs: a redirect to a blocked host. */
  refuseHost?: { reason: Parameters<EngineRules['refused']>[0]; host: string }
  hang?: boolean
}

class FakePage implements EnginePage {
  url = ''
  pageTitle = ''
  tree_: AxNode[] = []
  loads: string[] = []
  statuses: string[] = []
  destroyed = 0
  entryAsks: string[] = []
  entryAnswer: 'allow' | 'deny' = 'allow'
  askHang = false
  treeCalls = 0
  treeSeq: ((call: number) => AxNode[]) | undefined
  closedCb: () => void = () => {}
  stopCb: () => void = () => {}
  scripts = new Map<string, Script>()
  // Spec 055: the panel's surface, recorded.
  busy: boolean[] = []
  addressNotes: ({ key: string } | null)[] = []
  panelCb: (event: PanelEvent) => void = () => {}
  nav: string[] = []
  constructor(
    readonly partition: string,
    readonly shown: boolean,
    readonly rules: EngineRules
  ) {}
  async load(url: string, signal: AbortSignal) {
    this.loads.push(url)
    const script = this.scripts.get(new URL(url).hostname) ?? {}
    if (script.hang) await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))))
    if (script.refuseHost) {
      this.rules.refused(script.refuseHost.reason, script.refuseHost.host)
      return { failed: 'other' as const }
    }
    if (script.failed) return { failed: script.failed }
    this.url = script.finalUrl ?? url
    this.pageTitle = script.title ?? 'Title'
    this.tree_ = script.tree ?? pageTree('Hello')
    return { finalUrl: this.url, title: this.pageTitle }
  }
  async tree() {
    this.treeCalls++
    return this.treeSeq ? this.treeSeq(this.treeCalls) : this.tree_
  }
  async screenshot() {
    return Buffer.from('jpeg-bytes')
  }
  async scroll(to: 'up' | 'down' | 'top' | 'bottom', screens: number) {
    return { percent: to === 'bottom' ? 100 : screens * 10, more: to !== 'bottom' }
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
  async askEntry(host: string) {
    this.entryAsks.push(host)
    if (this.askHang) await new Promise(() => {})
    return this.entryAnswer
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
  goBack() {
    this.nav.push('back')
  }
  goForward() {
    this.nav.push('forward')
  }
  reload() {
    this.nav.push('reload')
  }
  stopLoading() {
    this.nav.push('stop-loading')
  }
  destroy() {
    this.destroyed++
  }
}

class FakeEngine implements Engine {
  pages: FakePage[] = []
  setup: (page: FakePage) => void = () => {}
  async create(partition: string, rules: EngineRules, show: boolean) {
    const page = new FakePage(partition, show, rules)
    this.setup(page)
    this.pages.push(page)
    return page
  }
  get last() {
    return this.pages[this.pages.length - 1]
  }
}

function setup(configure: (settings: ReturnType<typeof defaultSettings>) => void = () => {}) {
  const settings = defaultSettings()
  configure(settings)
  const engine = new FakeEngine()
  const audits: AuditEvent[] = []
  const stops: string[] = []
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
    audit: (event) => audits.push(event),
    now: () => t,
    after: (ms, fn) => {
      // Short waits (the settle polling) pass at once; long ones (load limit, idle) wait for the test to advance the clock.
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
    stopRun: (threadId) => stops.push(threadId)
  })
  const run = (over: Partial<BrowserRun> = {}): BrowserRun => ({ threadId: 't1', kind: 'attended', origin: 'desktop', ...over })
  const call = async (request: BrowserHostRequest): Promise<BrowserReply> => {
    const reply = await manager.handle(request)
    const parsed = browserReply.parse(JSON.parse(reply.message))
    expect(reply.ok).toBe(parsed.ok)
    return parsed
  }
  const open = (url: string, over: Partial<BrowserRun> = {}, extra: Partial<Extract<BrowserHostRequest, { action: 'browser.open' }>> = {}) => call({ action: 'browser.open', run: run(over), url, maxChars: 15_000, ...extra })
  return { manager, engine, settings, audits, stops, advance, run, call, open }
}

const code = (reply: BrowserReply) => (reply.ok ? 'ok' : reply.code)

describe('browser manager', () => {
  it('AC-1.1 open returns the final address (after a redirect), the title and the outline', async () => {
    const { engine, open } = setup()
    engine.setup = (page) => page.scripts.set('a.example', { finalUrl: 'https://www.a.example/home', title: 'Home page', tree: pageTree('Welcome') })
    const reply = await open('https://a.example/start')
    expect(reply).toMatchObject({ ok: true, url: 'https://www.a.example/home', title: 'Home page' })
    if (reply.ok) {
      expect(reply.outline).toContain('# Welcome')
      expect(reply.outline).toContain('[e1] link "More"')
    }
  })

  it('AC-1.2 the outline is taken after settling', async () => {
    const { engine, open } = setup()
    engine.setup = (page) => {
      page.treeSeq = (call) => (call < 4 ? pageTree(`loading ${call}`) : pageTree('final text'))
    }
    const reply = await open('https://a.example/')
    expect(reply.ok && reply.outline).toContain('final text')
    expect(reply.ok && reply.outline).not.toContain('loading')
  })

  it('AC-1.9 a load that does not finish in 30 s fails with timeout and the browser stays on the previous page', async () => {
    const { engine, open, advance, call, run } = setup()
    engine.setup = (page) => page.scripts.set('slow.example', { hang: true })
    expect(code(await open('https://a.example/'))).toBe('ok')
    const slow = open('https://slow.example/')
    await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
    advance(29_999)
    advance(1)
    expect(code(await slow)).toBe('timeout')
    expect(engine.last.currentUrl()).toBe('https://a.example/')
    const read = await call({ action: 'browser.read', run: run(), maxChars: 15_000 })
    expect(read.ok && read.url).toBe('https://a.example/')
  })

  it('AC-1.10 never offers to continue: every load failure is an error with its reason', async () => {
    const { engine, open } = setup()
    await open('https://a.example/')
    const failures: Array<[LoadFailure, string]> = [
      ['offline', 'offline'],
      ['dns', 'dns'],
      ['certificate', 'certificate'],
      ['timeout', 'timeout'],
      ['refused', 'refused'],
      ['other', 'load-failed']
    ]
    for (const [failed, expected] of failures) {
      engine.last.scripts.set('f.example', { failed })
      expect(code(await open('https://f.example/')), failed).toBe(expected)
    }
  })

  it('AC-1.11 nothing is downloaded and the error says it is a file', async () => {
    const { engine, open } = setup()
    engine.setup = (page) => page.scripts.set('f.example', { failed: 'file' })
    expect(code(await open('https://f.example/a.pdf'))).toBe('file')
  })

  it('AC-1.7 read, find, look and scroll with no page fail with use browser_open first', async () => {
    const { call, run, open, engine } = setup()
    const tools = async () => [
      code(await call({ action: 'browser.read', run: run(), maxChars: 15_000 })),
      code(await call({ action: 'browser.find', run: run(), query: 'x', maxChars: 15_000 })),
      code(await call({ action: 'browser.look', run: run() })),
      code(await call({ action: 'browser.scroll', run: run(), to: 'down', screens: 1 }))
    ]
    expect(await tools()).toEqual(['no-page', 'no-page', 'no-page', 'no-page'])
    await open('https://a.example/')
    expect(await tools()).not.toContain('no-page')
    await call({ action: 'browser.close', run: run() })
    expect(await tools()).toEqual(['no-page', 'no-page', 'no-page', 'no-page'])
    await open('https://a.example/')
    engine.last.closedCb()
    expect(await tools()).toEqual(['no-page', 'no-page', 'no-page', 'no-page'])
  })

  it('AC-1.6 scroll reports the percentage and whether there is more', async () => {
    const { call, run, open } = setup()
    await open('https://a.example/')
    const down = await call({ action: 'browser.scroll', run: run(), to: 'down', screens: 3 })
    expect(down).toMatchObject({ ok: true, scroll: { percent: 30, more: true } })
    expect(await call({ action: 'browser.scroll', run: run(), to: 'bottom', screens: 1 })).toMatchObject({ ok: true, scroll: { percent: 100, more: false } })
  })

  it('AC-1.12 a tool that receives an old ref fails with stale reference', async () => {
    const { manager, engine, open, call, run } = setup()
    const first = await open('https://a.example/')
    expect(first.ok && first.outline).toContain('[e2] button "Go"')
    expect(await manager.checkRef(run(), 'e2')).toBe('ok')
    expect(await manager.checkRef(run(), 'e99')).toBe('stale-ref')
    // the person clicks a link: the page changes under the same numbers
    engine.last.tree_ = [node('RootWebArea', '', [node('button', 'Different')])]
    expect(await manager.checkRef(run(), 'e2')).toBe('stale-ref')
    const read = await call({ action: 'browser.read', run: run(), maxChars: 15_000 })
    expect(read.ok && read.outline).toContain('[e1] button "Different"')
    expect(await manager.checkRef(run(), 'e1')).toBe('ok')
    expect(await manager.checkRef(run({ threadId: 'other' }), 'e1')).toBe('in-use')
  })

  it('AC-1.13 find through the manager', async () => {
    const { call, run, open } = setup()
    await open('https://a.example/')
    const found = await call({ action: 'browser.find', run: run(), query: 'go', maxChars: 15_000 })
    expect(found.ok && found.outline).toBe('[e2] button "Go"')
    expect((await call({ action: 'browser.find', run: run(), query: 'zzz', maxChars: 15_000 })).ok && true).toBe(true)
  })

  it('AC-1.5 look returns the picture as base64 and never a path', async () => {
    const { call, run, open } = setup()
    await open('https://a.example/')
    const look = await call({ action: 'browser.look', run: run() })
    expect(look.ok && Buffer.from(look.outline, 'base64').toString()).toBe('jpeg-bytes')
  })

  it('AC-2.5 a second thread gets in use and the first is not disturbed', async () => {
    const { engine, open, call, run } = setup()
    await open('https://a.example/')
    expect(code(await open('https://b.example/', { threadId: 't2' }))).toBe('in-use')
    expect(code(await call({ action: 'browser.read', run: run({ threadId: 't2' }), maxChars: 15_000 }))).toBe('in-use')
    expect(engine.pages).toHaveLength(1)
    expect(engine.last.destroyed).toBe(0)
    expect(engine.last.loads).toEqual(['https://a.example/'])
    expect(code(await call({ action: 'browser.read', run: run(), maxChars: 15_000 }))).toBe('ok')
  })

  it('AC-2.2 Stop cancels the call in flight, the window stays and nothing more reaches the model', async () => {
    const { engine, open, stops } = setup()
    engine.setup = (page) => page.scripts.set('slow.example', { hang: true })
    const pending = open('https://slow.example/')
    await new Promise((r) => setTimeout(r, 0))
    engine.last.stopCb()
    const reply = await pending
    expect(reply).toEqual({ ok: false, code: 'cancelled' })
    expect(engine.last.destroyed).toBe(0)
    expect(stops).toEqual(['t1'])
  })

  it('AC-2.2 Stop during settle ends the wait with no outline', async () => {
    const { engine, open, stops } = setup()
    let n = 0
    engine.setup = (page) => {
      page.treeSeq = () => {
        n++
        if (n === 3) page.stopCb()
        return pageTree(`changing ${n}`)
      }
    }
    expect(await open('https://a.example/')).toEqual({ ok: false, code: 'cancelled' })
    expect(stops).toEqual(['t1'])
    expect(engine.last.destroyed).toBe(0)
  })

  it('AC-2.3 after the person closes the window, open makes a new clean browser; other tools fail as AC-1.7', async () => {
    const { engine, open, call, run } = setup()
    await open('https://a.example/')
    const first = engine.last
    first.closedCb()
    expect(code(await call({ action: 'browser.read', run: run(), maxChars: 15_000 }))).toBe('no-page')
    expect(code(await open('https://a.example/'))).toBe('ok')
    expect(engine.pages).toHaveLength(2)
    expect(engine.last.partition).not.toBe(first.partition)
  })

  it('AC-3.1 each run gets a new partition name without the persist prefix', async () => {
    const { engine, open, call, run } = setup()
    await open('https://a.example/')
    await call({ action: 'browser.close', run: run() })
    await open('https://a.example/')
    await call({ action: 'browser.close', run: run() })
    await open('https://a.example/', { threadId: 't2' })
    const names = engine.pages.map((p) => p.partition)
    expect(new Set(names).size).toBe(3)
    for (const name of names) expect(name).not.toMatch(/^persist:/)
  })

  it('AC-3.10 run end, five idle minutes and browser_close destroy the browser and close the window', async () => {
    const { engine, open, call, run, advance } = setup()
    await open('https://a.example/')
    await call({ action: 'browser.close', run: run() })
    expect(engine.last.destroyed).toBe(1)
    // idle: exactly 300 000 ms
    await open('https://a.example/')
    advance(299_999)
    expect(engine.last.destroyed).toBe(0)
    advance(1)
    expect(engine.last.destroyed).toBe(1)
    expect(code(await call({ action: 'browser.read', run: run(), maxChars: 15_000 }))).toBe('no-page')
    // a call resets the idle clock
    await open('https://a.example/')
    advance(200_000)
    await call({ action: 'browser.read', run: run(), maxChars: 15_000 })
    advance(200_000)
    expect(engine.last.destroyed).toBe(0)
    advance(100_000)
    expect(engine.last.destroyed).toBe(1)
  })

  it('AC-3.10 closeAll destroys the browser', async () => {
    const { engine, open, manager } = setup()
    await open('https://a.example/')
    manager.closeAll()
    expect(engine.last.destroyed).toBe(1)
  })

  it('AC-7.2 the 41st open in a run fails with the limit', async () => {
    const { open, engine } = setup()
    for (let i = 0; i < 40; i++) expect(code(await open(`https://a.example/${i}`)), String(i)).toBe('ok')
    expect(code(await open('https://a.example/41'))).toBe('limit')
    expect(engine.last.loads).toHaveLength(40)
  })

  it('AC-4.9 the card is shown before the site loads, per site and per task, forgotten at the end', async () => {
    const { engine, open, call, run } = setup()
    const entry = { entry: { host: 'chase.com' } }
    const ok = await open('https://www.chase.com/login', {}, entry)
    expect(code(ok)).toBe('ok')
    expect(engine.last.entryAsks).toEqual(['www.chase.com'])
    // the card came before the load
    expect(engine.last.loads).toEqual(['https://www.chase.com/login'])
    // the same site again: no second card
    await open('https://www.chase.com/accounts', {}, entry)
    expect(engine.last.entryAsks).toHaveLength(1)
    // a second site is still blocked, and so is the same name without the person's request
    expect(code(await open('https://gmail.com/'))).toBe('category')
    expect(code(await open('https://mybank.example/', {}, { entry: { host: 'chase.com' } }))).toBe('category')
    // the exception is forgotten when the run ends
    await call({ action: 'browser.close', run: run() })
    expect(code(await open('https://www.chase.com/login'))).toBe('category')
  })

  it('AC-4.9 deny gives entry-denied and nothing loads; an unattended run never gets the card', async () => {
    const { engine, open } = setup()
    engine.setup = (page) => {
      page.entryAnswer = 'deny'
    }
    expect(code(await open('https://chase.com/', {}, { entry: { host: 'chase.com' } }))).toBe('entry-denied')
    expect(engine.last.loads).toEqual([])
    const unattended = setup()
    expect(code(await unattended.open('https://chase.com/', { kind: 'unattended' }, { entry: { host: 'chase.com' } }))).toBe('category')
    expect(unattended.engine.pages).toHaveLength(0)
  })

  it('AC-4.9 a redirect to another blocked host is refused', async () => {
    const { engine, open } = setup()
    engine.setup = (page) => page.scripts.set('a.example', { refuseHost: { reason: 'category', host: 'mail.google.com' } })
    expect(await open('https://a.example/')).toMatchObject({ ok: false, code: 'category', category: 'mail' })
  })

  it('AC-4.10 browser.blocked.override audit', async () => {
    const { audits, open } = setup()
    await open('https://www.chase.com/login?acct=SENTINEL', {}, { entry: { host: 'chase.com' } })
    const override = audits.filter((e) => e.action === 'browser.blocked.override')
    expect(override).toHaveLength(1)
    expect(override[0].detail).toEqual({ host: 'www.chase.com', category: 'bank' })
    expect(JSON.stringify(audits)).not.toContain('SENTINEL')
  })

  it('AC-4.1 private and own-list addresses are refused before any browser is made', async () => {
    const { engine, open } = setup((s) => {
      s.browser.blocked = ['blocked.example']
    })
    expect(code(await open('http://127.0.0.1:8080/'))).toBe('private')
    expect(code(await open('http://localhost/'))).toBe('private')
    expect(code(await open('https://sub.blocked.example/'))).toBe('own-list')
    expect(code(await open('javascript:alert(1)'))).toBe('bad-url')
    expect(engine.pages).toHaveLength(0)
  })

  it('AC-4.5 an always-allowed keyword host opens', async () => {
    const { open } = setup((s) => {
      s.browser.allowed = ['mybank.example']
    })
    expect(code(await open('https://mybank.example/'))).toBe('ok')
    expect(code(await open('https://chase.com/'))).toBe('category')
  })

  it('AC-6.4 with the switch off every call fails not available', async () => {
    const { open } = setup((s) => {
      s.browser.enabled = false
    })
    expect(code(await open('https://a.example/'))).toBe('switch-off')
  })

  it('AC-6.2 an unattended run shows no window', async () => {
    const { engine, open } = setup()
    await open('https://a.example/', { kind: 'unattended' })
    expect(engine.last.shown).toBe(false)
    const attended = setup()
    await attended.open('https://a.example/')
    expect(attended.engine.last.shown).toBe(true)
  })

  it('AC-6.3 no session is shared: two unattended runs never reuse a browser and none gets the exception', async () => {
    const { engine, open, call, run } = setup()
    await open('https://a.example/', { kind: 'unattended', threadId: 'r1' })
    const first = engine.last.partition
    await call({ action: 'browser.close', run: run({ threadId: 'r1', kind: 'unattended' }) })
    await open('https://a.example/', { kind: 'unattended', threadId: 'r2' })
    expect(engine.last.partition).not.toBe(first)
    expect(code(await open('https://chase.com/', { kind: 'unattended', threadId: 'r2' }, { entry: { host: 'chase.com' } }))).toBe('category')
  })

  it('AC-7.3 one audit line per outcome of every tool, with host, outcome and kind, never path, query, text or question', async () => {
    const { audits, open, call, run } = setup()
    await open('https://a.example/secret/path?token=SENTINEL')
    await call({ action: 'browser.read', run: run(), maxChars: 15_000 })
    await call({ action: 'browser.find', run: run(), query: 'SENTINEL-QUESTION', maxChars: 15_000 })
    await call({ action: 'browser.look', run: run() })
    await call({ action: 'browser.scroll', run: run(), to: 'down', screens: 1 })
    await call({ action: 'browser.close', run: run() })
    const lines = audits.filter((e) => e.action.startsWith('browser.') && e.action !== 'browser.blocked.override')
    expect(lines.map((e) => e.action)).toEqual(['browser.open', 'browser.read', 'browser.find', 'browser.look', 'browser.scroll', 'browser.close'])
    expect(lines[0].detail).toEqual({ host: 'a.example', outcome: 'ok', kind: 'attended' })
    expect(lines[1].detail).toEqual({ host: 'a.example', outcome: 'ok', kind: 'attended' })
    expect(JSON.stringify(audits)).not.toMatch(/SENTINEL|secret|path|token/)
  })

  it('AC-4.8 the audit entry of a refusal has the host and the reason', async () => {
    const { audits, open } = setup()
    await open('https://www.chase.com/login?x=SENTINEL')
    await open('http://127.0.0.1/admin')
    expect(audits.map((e) => e.detail)).toEqual([
      { host: 'www.chase.com', outcome: 'category', kind: 'attended' },
      { host: '127.0.0.1', outcome: 'private', kind: 'attended' }
    ])
    expect(JSON.stringify(audits)).not.toMatch(/SENTINEL|admin|login/)
  })

  it('AC-3.4 the notes of the session reach the next result once', async () => {
    const { engine, open, call, run } = setup()
    await open('https://a.example/')
    engine.last.rules.note('download')
    engine.last.rules.refused('external-protocol', 'x.example')
    engine.last.rules.refused('non-get-navigation', 'x.example')
    const read = await call({ action: 'browser.read', run: run(), maxChars: 15_000 })
    expect(read.ok && read.notes).toEqual(['download', 'protocol', 'non-get'])
    const again = await call({ action: 'browser.read', run: run(), maxChars: 15_000 })
    expect(again.ok && again.notes).toEqual([])
  })

  it('AC-2.4 the next outline shows the page the person navigated to', async () => {
    const { engine, open, call, run } = setup()
    await open('https://a.example/')
    engine.last.url = 'https://a.example/clicked'
    engine.last.tree_ = pageTree('Clicked page')
    const read = await call({ action: 'browser.read', run: run(), maxChars: 15_000 })
    expect(read).toMatchObject({ ok: true, url: 'https://a.example/clicked' })
    expect(read.ok && read.outline).toContain('Clicked page')
  })

  it('AC-2.6 the next outline shows the page behind a check the person solved; nothing clicks for Alma', async () => {
    const { engine, open, call, run } = setup()
    engine.setup = (page) => page.scripts.set('a.example', { tree: [node('RootWebArea', '', [node('heading', 'Verify you are human')])] })
    const first = await open('https://a.example/')
    expect(first.ok && first.outline).toContain('Verify you are human')
    engine.last.tree_ = pageTree('The real content')
    const read = await call({ action: 'browser.read', run: run(), maxChars: 15_000 })
    expect(read.ok && read.outline).toContain('The real content')
    // the page object has no way to click or type: this stage never calls one
    expect(Object.keys(Object.getPrototypeOf(engine.last)).sort()).not.toEqual(expect.arrayContaining(['click', 'type']))
  })
})
