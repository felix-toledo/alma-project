import { describe, expect, it } from 'vitest'
import { RUN, rig } from './support/browser-act-fake'
import { canKeepLogins, cleaningPlan, keepQuestions, providerOf, siteKey, SSO_PROVIDERS } from '../src/shared/browser/logins'

describe('browser logins: the build', () => {
  it('AC-4.10 canKeepLogins is false when the build cannot encrypt cookies and true when it can', () => {
    expect(canKeepLogins({ cookieEncryption: false })).toBe(false)
    expect(canKeepLogins({ cookieEncryption: true })).toBe(true)
  })
})

describe('browser logins: sign-in providers', () => {
  it('AC-4.7 SSO_PROVIDERS names Google, Microsoft, Apple and Facebook; a subdomain matches, a lookalike does not', () => {
    expect(SSO_PROVIDERS.map((p) => p.provider).sort()).toEqual(['apple', 'facebook', 'google', 'microsoft'])
    for (const { provider, hosts } of SSO_PROVIDERS) {
      for (const host of hosts) {
        expect(providerOf(host), host).toBe(provider)
        expect(providerOf(`sub.${host}`), `sub.${host}`).toBe(provider)
        expect(providerOf(`${host}.evil.example`), `${host}.evil.example`).toBeUndefined()
        expect(providerOf(`not${host}`), `not${host}`).toBeUndefined()
      }
    }
    expect(providerOf('shop.example')).toBeUndefined()
  })
})

describe('browser logins: cleaning and questions', () => {
  const saved = [{ host: 'shop.example' }]
  it('AC-4.2 everything not saved is deleted and a saved site is kept', () => {
    const plan = cleaningPlan({ hosts: ['shop.example', 'www.shop.example', 'news.example'] }, saved, { keepProviders: [] })
    expect(plan.keep.sort()).toEqual(['shop.example', 'www.shop.example'])
    expect(plan.delete).toEqual(['news.example'])
  })
  it('AC-4.7 a provider cookie is deleted unless that provider is saved', () => {
    const hosts = ['accounts.google.com', 'login.live.com']
    expect(cleaningPlan({ hosts }, saved, { keepProviders: [] }).delete.sort()).toEqual([...hosts].sort())
    expect(cleaningPlan({ hosts }, [...saved, { host: 'google', provider: 'google' }], { keepProviders: [] })).toEqual({ keep: ['accounts.google.com'], delete: ['login.live.com'] })
    expect(cleaningPlan({ hosts }, saved, { keepProviders: ['microsoft'] })).toEqual({ keep: ['login.live.com'], delete: ['accounts.google.com'] })
  })
  it('AC-4.9 an entered blocked site is never kept, even if saved', () => {
    expect(cleaningPlan({ hosts: ['bank.example'] }, [{ host: 'bank.example' }], { keepProviders: [], enteredBlocked: ['bank.example'] })).toEqual({ keep: [], delete: ['bank.example'] })
  })
  it('AC-4.3 one question per site logged in during a hand-over and not already saved; a provider login gives the provider question', () => {
    expect(keepQuestions({ loggedInDuringHandoff: ['shop.example', 'www.news.example', 'news.example'] }, saved)).toEqual([{ kind: 'site', host: 'news.example' }])
    expect(keepQuestions({ loggedInDuringHandoff: ['accounts.google.com', 'accounts.google.com'] }, saved)).toEqual([{ kind: 'provider', provider: 'google' }])
    expect(keepQuestions({ loggedInDuringHandoff: ['accounts.google.com'] }, [{ host: 'google', provider: 'google' }])).toEqual([])
    expect(keepQuestions({ loggedInDuringHandoff: ['bank.example'], enteredBlocked: ['bank.example'] }, [])).toEqual([])
  })
  it('AC-4.3 siteKey drops a leading www and the case', () => {
    expect(siteKey('WWW.Shop.Example')).toBe('shop.example')
  })
})

describe('browser logins: the session of the run (spec 037)', () => {
  const keep = (settings: { browser: { keepLogins: boolean; saved: { host: string; provider?: string }[] } }) => {
    settings.browser.keepLogins = true
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

  it('AC-4.1 keepLogins off uses the in-memory browser and keeps nothing', async () => {
    const r = rig()
    await r.open()
    expect(r.engine.last.persistent).toBe(false)
    expect(r.engine.last.partition).toMatch(/^alma-browser-/)
    r.engine.storageHosts = ['shop.example']
    await r.call({ action: 'browser.close', run: RUN })
    expect(r.engine.deleted).toEqual([])
  })

  it('AC-4.10 keepLogins on in a build that cannot encrypt still creates nothing persistent', async () => {
    const r = rig(keep, { cookieEncryption: false })
    await r.open()
    expect(r.engine.last.persistent).toBe(false)
  })

  it('AC-4.2 keepLogins on and attended uses the persistent partition (its own name) and cleaning runs at run end and at app start', async () => {
    const r = rig(
      (s) => {
        keep(s)
        s.browser.saved = [{ host: 'shop.example' }]
      },
      { cookieEncryption: true }
    )
    r.engine.storageHosts = ['shop.example', 'news.example', 'accounts.google.com']
    await r.open()
    expect(r.engine.last.persistent).toBe(true)
    expect(r.engine.last.partition).toBe('persist:alma-browser-logins')
    await r.call({ action: 'browser.close', run: RUN })
    await settle()
    expect(r.engine.storageHosts).toEqual(['shop.example'])
    // a crash leaves things behind: the next start cleans them
    r.engine.storageHosts = ['shop.example', 'leftover.example']
    await r.manager.cleanOnStart()
    expect(r.engine.storageHosts).toEqual(['shop.example'])
  })

  it('AC-4.6 an unattended run never gets the persistent session', async () => {
    const r = rig(
      (s) => {
        keep(s)
        s.browser.saved = [{ host: 'shop.example' }]
      },
      { cookieEncryption: true }
    )
    const run = { ...RUN, kind: 'unattended' as const }
    await r.call({ action: 'browser.open', run, url: 'https://shop.example/', maxChars: 15_000 })
    expect(r.engine.last.persistent).toBe(false)
    expect(r.engine.last.shown).toBe(false)
  })

  it('AC-4.5 using a saved login shows the line and audits browser.session.use', async () => {
    const r = rig(
      (s) => {
        keep(s)
        s.browser.saved = [{ host: 'shop.example' }]
      },
      { cookieEncryption: true }
    )
    await r.open('https://www.shop.example/')
    expect(r.engine.last.statuses).toContain('browser.status.usingLogin')
    expect(r.audits.filter((a) => a.action === 'browser.session.use').map((a) => a.detail)).toEqual([{ host: 'www.shop.example' }])
    await r.open('https://www.shop.example/other')
    expect(r.audits.filter((a) => a.action === 'browser.session.use')).toHaveLength(1)
    const other = rig((s) => keep(s), { cookieEncryption: true })
    await other.open()
    expect(other.audits.filter((a) => a.action === 'browser.session.use')).toEqual([])
  })

  async function handoffAndGiveBack(r: ReturnType<typeof rig>): Promise<void> {
    const pending = r.call({ action: 'browser.handoff', run: RUN, reason: 'log in' })
    await settle()
    r.engine.last.giveCb()
    await pending
    await settle()
  }

  it('AC-4.3 after a hand-over login, a keep card is requested once per site; Keep saves; anything else deletes at the end', async () => {
    const r = rig(keep, { cookieEncryption: true })
    r.engine.storageHosts = ['shop.example']
    await r.open()
    r.engine.last.keepAnswer = 'keep'
    await handoffAndGiveBack(r)
    expect(r.engine.last.keepAsks).toEqual(['shop.example'])
    expect(r.saved).toEqual([{ host: 'shop.example' }])
    await handoffAndGiveBack(r)
    expect(r.engine.last.keepAsks).toEqual(['shop.example'])
    await r.call({ action: 'browser.close', run: RUN })
    await settle()
    expect(r.engine.storageHosts).toEqual(['shop.example'])
    // Not now: nothing saved, deleted at the end
    const no = rig(keep, { cookieEncryption: true })
    no.engine.storageHosts = ['shop.example']
    await no.open()
    await handoffAndGiveBack(no)
    expect(no.saved).toEqual([])
    await no.call({ action: 'browser.close', run: RUN })
    await settle()
    expect(no.engine.storageHosts).toEqual([])
  })

  it('AC-4.3 with Keep logins off no card is asked', async () => {
    const r = rig()
    await r.open()
    await handoffAndGiveBack(r)
    expect(r.engine.last.keepAsks).toEqual([])
  })

  it('AC-4.7 a provider login gives the provider card; Save keeps it; anything else deletes the provider cookies at the end', async () => {
    const r = rig(keep, { cookieEncryption: true })
    r.engine.storageHosts = ['accounts.google.com']
    await r.open('https://accounts.google.com/signin')
    r.engine.last.keepAnswer = 'keep'
    await handoffAndGiveBack(r)
    expect(r.engine.last.keepAsks).toEqual(['google'])
    expect(r.saved).toEqual([{ host: 'google', provider: 'google' }])
    await r.call({ action: 'browser.close', run: RUN })
    await settle()
    expect(r.engine.storageHosts).toEqual(['accounts.google.com'])
    const no = rig(keep, { cookieEncryption: true })
    no.engine.storageHosts = ['accounts.google.com']
    await no.open('https://accounts.google.com/signin')
    await handoffAndGiveBack(no)
    await no.call({ action: 'browser.close', run: RUN })
    await settle()
    expect(no.engine.storageHosts).toEqual([])
  })

  it('AC-4.9 a site opened under the blocked-site exception is never asked about and never kept', async () => {
    const r = rig(
      (s) => {
        keep(s)
        s.browser.saved = [{ host: 'mychart.com' }]
      },
      { cookieEncryption: true }
    )
    r.engine.storageHosts = ['mychart.com']
    await r.call({ action: 'browser.open', run: RUN, url: 'https://mychart.com/', maxChars: 15_000, entry: { host: 'mychart.com' } })
    await handoffAndGiveBack(r)
    expect(r.engine.last.keepAsks).toEqual([])
    await r.call({ action: 'browser.close', run: RUN })
    await settle()
    expect(r.engine.storageHosts).toEqual([])
  })

  it('AC-4.4 Forget and Forget all delete the cookies and storage at once', async () => {
    const r = rig(keep, { cookieEncryption: true })
    r.engine.storageHosts = ['shop.example', 'www.shop.example', 'news.example', 'accounts.google.com']
    await r.manager.forget({ host: 'shop.example' })
    expect(r.engine.storageHosts).toEqual(['news.example', 'accounts.google.com'])
    await r.manager.forget({ host: 'google', provider: 'google' })
    expect(r.engine.storageHosts).toEqual(['news.example'])
    await r.manager.forget('all')
    expect(r.engine.storageHosts).toEqual([])
    expect(r.engine.erased).toBe(1)
  })

  it('AC-4.8 browser.session.erase clears the persistent session, the saved list and alwaysAllow', async () => {
    const r = rig(
      (s) => {
        keep(s)
        s.browser.saved = [{ host: 'shop.example' }]
        s.browser.alwaysAllow = [{ host: 'shop.example', kind: 'submit' }]
      },
      { cookieEncryption: true }
    )
    r.engine.storageHosts = ['shop.example']
    await r.open()
    expect(await r.call({ action: 'browser.session.erase' })).toMatchObject({ ok: true })
    expect(r.engine.storageHosts).toEqual([])
    expect(r.settings.browser.saved).toEqual([])
    expect(r.settings.browser.alwaysAllow).toEqual([])
    expect(r.engine.last.destroyed).toBe(1)
  })
})
