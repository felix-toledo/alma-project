// Spec 055: the dock controller and the panel's channels in main, with fakes (no electron).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { type DockHost, PanelDock } from '../src/main/browser/dock'
import { type IpcLike, registerPanelChannels } from '../src/main/browser/panel-ipc'
import type { PanelCommands } from '../src/main/browser/panel-ipc'
import type { BrowserBarState } from '../src/shared/browser/bar'
import type { Rect } from '../src/shared/browser/dock'

const STATE: BrowserBarState = { address: '', status: { key: 'browser.status.idle' }, language: 'en', busy: false }

class FakeHost implements DockHost {
  calls: string[] = []
  bounds: (Rect | null)[] = []
  states: (BrowserBarState | null)[] = []
  facts = { visible: true, minimized: false, content: { width: 1280, height: 800 }, zoom: 1 }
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
  showInactive() {
    this.calls.push('showInactive')
  }
  sendState(state: BrowserBarState | null) {
    this.calls.push('sendState')
    this.states.push(state)
  }
  focusAddress() {
    this.calls.push('focusAddress')
  }
  focusChat() {
    this.calls.push('focusChat')
  }
  focusPage() {
    this.calls.push('focusPage')
  }
}

const slot: Rect = { x: 700, y: 60, width: 500, height: 600 }

describe('the dock controller', () => {
  it('AC-1.2 an attended run attaches to the main window and creates no other', () => {
    const host = new FakeHost()
    new PanelDock(host).open(STATE)
    expect(host.calls).toEqual(['attach', 'sendState'])
    expect(host.states).toEqual([STATE])
  })

  it('AC-1.3 a hidden main window is shown without focus, a minimized one is left', () => {
    const hidden = new FakeHost()
    hidden.facts.visible = false
    new PanelDock(hidden).open(STATE)
    expect(hidden.calls).toContain('showInactive')
    for (const facts of [{ visible: false, minimized: true }, { visible: true, minimized: false }, { visible: true, minimized: true }]) {
      const host = new FakeHost()
      host.facts = { ...host.facts, ...facts }
      new PanelDock(host).open(STATE)
      expect(host.calls).not.toContain('showInactive')
    }
  })

  it('AC-3.3 only valid slots move the view', () => {
    const host = new FakeHost()
    const dock = new PanelDock(host)
    dock.open(STATE)
    dock.setSlot(slot)
    expect(host.bounds.at(-1)).toEqual(slot)
    host.facts.zoom = 1.25
    dock.setSlot({ x: 400, y: 40, width: 400, height: 400 })
    expect(host.bounds.at(-1)).toEqual({ x: 500, y: 50, width: 500, height: 500 })
    // beyond the content: clamped
    host.facts.zoom = 1
    dock.setSlot({ x: 1000, y: 0, width: 900, height: 9000 })
    expect(host.bounds.at(-1)).toEqual({ x: 1000, y: 0, width: 280, height: 800 })
    // garbage changes nothing
    const before = host.bounds.length
    for (const bad of [{ x: -1, y: 0, width: 1, height: 1 }, 'x', undefined, { x: 0.5, y: 0, width: 1, height: 1 }, [1, 2, 3, 4]]) dock.setSlot(bad)
    expect(host.bounds).toHaveLength(before)
    // null hides; the same slot back shows again
    dock.setSlot(null)
    expect(host.bounds.at(-1)).toBeNull()
    dock.setSlot(slot)
    expect(host.bounds.at(-1)).toEqual(slot)
  })

  it('AC-3.4 windowFacts follow the panel', () => {
    const host = new FakeHost()
    const dock = new PanelDock(host)
    dock.open(STATE)
    expect(dock.windowFacts().visible).toBe(false)
    dock.setSlot(slot)
    expect(dock.windowFacts()).toMatchObject({ visible: true, minimized: false })
    host.facts.visible = false
    expect(dock.windowFacts().visible).toBe(false)
    host.facts = { ...host.facts, visible: true, minimized: true }
    expect(dock.windowFacts()).toMatchObject({ visible: false, minimized: true })
    host.facts.minimized = false
    expect(dock.windowFacts().visible).toBe(true)
    dock.setSlot(null)
    expect(dock.windowFacts().visible).toBe(false)
    dock.setSlot(slot)
    dock.close()
    expect(dock.windowFacts().visible).toBe(false)
  })

  it('AC-3.4 the view follows the window: hidden or minimized hides it, restoring shows it again', () => {
    const host = new FakeHost()
    const dock = new PanelDock(host)
    dock.open(STATE)
    dock.setSlot(slot)
    host.facts.minimized = true
    dock.refresh()
    expect(host.bounds.at(-1)).toBeNull()
    host.facts.minimized = false
    dock.refresh()
    expect(host.bounds.at(-1)).toEqual(slot)
  })

  it('AC-1.4 close detaches the view and sends null', () => {
    const host = new FakeHost()
    const dock = new PanelDock(host)
    dock.open(STATE)
    dock.setSlot(slot)
    host.calls.length = 0
    dock.close()
    expect(host.calls).toEqual(['setBounds', 'detach', 'sendState'])
    expect(host.bounds.at(-1)).toBeNull()
    expect(host.states.at(-1)).toBeNull()
    // after close nothing moves any more
    dock.setSlot(slot)
    dock.setState(STATE)
    expect(host.calls).toEqual(['setBounds', 'detach', 'sendState'])
  })
})

type Listener = (event: unknown, ...args: unknown[]) => unknown
class FakeIpc implements IpcLike {
  on_ = new Map<string, Listener>()
  handlers = new Map<string, Listener>()
  on(channel: string, fn: Listener) {
    this.on_.set(channel, fn)
  }
  handle(channel: string, fn: Listener) {
    this.handlers.set(channel, fn)
  }
  removeListener(channel: string) {
    this.on_.delete(channel)
  }
  removeHandler(channel: string) {
    this.handlers.delete(channel)
  }
}

function commandsFake() {
  const calls: string[] = []
  const rec = (name: string) => (...args: unknown[]) => void calls.push(`${name}${args.length ? ` ${JSON.stringify(args[0])}` : ''}`)
  const commands: PanelCommands = {
    stop: rec('stop'), take: rec('take'), give: rec('give'), close: rec('close'), back: rec('back'), forward: rec('forward'), reload: rec('reload'),
    stopLoading: rec('stopLoading'), navigate: rec('navigate'), answerEntry: rec('answerEntry'), answerKeep: rec('answerKeep'), setSlot: rec('setSlot'),
    focusPage: rec('focusPage'), state: () => STATE
  }
  return { calls, commands }
}

describe('the panel channels', () => {
  const setup = (trusted: boolean, commands: PanelCommands | undefined) => {
    const ipc = new FakeIpc()
    const rejected: string[] = []
    const off = registerPanelChannels(ipc, { trusted: () => trusted, reject: (channel) => rejected.push(channel), commands: () => commands })
    const send = (payload: unknown) => ipc.on_.get('browserpanel:cmd')?.({}, payload)
    return { ipc, rejected, off, send }
  }

  it('AC-5.3 panel commands come only from the main window and are validated', () => {
    const { calls, commands } = commandsFake()
    const ok = setup(true, commands)
    ok.send({ cmd: 'stop' })
    ok.send({ cmd: 'take' })
    ok.send({ cmd: 'give' })
    ok.send({ cmd: 'close' })
    ok.send({ cmd: 'back' })
    ok.send({ cmd: 'forward' })
    ok.send({ cmd: 'reload' })
    ok.send({ cmd: 'stop-loading' })
    ok.send({ cmd: 'focus-page' })
    ok.send({ cmd: 'answer-entry', value: true })
    ok.send({ cmd: 'answer-keep', value: false })
    ok.send({ cmd: 'navigate', address: 'example.com' })
    ok.send({ cmd: 'slot', slot })
    expect(calls).toEqual(['stop', 'take', 'give', 'close', 'back', 'forward', 'reload', 'stopLoading', 'focusPage', 'answerEntry true', 'answerKeep false', 'navigate "example.com"', `setSlot ${JSON.stringify(slot)}`])
    // malformed, unknown, no-field
    calls.length = 0
    for (const bad of [{ cmd: 'format' }, {}, null, 'stop', { cmd: 'navigate' }, { cmd: 'answer-entry', value: 'yes' }, { cmd: 'slot', slot: { x: -1, y: 0, width: 1, height: 1 } }]) ok.send(bad)
    expect(calls).toEqual([])
    expect(ok.rejected).toEqual([])
    // the state the panel reads when it mounts
    expect(ok.ipc.handlers.get('browserpanel:state')?.({})).toEqual(STATE)
  })

  it('AC-5.3 an untrusted sender does nothing and is reported', () => {
    const { calls, commands } = commandsFake()
    const bad = setup(false, commands)
    bad.send({ cmd: 'close' })
    bad.send({ cmd: 'navigate', address: 'evil.example' })
    expect(calls).toEqual([])
    expect(bad.rejected).toEqual(['browserpanel:cmd', 'browserpanel:cmd'])
    expect(() => bad.ipc.handlers.get('browserpanel:state')?.({})).toThrow()
    expect(bad.rejected.at(-1)).toBe('browserpanel:state')
  })

  it('AC-5.3 with no session nothing happens, and the returned function removes every listener', async () => {
    const none = setup(true, undefined)
    none.send({ cmd: 'close' })
    expect(none.rejected).toEqual([])
    expect(none.ipc.handlers.get('browserpanel:state')?.({})).toBeNull()
    none.off()
    expect(none.ipc.on_.size).toBe(0)
    expect(none.ipc.handlers.size).toBe(0)
    // a command that fails never escapes
    const failing = { ...commandsFake().commands, navigate: () => Promise.reject(new Error('boom')) }
    const rejecting = setup(true, failing)
    rejecting.send({ cmd: 'navigate', address: 'example.com' })
    await Promise.resolve()
  })
})

describe('the bar that was replaced', () => {
  const root = join(__dirname, '..')
  const read = (path: string): string => readFileSync(join(root, path), 'utf8')

  it('AC-5.3 the bar view, its preload and its route are gone', () => {
    expect(existsSync(join(root, 'src/preload/browser-bar.ts'))).toBe(false)
    expect(existsSync(join(root, 'src/renderer/src/browser-bar'))).toBe(false)
    expect(read('src/renderer/src/main.tsx')).not.toContain('browser-bar')
    expect(read('electron.vite.config.ts')).not.toContain('browser-bar')
    const main = read('src/main/index.ts')
    expect(main).not.toContain('barUrl')
    expect(main).not.toContain('barPreload')
    expect(read('src/main/browser/window.ts')).not.toContain('browserbar:')
  })

  it('AC-3.6 the page view is built with the page preferences only', () => {
    const window = read('src/main/browser/window.ts')
    expect(window).toContain('...PAGE_WEB_PREFERENCES')
    expect(window).not.toMatch(/preload/)
  })
})
