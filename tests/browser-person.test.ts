// Spec 055: what the person does in the docked panel, seen from the manager (typed addresses, history, busy, idle, closing) with the fake page.
import { describe, expect, it } from 'vitest'
import { RUN, rig } from './support/browser-act-fake'

const UNATTENDED = { ...RUN, kind: 'unattended' as const, origin: 'telegram' as const }
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

async function opened(configure?: Parameters<typeof rig>[0]) {
  const r = rig(configure)
  await r.open()
  const page = r.engine.last
  const panel = () => {
    const commands = r.manager.panelCommands()
    if (!commands) throw new Error('no panel')
    return commands
  }
  const lastNote = () => page.addressNotes.at(-1)
  return { r, page, panel, lastNote }
}

describe('the panel is busy while a call runs', () => {
  it('AC-5.2 busy is set for any call and cleared when it ends', async () => {
    const { r, page } = await opened()
    for (const request of [
      { action: 'browser.read', run: RUN, maxChars: 15_000 },
      { action: 'browser.find', run: RUN, query: 'Search', maxChars: 15_000 },
      { action: 'browser.scroll', run: RUN, to: 'down', screens: 1 },
      { action: 'browser.look', run: RUN }
    ] as const) {
      page.busy.length = 0
      await r.call(request)
      expect(page.busy, request.action).toContain(true)
      expect(page.busy.at(-1), request.action).toBe(false)
    }
    // an aborted call
    page.busy.length = 0
    page.scroll = async () => {
      page.stopCb()
      return new Promise(() => {})
    }
    expect(await r.call({ action: 'browser.scroll', run: RUN, to: 'down', screens: 1 })).toMatchObject({ ok: false, code: 'cancelled' })
    expect(page.busy.at(-1)).toBe(false)
    // a call that throws
    page.busy.length = 0
    page.tree = async () => {
      throw new Error('boom')
    }
    await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 }).catch(() => {})
    expect(page.busy).toContain(true)
    expect(page.busy.at(-1)).toBe(false)
  })
})

describe('a typed address', () => {
  it('AC-4.2 a typed private or own-listed address is refused and nothing is requested', async () => {
    const { r, page, panel, lastNote } = await opened((settings) => settings.browser.blocked.push('blocked.example'))
    const loads = page.loads.length
    await panel().navigate('192.168.1.1')
    expect(lastNote()).toEqual({ key: 'browser.dock.refused.private' })
    await panel().navigate('https://localhost')
    expect(lastNote()).toEqual({ key: 'browser.dock.refused.private' })
    await panel().navigate('blocked.example/inbox')
    expect(lastNote()).toEqual({ key: 'browser.dock.refused.ownList' })
    expect(page.loads.length).toBe(loads)
    expect(page.entryAsks).toEqual([])
    expect(JSON.stringify(r.audits.filter((a) => a.action === 'browser.person.navigate'))).not.toContain('inbox')
  })

  it('AC-4.4 nothing is loaded for a bare word', async () => {
    const { page, panel, lastNote } = await opened()
    const loads = page.loads.length
    await panel().navigate('hello')
    expect(lastNote()).toEqual({ key: 'browser.dock.refused.notAddress' })
    await panel().navigate('javascript:alert(1)')
    expect(lastNote()).toEqual({ key: 'browser.dock.refused.scheme' })
    await panel().navigate('C:\\x')
    expect(lastNote()).toEqual({ key: 'browser.dock.refused.windowsPath' })
    expect(page.loads.length).toBe(loads)
  })

  it('AC-4.6 a typed category address asks the same card', async () => {
    const { r, page, panel } = await opened((settings) => settings.browser.blocked.push('blocked.example'))
    await panel().navigate('www.chase.com/login')
    expect(page.entryAsks).toEqual(['www.chase.com'])
    expect(page.entryCategories).toEqual(['bank'])
    expect(page.loads.at(-1)).toBe('https://www.chase.com/login')
    expect(r.audits).toContainEqual(expect.objectContaining({ action: 'browser.blocked.override', detail: { host: 'www.chase.com', category: 'bank' } }))
    // the site is now entered for this run: no second card
    await panel().navigate('www.chase.com/other')
    expect(page.entryAsks).toHaveLength(1)
    // a keyword health host, denied: nothing loads
    page.entryAnswer = 'deny'
    const loads = page.loads.length
    await panel().navigate('clinica-sur.example')
    expect(page.entryAsks.at(-1)).toBe('clinica-sur.example')
    expect(page.entryCategories.at(-1)).toBe('health')
    expect(page.loads.length).toBe(loads)
    // own-list and private hosts never reach the card
    const asks = page.entryAsks.length
    await panel().navigate('blocked.example')
    await panel().navigate('10.0.0.5')
    expect(page.entryAsks.length).toBe(asks)
  })

  it('AC-4.7 a typed address is invisible to the model', async () => {
    const { r, page, panel } = await opened()
    const ref = await r.ref('Search', 'button')
    page.rules.note('protocol')
    await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })
    await panel().navigate('docs.example/secret/path?token=abc')
    expect(await r.manager.checkRef(RUN, ref)).toBe('stale-ref')
    const reply = await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })
    expect(reply).toMatchObject({ ok: true, notes: [] })
    const audit = r.audits.filter((a) => a.action === 'browser.person.navigate')
    expect(audit).toEqual([expect.objectContaining({ actor: 'user', target: 'docs.example', outcome: 'ok', detail: { host: 'docs.example', outcome: 'ok' } })])
    expect(JSON.stringify(audit)).not.toMatch(/secret|token/)
    // a refusal caused by a panel command adds no note for Alma
    page.navHook = () => {
      page.rules.refused('non-get-navigation', 'docs.example')
      page.rules.note('dialog')
    }
    await panel().reload()
    expect(await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })).toMatchObject({ notes: [] })
  })

  it('AC-4.8 back, forward and reload go through the page', async () => {
    const { r, page, panel, lastNote } = await opened()
    await panel().back()
    await panel().forward()
    await panel().reload()
    expect(page.nav).toEqual(['back', 'forward', 'reload'])
    // a reload of a page reached by a POST is refused by the filter: the status says so, no note
    page.navHook = (what) => {
      if (what === 'reload') page.rules.refused('non-get-navigation', 'shop.example')
    }
    await panel().reload()
    expect(page.statuses.at(-1)).toBe('browser.status.reloadRefused')
    expect(await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })).toMatchObject({ notes: [] })
    // back into a host that became blocked is refused as a typed address is
    page.navHook = (what) => {
      if (what === 'back') page.rules.refused('own-list', 'blocked.example')
    }
    await panel().back()
    expect(lastNote()).toEqual({ key: 'browser.dock.refused.ownList' })
  })

  it('AC-4.9 commands are ignored while a call runs', async () => {
    const { r, page, panel } = await opened()
    page.tree = () => new Promise(() => {})
    const running = r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })
    await flush()
    const loads = page.loads.length
    await panel().navigate('example.com')
    await panel().back()
    await panel().forward()
    await panel().reload()
    expect(page.loads.length).toBe(loads)
    expect(page.nav).toEqual([])
    // Stop is not affected
    panel().stop()
    expect(await running).toMatchObject({ ok: false, code: 'cancelled' })
    expect(r.stops).toEqual([RUN.threadId])
  })

  it('AC-4.9 while the person has the browser the commands work', async () => {
    const { r, page, panel } = await opened()
    const handoff = r.call({ action: 'browser.handoff', run: RUN, reason: 'sign in' })
    await flush()
    await panel().navigate('example.com')
    await panel().back()
    expect(page.loads.at(-1)).toBe('https://example.com/')
    expect(page.nav).toEqual(['back'])
    panel().give()
    expect(await handoff).toMatchObject({ ok: true })
  })

  it('AC-4.10 stopping a person load does not stop the run', async () => {
    const { r, page, panel } = await opened()
    page.loadHang = true
    let settled = false
    const typed = Promise.resolve(panel().navigate('example.com')).then(() => {
      settled = true
    })
    await flush()
    expect(settled).toBe(false)
    panel().stopLoading()
    await typed
    expect(page.nav).toContain('stop-loading')
    expect(r.stops).toEqual([])
    page.loadHang = false
    expect(await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })).toMatchObject({ ok: true })
  })

  it('AC-4.12 any navigation restarts idle and a typed address is not a page of the limit', async () => {
    const { r, page } = await opened()
    r.advance(240_000)
    page.trigger({ kind: 'navigated' })
    r.advance(240_000)
    expect(page.destroyed).toBe(0)
    r.advance(61_000)
    expect(page.destroyed).toBe(1)

    const again = await opened()
    for (let i = 1; i < 40; i++) expect(await again.r.call({ action: 'browser.open', run: RUN, url: `https://site${i}.example/`, maxChars: 15_000 })).toMatchObject({ ok: true })
    expect(await again.r.call({ action: 'browser.open', run: RUN, url: 'https://site41.example/', maxChars: 15_000 })).toMatchObject({ ok: false, code: 'limit' })
    const loads = again.page.loads.length
    await again.panel().navigate('example.com')
    expect(again.page.loads.length).toBe(loads + 1)
    expect(await again.r.call({ action: 'browser.open', run: RUN, url: 'https://site42.example/', maxChars: 15_000 })).toMatchObject({ ok: false, code: 'limit' })
  })

  it('AC-4.1 a shortcut of the page reaches the same command', async () => {
    const { page } = await opened()
    page.trigger({ kind: 'back' })
    await flush()
    expect(page.nav).toEqual(['back'])
  })
})

describe('where the browser lives and when it ends', () => {
  it('AC-1.2 an unattended run gets no interface', async () => {
    const r = rig()
    await r.call({ action: 'browser.open', run: UNATTENDED, url: 'https://shop.example/', maxChars: 15_000 })
    expect(r.engine.last.shown).toBe(false)
    const attended = rig()
    await attended.open()
    expect(attended.engine.last.shown).toBe(true)
  })

  it('AC-1.4 Close, idle and browser_close end the session', async () => {
    const { r, page, panel } = await opened()
    const handoff = r.call({ action: 'browser.handoff', run: RUN, reason: 'sign in' })
    await flush()
    panel().close()
    expect(await handoff).toMatchObject({ ok: false, code: 'cancelled' })
    expect(page.destroyed).toBe(1)
    expect(r.manager.panelCommands()).toBeUndefined()

    const idle = await opened()
    idle.r.advance(300_001)
    expect(idle.page.destroyed).toBe(1)

    const closed = await opened()
    await closed.r.call({ action: 'browser.close', run: RUN })
    expect(closed.page.destroyed).toBe(1)
  })

  it('AC-1.5 browser_open after Close starts a clean browser', async () => {
    const { r, panel } = await opened()
    panel().close()
    expect(await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })).toMatchObject({ ok: false, code: 'no-page' })
    expect(await r.open('https://again.example/')).toMatchObject({ ok: true })
    expect(r.engine.pages).toHaveLength(2)
    expect(r.engine.last.destroyed).toBe(0)
  })

  it('AC-1.6 the answer ending does not close the panel', async () => {
    const { r, page } = await opened()
    r.advance(299_000)
    expect(page.destroyed).toBe(0)
    expect(r.manager.panelCommands()).toBeDefined()
    r.advance(2_000)
    expect(page.destroyed).toBe(1)
  })
})
