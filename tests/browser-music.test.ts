// Spec 046 AC-7.12 and AC-7.13: music that Alma's browser plays keeps playing while the page view is hidden and is not closed for idleness.
// Page structure is RECONSTRUCTED (046 T85 not run): see support/youtube-fakes.
import { describe, expect, it } from 'vitest'
import { type DockHost, PanelDock } from '../src/main/browser/dock'
import type { BrowserBarState } from '../src/shared/browser/bar'
import type { Rect } from '../src/shared/browser/dock'
import { youtubeWatchUrl } from '../src/shared/youtube-play'
import { managerRig, SONG, watchTree } from './support/youtube-fakes'

const WATCH = youtubeWatchUrl(SONG)
const STATE: BrowserBarState = { address: '', status: { key: 'browser.status.idle' }, language: 'en', busy: false }

class FakeHost implements DockHost {
  calls: string[] = []
  bounds: (Rect | null)[] = []
  facts = { visible: true, minimized: false, content: { width: 1200, height: 800 }, zoom: 1 }
  attach() {
    this.calls.push('attach')
  }
  detach() {
    this.calls.push('detach')
  }
  setBounds(bounds: Rect | null) {
    this.calls.push('setBounds')
    this.bounds.push(bounds)
  }
  windowFacts() {
    return this.facts
  }
  showInactive() {}
  sendState() {}
  focusAddress() {}
  focusChat() {}
  focusPage() {}
}

const routes = (url: string) => (url.startsWith('https://www.youtube.com/') ? { tree: watchTree('playing') } : { tree: [] })
const signal = () => new AbortController().signal

/** A page the tool started and unmuted; the page is audible. */
async function playing() {
  const rig = managerRig(routes)
  const port = rig.manager.flowPort(rig.run(), signal())
  await port.open(WATCH)
  await port.unmute()
  const page = rig.engine.pages[0]
  if (!page) throw new Error('no page')
  page.audibleNow = true
  /** Time passes in steps, as the real timers fire one after another. */
  const pass = (ms: number) => {
    for (let spent = 0; spent < ms; spent += 10_000) rig.advance(10_000)
  }
  return { ...rig, port, page, pass }
}

describe('AC-7.12 (046) hiding the page view does not stop a page that the YouTube tool started', () => {
  it('a collapsed panel, a hidden window and a minimized window hide the view and never close or detach it', () => {
    const host = new FakeHost()
    const dock = new PanelDock(host)
    dock.open(STATE)
    dock.setSlot({ x: 700, y: 60, width: 500, height: 600 })
    expect(host.bounds.at(-1)).not.toBeNull()
    for (const facts of [{ minimized: true }, { visible: false }]) {
      host.facts = { ...host.facts, visible: true, minimized: false, ...facts }
      dock.refresh()
      expect(host.bounds.at(-1)).toBeNull()
      expect(host.calls).not.toContain('detach')
      host.facts = { ...host.facts, visible: true, minimized: false }
      dock.refresh()
      expect(host.bounds.at(-1)).not.toBeNull()
    }
  })

  it('the session and its sound stay as they are while the view is hidden: nothing in the manager ends or mutes the page', async () => {
    const { page, pass, engine } = await playing()
    expect(page.audio.at(-1)).toBe(true)
    // The view is hidden by the dock only; the manager is not told, and the idle rule does not end a page that plays.
    pass(30 * 60_000)
    expect(page.destroyed).toBe(0)
    expect(page.audio.at(-1)).toBe(true)
    expect(engine.pages).toHaveLength(1)
  })
})

describe('AC-7.13 (046) the 5-minute idle close does not run while the page plays sound and runs again when it stops', () => {
  it('stays open for as long as sound goes on, with no cap', async () => {
    const { page, pass } = await playing()
    pass(60 * 60_000)
    expect(page.destroyed).toBe(0)
  })

  it('closes 5 minutes after the sound stops, not before', async () => {
    const { page, pass } = await playing()
    pass(10 * 60_000)
    page.audibleNow = false
    pass(4 * 60_000)
    expect(page.destroyed).toBe(0)
    pass(2 * 60_000)
    expect(page.destroyed).toBe(1)
  })

  it('a page the tool did not start keeps today\'s rule: 5 idle minutes end it, sound or not', async () => {
    const rig = managerRig(routes)
    await rig.manager.handle({ action: 'browser.open', run: rig.run(), url: WATCH, maxChars: 15_000 })
    const page = rig.engine.pages[0]
    if (!page) throw new Error('no page')
    page.audibleNow = true
    for (let spent = 0; spent < 6 * 60_000; spent += 10_000) rig.advance(10_000)
    expect(page.destroyed).toBe(1)
  })

  it('a page that left youtube.com is no longer the music: the idle rule applies again', async () => {
    const { page, port, manager, run, pass } = await playing()
    await manager.handle({ action: 'browser.open', run: run(), url: 'https://other.example/', maxChars: 15_000 })
    page.audibleNow = true
    pass(6 * 60_000)
    expect(page.destroyed).toBe(1)
    expect(port).toBeDefined()
  })

  it('Close and browser_close still end a page that plays', async () => {
    const closed = await playing()
    closed.page.closedCb()
    expect(closed.page.destroyed).toBe(1)
    const viaTool = await playing()
    await viaTool.manager.handle({ action: 'browser.close', run: viaTool.run() })
    expect(viaTool.page.destroyed).toBe(1)
    viaTool.pass(10 * 60_000)
    expect(viaTool.page.destroyed).toBe(1)
  })
})
