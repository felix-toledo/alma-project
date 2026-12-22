// Spec 046 group 7: the fixed flow main runs on Alma's browser. Page structure is RECONSTRUCTED (T85 not run): see support/youtube-fakes.
import { describe, expect, it } from 'vitest'
import { type BrowserFlowPort, openChecked, playOnYoutube, playYoutubeHost } from '../src/main/browser/youtube-play'
import type { AuditEvent } from '../src/shared/audit'
import type { AxNode } from '../src/shared/browser/outline'
import { youtubeSearchUrl } from '../src/shared/youtube'
import { youtubeWatchUrl } from '../src/shared/youtube-play'
import { ax, consentTree, managerRig, PLAY_ID, REJECT_ID, resultsTree, SONG, watchTree } from './support/youtube-fakes'

type Step = { url: string; tree: AxNode[]; onClick?: Record<number, AxNode[]> }

/** A port scripted by address; the log is every call in order. */
function fakePort(routes: Record<string, Step>, opts: { openFails?: Record<string, 'timeout' | 'blocked-site'>; onCall?: (call: string) => void } = {}) {
  const log: string[] = []
  let current: Step | undefined
  let url = ''
  const note = (call: string) => {
    log.push(call)
    opts.onCall?.(call)
  }
  const port: BrowserFlowPort = {
    async open(address) {
      note(`open:${address}`)
      const fail = opts.openFails?.[address]
      if (fail) return { ok: false, reason: fail }
      current = routes[address]
      if (!current) return { ok: false, reason: 'other' }
      url = current.url
      return { ok: true }
    },
    async read() {
      note('read')
      return current ? { tree: current.tree, url } : undefined
    },
    async press(id) {
      note(`press:${id}`)
      const next = current?.onClick?.[id]
      if (next && current) current = { ...current, tree: next }
      return true
    },
    async unmute() {
      note('unmute')
    }
  }
  return { port, log }
}

const SEARCH = youtubeSearchUrl('the real song')
const WATCH = youtubeWatchUrl(SONG)
const results: Step = { url: SEARCH, tree: resultsTree() }
const watchPaused: Step = { url: WATCH, tree: watchTree('paused'), onClick: { [PLAY_ID]: watchTree('playing') } }
const audits = () => {
  const events: AuditEvent[] = []
  return { events, audit: (event: AuditEvent) => void events.push(event) }
}
const flow = (port: BrowserFlowPort, signal = new AbortController().signal) => {
  const a = audits()
  return { ...a, run: () => playOnYoutube('the real song', { port, audit: a.audit, signal }) }
}

describe('playOnYoutube', () => {
  it('AC-7.1 (046) the flow searches, opens the first organic result and presses play with no person click', async () => {
    const { port, log } = fakePort({ [SEARCH]: results, [WATCH]: watchPaused })
    expect(await flow(port).run()).toEqual({ ok: true, playing: true, title: 'The real song' })
    expect(log).toEqual([`open:${SEARCH}`, 'read', `open:${WATCH}`, 'read', 'unmute', `press:${PLAY_ID}`, 'read'])
  })

  it('AC-7.1 (046) a page that plays by itself is not pressed, and a play that cannot be confirmed says so', async () => {
    const auto = fakePort({ [SEARCH]: results, [WATCH]: { url: WATCH, tree: watchTree('playing') } })
    expect(await flow(auto.port).run()).toEqual({ ok: true, playing: true, title: 'The real song' })
    expect(auto.log.filter((c) => c.startsWith('press'))).toEqual([])
    const stuck = fakePort({ [SEARCH]: results, [WATCH]: { url: WATCH, tree: watchTree('paused') } })
    expect(await flow(stuck.port).run()).toEqual({ ok: true, playing: false, title: 'The real song' })
    const unclear = fakePort({ [SEARCH]: results, [WATCH]: { url: WATCH, tree: [ax('main', '', {}, [ax('heading', 'The real song')])] } })
    expect(await flow(unclear.port).run()).toMatchObject({ ok: true, playing: false })
  })

  it('AC-7.2 (046) main refuses an address that is not one of the two', async () => {
    const { port, log } = fakePort({})
    for (const bad of ['https://evil.com/', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=x', 'https://www.youtube.com/results?search_query=a&x=1', 'javascript:alert(1)', 'https://www.youtube.com.evil.com/results?search_query=a']) {
      expect(await openChecked(port, bad), bad).toEqual({ ok: false, reason: 'other' })
    }
    expect(log).toEqual([])
    expect(await openChecked(port, SEARCH)).toMatchObject({ ok: false })
    expect(log).toEqual([`open:${SEARCH}`])
  })

  it('AC-7.2 (046) a hostile result is never followed: only the fixed watch address of the picked id is opened', async () => {
    const hostile: AxNode[] = [ax('main', '', {}, [ax('listitem', '', {}, [ax('link', 'Evil', { href: 'https://evil.com/watch?v=EEEEEEEEEEE', id: 1 })]), ax('listitem', '', {}, [ax('link', 'Redirect', { href: 'https://www.youtube.com/pagead/aclk?v=AAAAAAAAAAA', id: 2 })])])]
    const { port, log } = fakePort({ [SEARCH]: { url: SEARCH, tree: hostile } })
    expect(await flow(port).run()).toEqual({ ok: false, reason: 'no-result' })
    expect(log.filter((c) => c.startsWith('open:'))).toEqual([`open:${SEARCH}`])
  })

  it('AC-7.5 (046) a consent screen is answered with Reject all and nothing else is pressed', async () => {
    const { port, log } = fakePort({ [SEARCH]: { url: 'https://consent.youtube.com/m', tree: consentTree(), onClick: { [REJECT_ID]: resultsTree() } }, [WATCH]: watchPaused })
    expect(await flow(port).run()).toMatchObject({ ok: true, playing: true })
    expect(log.filter((c) => c.startsWith('press'))).toEqual([`press:${REJECT_ID}`, `press:${PLAY_ID}`])
  })

  it('AC-7.5 (046) any other interstitial stops with its reason and presses nothing', async () => {
    const check = fakePort({ [SEARCH]: { url: SEARCH, tree: [ax('main', '', {}, [ax('StaticText', "Sign in to confirm you're not a bot")])] } })
    expect(await flow(check.port).run()).toEqual({ ok: false, reason: 'check' })
    const gate = fakePort({ [SEARCH]: { url: SEARCH, tree: [ax('main', '', {}, [ax('StaticText', 'Sign in to confirm your age')])] } })
    expect(await flow(gate.port).run()).toEqual({ ok: false, reason: 'signin' })
    const stuckConsent = fakePort({ [SEARCH]: { url: 'https://consent.youtube.com/m', tree: [ax('dialog', 'Before you continue', {}, [ax('button', 'Accept all', { id: 10 })])] } })
    expect(await flow(stuckConsent.port).run()).toEqual({ ok: false, reason: 'consent' })
    // A consent that rejecting does not clear is not pressed a second time.
    const loop = fakePort({ [SEARCH]: { url: 'https://consent.youtube.com/m', tree: consentTree(), onClick: { [REJECT_ID]: consentTree() } } })
    expect(await flow(loop.port).run()).toEqual({ ok: false, reason: 'consent' })
    expect([check, gate, stuckConsent].flatMap((f) => f.log.filter((c) => c.startsWith('press')))).toEqual([])
    expect(loop.log.filter((c) => c.startsWith('press'))).toEqual([`press:${REJECT_ID}`])
  })

  it('AC-7.5 (046) every failure answers a reason from the fixed list and tries no other result', async () => {
    const timeout = fakePort({}, { openFails: { [SEARCH]: 'timeout' } })
    expect(await flow(timeout.port).run()).toEqual({ ok: false, reason: 'timeout' })
    const blocked = fakePort({}, { openFails: { [SEARCH]: 'blocked-site' } })
    expect(await flow(blocked.port).run()).toEqual({ ok: false, reason: 'blocked-site' })
    const none = fakePort({ [SEARCH]: { url: SEARCH, tree: [ax('main', '')] } })
    expect(await flow(none.port).run()).toEqual({ ok: false, reason: 'no-result' })
    const gone = fakePort({ [SEARCH]: results, [WATCH]: { url: WATCH, tree: watchTree('unavailable') } })
    expect(await flow(gone.port).run()).toEqual({ ok: false, reason: 'unavailable' })
    expect(gone.log.filter((c) => c.startsWith('open:'))).toEqual([`open:${SEARCH}`, `open:${WATCH}`])
    expect(gone.log).not.toContain('unmute')
    const bot = fakePort({ [SEARCH]: results, [WATCH]: { url: WATCH, tree: watchTree('check') } })
    expect(await flow(bot.port).run()).toEqual({ ok: false, reason: 'check' })
    const broken = fakePort({})
    broken.port.read = async () => {
      throw new Error('engine down: secret text')
    }
    expect(await flow(broken.port).run()).toEqual({ ok: false, reason: 'other' })
  })

  it('AC-7.6 (046) a stopped run opens nothing before the first request and stops at each step, leaving the page alone after the start', async () => {
    const before = new AbortController()
    before.abort()
    const first = fakePort({ [SEARCH]: results, [WATCH]: watchPaused })
    await flow(first.port, before.signal).run()
    expect(first.log).toEqual([])
    const steps = ['open:search', 'read', 'open:watch', 'read', 'unmute', 'press:play', 'read']
    for (let stopAt = 0; stopAt < steps.length; stopAt++) {
      const controller = new AbortController()
      let seen = 0
      const { port, log } = fakePort({ [SEARCH]: results, [WATCH]: watchPaused }, { onCall: () => void (seen++ === stopAt && controller.abort()) })
      const reply = await flow(port, controller.signal).run()
      expect(reply.ok || reply.reason, `stop at ${stopAt}`).toBeDefined()
      // After the abort nothing more is asked, and there is no call that closes or pauses the page.
      expect(log.length, `stop at ${stopAt}`).toBeLessThanOrEqual(stopAt + 1)
      expect(log.some((c) => /close|pause|stop/.test(c))).toBe(false)
    }
  })

  it('AC-7.7 (046) the audit line holds the host and the outcome only', async () => {
    const ok = fakePort({ [SEARCH]: results, [WATCH]: watchPaused })
    const a = flow(ok.port)
    await a.run()
    const b = flow(fakePort({}, { openFails: { [SEARCH]: 'timeout' } }).port)
    await b.run()
    expect(a.events).toEqual([{ action: 'youtube.play', actor: 'agent', target: 'www.youtube.com', outcome: 'ok' }])
    expect(b.events).toEqual([{ action: 'youtube.play', actor: 'agent', target: 'www.youtube.com', outcome: 'error' }])
    const blocked = flow(fakePort({}, { openFails: { [SEARCH]: 'blocked-site' } }).port)
    await blocked.run()
    expect(blocked.events[0]?.outcome).toBe('denied')
    expect(JSON.stringify(a.events)).not.toMatch(/real song|dQw4|search_query/)
  })

  it('AC-7.2 (046) the host request is validated again: a bad query opens nothing', async () => {
    const { port, log } = fakePort({})
    const a = audits()
    const deps = { flow: () => port, audit: a.audit, signal: new AbortController().signal }
    for (const query of ['', '   ', 'x'.repeat(201), 'a\nb', 42, undefined]) {
      expect(await playYoutubeHost({ query, run: { threadId: 't', kind: 'attended', origin: 'desktop' } }, deps), String(query)).toEqual({ ok: false, message: JSON.stringify({ ok: false, reason: 'other' }) })
    }
    expect(await playYoutubeHost({ query: 'x', run: { nope: 1 } }, deps)).toMatchObject({ ok: false })
    expect(log).toEqual([])
  })
})

describe('the browser under the flow', () => {
  const routes = (url: string) => {
    if (url.startsWith('https://www.youtube.com/results')) return { tree: resultsTree() }
    if (url === WATCH) return { tree: watchTree('paused') }
    if (url === 'https://other.example/') return { tree: [ax('main', 'Other')] }
    return undefined
  }

  it('AC-7.9 (046) the 40-page limit and the one-browser rule apply and a second request replaces the first (Q33)', async () => {
    const { manager, engine, run } = managerRig(routes)
    const port = manager.flowPort(run(), new AbortController().signal)
    expect(await port.open(SEARCH)).toEqual({ ok: true })
    const first = engine.pages[0]
    expect(await port.open(WATCH)).toEqual({ ok: true })
    expect(await manager.flowPort(run(), new AbortController().signal).open(SEARCH)).toEqual({ ok: true })
    // One page for every request of the run, and no second view.
    expect(engine.pages).toHaveLength(1)
    expect(engine.pages[0]).toBe(first)
    // Another run's browser is busy: the flow does not take it over.
    expect(await manager.flowPort(run({ threadId: 't2' }), new AbortController().signal).open(SEARCH)).toEqual({ ok: false, reason: 'other' })
    // The 40-page limit counts the flow's pages.
    for (let i = 0; i < 37; i++) expect(await port.open(SEARCH)).toEqual({ ok: true })
    expect(await port.open(SEARCH)).toEqual({ ok: false, reason: 'other' })
  })

  it('AC-7.3 (046) a youtube.com on the person\'s own blocked list refuses the flow with its own reason', async () => {
    const { manager, engine, run } = managerRig(routes, (s) => void s.browser.blocked.push('youtube.com'))
    expect(await manager.flowPort(run(), new AbortController().signal).open(SEARCH)).toEqual({ ok: false, reason: 'blocked-site' })
    expect(engine.pages.flatMap((p) => p.loads)).toEqual([])
  })

  it('AC-7.11 (046) the browser switch off refuses the flow with browser-off', async () => {
    const { manager, run } = managerRig(routes, (s) => void (s.browser.enabled = false))
    expect(await manager.flowPort(run(), new AbortController().signal).open(SEARCH)).toEqual({ ok: false, reason: 'browser-off' })
  })

  it('AC-7.1 (046) the port reads the tree and presses a node of the page without the model-facing tools', async () => {
    const { manager, engine, run } = managerRig(routes)
    const port = manager.flowPort(run(), new AbortController().signal)
    await port.open(SEARCH)
    const read = await port.read()
    expect(read?.url).toBe(SEARCH)
    expect(read?.tree).toEqual(resultsTree())
    expect(await port.press(7)).toBe(true)
    expect(engine.pages[0]?.clicks).toEqual([7])
  })
})

describe('the sound of the page', () => {
  const routes = (url: string) => {
    if (url.startsWith('https://www.youtube.com/')) return { tree: watchTree('paused') }
    if (url === 'https://other.example/') return { tree: [ax('main', 'Other')] }
    return undefined
  }
  const signal = () => new AbortController().signal

  it('AC-7.3 (046) the page is unmuted only for this tool and only on youtube.com, any navigation away mutes the browser again, and a blocked youtube.com refuses the tool with no fallback', async () => {
    const { manager, engine, run } = managerRig(routes)
    const port = manager.flowPort(run(), signal())
    await port.open(WATCH)
    const page = engine.pages[0]
    // The browser starts muted and a page loaded by anyone else stays muted.
    expect(page?.audio.at(-1)).toBe(false)
    await port.unmute()
    expect(page?.audio.at(-1)).toBe(true)
    // Alma's own browser_open away from youtube.com: muted again, and it stays muted on coming back.
    await manager.handle({ action: 'browser.open', run: run(), url: 'https://other.example/', maxChars: 15_000 })
    expect(page?.audio.at(-1)).toBe(false)
    await manager.handle({ action: 'browser.open', run: run(), url: WATCH, maxChars: 15_000 })
    expect(page?.audio.at(-1)).toBe(false)
    // The person's own navigation away mutes it as well.
    await port.unmute()
    expect(page?.audio.at(-1)).toBe(true)
    page?.personGoes('https://other.example/')
    expect(page?.audio.at(-1)).toBe(false)
    // An unmute asked while the page is not on youtube.com does nothing.
    await port.unmute()
    expect(page?.audio.at(-1)).toBe(false)
    // A look-alike host does not count.
    page?.personGoes('https://www.youtube.com.evil.com/watch')
    await port.unmute()
    expect(page?.audio.at(-1)).toBe(false)
    // A person's blocked youtube.com refuses the tool and loads nothing.
    const blocked = managerRig(routes, (s) => void s.browser.blocked.push('youtube.com'))
    expect(await blocked.manager.flowPort(blocked.run(), signal()).open(WATCH)).toEqual({ ok: false, reason: 'blocked-site' })
    expect(blocked.engine.pages).toHaveLength(0)
  })

  it('AC-7.3 (046) a page of a run that never used the flow is never unmuted', async () => {
    const { manager, engine, run } = managerRig(routes)
    await manager.handle({ action: 'browser.open', run: run(), url: WATCH, maxChars: 15_000 })
    expect(engine.pages[0]?.audio).not.toContain(true)
  })
})

describe('the host request', () => {
  it('AC-7.2 (046) main refuses a run that is not attended whatever the coordinator offered, and ends the port it used', async () => {
    const calls: string[] = []
    const flow = () => ({ open: async () => ({ ok: false as const, reason: 'other' as const }), read: async () => undefined, press: async () => false, unmute: async () => {}, release: () => void calls.push('release') })
    const deps = { flow, audit: () => {}, signal: new AbortController().signal }
    const refused = await playYoutubeHost({ query: 'x', run: { threadId: 't', kind: 'unattended', origin: 'desktop' } }, deps)
    expect(refused.ok).toBe(false)
    expect(calls).toEqual([])
    await playYoutubeHost({ query: 'x', run: { threadId: 't', kind: 'attended', origin: 'desktop' } }, deps)
    expect(calls).toEqual(['release'])
  })
})
