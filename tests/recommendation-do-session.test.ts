import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BROWSER_LIMITS } from '../src/shared/browser/limits'
import type { BrowserRun } from '../src/shared/browser/host'
import { RUN, rig } from './support/browser-act-fake'

const DO: BrowserRun = { threadId: 'do-1', kind: 'unattended', origin: 'desktop', do: true }
const open = (r: ReturnType<typeof rig>, run: BrowserRun = DO) => r.call({ action: 'browser.open', run, url: 'https://shop.example/', maxChars: 15_000 })

describe('Do run browser life', () => {
  it('AC-6.20 the Do browser outlives a pending approval and ends with the run', async () => {
    const r = rig()
    await open(r)
    // no window by default, and no Watch Mode: the per-step card replaces it
    expect(r.engine.last.shown).toBe(false)
    r.engine.last.window = { visible: false, minimized: true }
    const ref = await r.call({ action: 'browser.read', run: DO, maxChars: 15_000 })
    const link = /\[(e\d+)\] button "Search"/.exec(ref.ok ? ref.outline : '')?.[1] as string
    // a Do step is the one its card showed (057 AC-6.17)
    const card = await r.call({ action: 'browser.act.snapshot', run: DO, act: 'click', ref: link })
    expect(await r.call({ action: 'browser.click', run: DO, ref: link, snapshotId: card.ok ? card.snapshot?.id : '' })).toMatchObject({ ok: true })
    // an attended run still stops when its window is hidden, and an unattended one that is not a Do never acts
    const plain = rig()
    await open(plain, { ...DO, do: undefined })
    expect(await plain.call({ action: 'browser.click', run: { ...DO, do: undefined }, ref: 'e1' })).toMatchObject({ ok: false, code: 'no-actions' })
    // the 5 idle minutes do not run while an approval of that run is pending
    r.manager.approvalPending('do-1', true)
    r.advance(BROWSER_LIMITS.idleMs + 1000)
    expect(r.engine.last.destroyed).toBe(0)
    // a denied or expired card does not keep it alive: when it is answered the idle timer starts again
    r.manager.approvalPending('do-1', false)
    r.advance(BROWSER_LIMITS.idleMs + 1000)
    expect(r.engine.last.destroyed).toBe(1)
    // it ends with the run
    const again = rig()
    await open(again)
    await again.call({ action: 'browser.close', run: DO })
    expect(again.engine.last.destroyed).toBe(1)
    // an attended run is not changed by any of this
    const attended = rig()
    await attended.open()
    expect(attended.engine.last.shown).toBe(true)
    attended.manager.approvalPending(RUN.threadId, true)
    attended.advance(BROWSER_LIMITS.idleMs + 1000)
    expect(attended.engine.last.destroyed).toBe(1)
  })
})

describe('Do run saved logins in the session', () => {
  const withSaved = (flag: boolean, opts: { cookieEncryption?: boolean; keep?: boolean } = {}) =>
    rig(
      (s) => {
        s.browser.keepLogins = opts.keep ?? true
        s.browser.saved = [{ host: 'shop.example', ...(flag ? { forRecommended: true } : {}) }, { host: 'news.example' }]
      },
      { cookieEncryption: opts.cookieEncryption ?? true }
    )
  it('AC-6.21 keep logins off or no cookie encryption: in-memory browser', async () => {
    for (const r of [withSaved(true, { keep: false }), withSaved(true, { cookieEncryption: false })]) {
      await open(r)
      expect(r.engine.last.persistent).toBe(false)
      expect(r.audits.some((a) => a.action === 'browser.session.use')).toBe(false)
    }
  })
  it('AC-6.22 a Do run uses only a saved and flagged site', async () => {
    const flagged = withSaved(true)
    await open(flagged)
    expect(flagged.engine.last.persistent).toBe(true)
    // the audit has the host only; the window line is only for a shown window
    const use = flagged.audits.filter((a) => a.action === 'browser.session.use')
    expect(use).toHaveLength(1)
    expect(use[0].detail).toEqual({ host: 'shop.example' })
    // the saved site that is not flagged is closed to this session
    expect(flagged.engine.last.rules.current().blocked).toContain('news.example')
    expect(flagged.engine.last.rules.current().blocked).not.toContain('shop.example')
    // saved without the flag: in-memory, no login
    const plain = withSaved(false)
    await open(plain)
    expect(plain.engine.last.persistent).toBe(false)
    // a routine, a follow-up or a house rule (unattended, not Do) never gets the session
    const routine = withSaved(true)
    await open(routine, { ...DO, do: undefined })
    expect(routine.engine.last.persistent).toBe(false)
    // an attended run is as before
    const attended = withSaved(true)
    await attended.open()
    expect(attended.engine.last.persistent).toBe(true)
    expect(attended.engine.last.rules.current().blocked).not.toContain('news.example')
    // at the end of the run the storage of every site not saved goes
    flagged.engine.storageHosts = ['shop.example', 'other.example']
    await flagged.call({ action: 'browser.close', run: DO })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(flagged.engine.deleted).toEqual([['other.example']])
  })
})

describe('Do run revocation', () => {
  const live = async () => {
    const r = rig(
      (s) => {
        s.browser.keepLogins = true
        s.browser.saved = [{ host: 'shop.example', forRecommended: true }]
      },
      { cookieEncryption: true }
    )
    await open(r)
    expect(r.engine.last.persistent).toBe(true)
    return r
  }
  it('AC-6.24 Forget, Forget all, keep logins off and erase end every use at once', async () => {
    const forget = await live()
    forget.settings.browser.saved = []
    await forget.manager.forget({ host: 'shop.example' })
    expect(forget.engine.last.destroyed).toBe(1)
    expect(forget.engine.deleted).toEqual([])
    // the next page of the same run starts without the login
    await open(forget)
    expect(forget.engine.last.persistent).toBe(false)
    const all = await live()
    await all.manager.forget('all')
    expect(all.engine.last.destroyed).toBe(1)
    expect(all.engine.erased).toBe(1)
    const off = await live()
    off.settings.browser.keepLogins = false
    off.manager.settingsChanged()
    expect(off.engine.last.destroyed).toBe(1)
    // the flag turned off for recommended tasks ends a Do run's use, an unrelated change does not
    const flag = await live()
    flag.manager.settingsChanged()
    expect(flag.engine.last.destroyed).toBe(0)
    flag.settings.browser.saved = [{ host: 'shop.example' }]
    flag.manager.settingsChanged()
    expect(flag.engine.last.destroyed).toBe(1)
    const erased = await live()
    await erased.manager.handle({ action: 'browser.session.erase' } as never)
    expect(erased.engine.last.destroyed).toBe(1)
    expect(erased.settings.browser.saved).toEqual([])
  })
  it('AC-6.23 only the person can enable a saved login: no coordinator code writes the saved list or the flag', () => {
    const root = join(__dirname, '..', 'src', 'coordinator')
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []))
    for (const file of walk(root)) {
      const text = readFileSync(file, 'utf8')
      expect(text, file).not.toMatch(/forRecommended|saveLogin|browser\.saved\s*=|keepLogins\s*[:=]\s*true/)
    }
  })
})

describe('Do run hygiene', () => {
  const saved = (s: { browser: { keepLogins: boolean; saved: { host: string; forRecommended?: boolean }[] } }) => {
    s.browser.keepLogins = true
    s.browser.saved = [{ host: 'shop.example', forRecommended: true }]
  }
  it('AC-6.25 no cookie, token or credential in any output', async () => {
    const r = rig(saved, { cookieEncryption: true })
    r.engine.storageHosts = ['shop.example', 'cookie-PLANTED-9f3.example']
    const replies = [await open(r), await r.call({ action: 'browser.read', run: DO, maxChars: 15_000 })]
    await r.call({ action: 'browser.close', run: DO })
    await new Promise((resolve) => setTimeout(resolve, 0))
    // the storage of a site that is not saved is deleted, and nothing the manager says carries a stored value or name
    expect(r.engine.deleted).toEqual([['cookie-PLANTED-9f3.example']])
    expect(JSON.stringify([replies, r.audits])).not.toMatch(/PLANTED/)
  })
  it('AC-6.25 the cleaning waits while another run holds the partition', async () => {
    const r = rig(saved, { cookieEncryption: true })
    r.engine.storageHosts = ['shop.example', 'other.example']
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const storage = r.engine.persistentStorage.bind(r.engine)
    r.engine.persistentStorage = () => ({ ...storage(), deleteHosts: async (hosts) => { await gate; await storage().deleteHosts(hosts) } })
    await open(r)
    await r.call({ action: 'browser.close', run: DO })
    // the next run starts its session only after the cleaning of the last one ended
    let started = false
    const next = open(r).then(() => (started = true))
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(started).toBe(false)
    release()
    await next
    expect(started).toBe(true)
    expect(r.engine.deleted).toEqual([['other.example']])
  })
})

describe('Do run acting steps', () => {
  it('AC-6.17 the run of a Do carries the marker to main, the tool risk is elevated in the loop, and others are untouched', async () => {
    const { runOf } = await import('../src/coordinator/tools/browser')
    const base = { workspace: '', signal: new AbortController().signal, threadId: 't1' } as never as Parameters<typeof runOf>[0]
    expect(runOf({ ...base, runKind: { kind: 'unattended', asked: false, do: true } } as never)).toEqual({ threadId: 't1', kind: 'unattended', do: true, origin: 'desktop' })
    expect(runOf({ ...base, runKind: { kind: 'unattended', asked: true } } as never)).toEqual({ threadId: 't1', kind: 'unattended', origin: 'desktop' })
    // the loop elevates through the one pure function (checked in recommendation-browser.test.ts)
    expect(readFileSync(join(__dirname, '..', 'src', 'coordinator', 'agent.ts'), 'utf8')).toMatch(/effectiveRisk\(ctx\.runKind\?\.do \? 'do' : 'other', use\.name/)
  })
})
