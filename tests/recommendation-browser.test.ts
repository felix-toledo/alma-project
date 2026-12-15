import { describe, expect, it } from 'vitest'
import { type BrowserRunFacts, offersBrowser, offersBrowserActions, runKindOf } from '../src/shared/browser/offers'
import { acceptBrowserPatch, defaultBrowserSettings, sanitizeBrowserSettings, sanitizeSaved } from '../src/shared/browser/settings'
import { classifySite, decideEntry } from '../src/shared/browser/sites'
import { doActCard, effectiveRisk, hostOfOrigin } from '../src/shared/recommendation/browser'

const desktop: BrowserRunFacts = { depth: 0, unattended: false, unattendedAsked: false, hasSeat: false, ownerTurn: true, switchOn: true }
const actionFacts = (run: Partial<BrowserRunFacts>, extra: Partial<{ actionsOn: boolean; windowOpen: boolean; windowVisible: boolean }> = {}) => ({
  ...desktop,
  ...run,
  actionsOn: true,
  windowOpen: false,
  windowVisible: false,
  ...extra
})

// Every kind of run that is not a Do run, with what 036 and 037 say today.
const KINDS: { name: string; run: Partial<BrowserRunFacts>; read: boolean; act: boolean }[] = [
  { name: 'attended chat', run: {}, read: true, act: true },
  { name: 'routine the person asked for', run: { unattended: true, unattendedAsked: true }, read: true, act: false },
  { name: 'follow-up or house rule they asked for', run: { unattended: true, unattendedAsked: true }, read: true, act: false },
  { name: 'initiative nobody asked for', run: { unattended: true, unattendedAsked: false }, read: false, act: false },
  { name: 'sub-agent', run: { depth: 1 }, read: false, act: false },
  { name: 'company agent', run: { hasSeat: true }, read: false, act: false },
  { name: "contact's agent", run: { ownerTurn: false }, read: false, act: false }
]

describe('browser tools by kind of run', () => {
  it('AC-6.19 only a Do run changes the browser tools', () => {
    for (const { name, run, read, act } of KINDS) {
      expect(offersBrowser({ ...desktop, ...run }), `${name} read`).toBe(read)
      expect(offersBrowserActions(actionFacts(run)), `${name} act`).toBe(act)
      // a run that says it is not a Do run is the same as one that says nothing
      expect(offersBrowser({ ...desktop, ...run, doRun: false }), `${name} read, doRun false`).toBe(read)
      expect(offersBrowserActions(actionFacts({ ...run, doRun: false })), `${name} act, doRun false`).toBe(act)
    }
    // a Do run: unattended, nobody asked in a message, and it still gets both sets
    const doRun = { unattended: true, unattendedAsked: false, doRun: true }
    expect(offersBrowser({ ...desktop, ...doRun })).toBe(true)
    expect(offersBrowserActions(actionFacts(doRun))).toBe(true)
    // the helper kinds are not changed by the flag: sub-agents, company agents, a contact's turn
    for (const bad of [{ depth: 1 }, { hasSeat: true }, { ownerTurn: false }]) {
      expect(offersBrowser({ ...desktop, ...doRun, ...bad })).toBe(false)
      expect(offersBrowserActions(actionFacts({ ...doRun, ...bad }))).toBe(false)
    }
  })
  it('AC-6.12 the Do browser offer', () => {
    // the run kind is unattended, so the explicit-request exception of 036 AC-4.9 (person texts) stays closed for it
    expect(runKindOf({ doRun: true })).toEqual({ kind: 'unattended', asked: false, do: true })
    expect(runKindOf({ unattended: true, asked: true })).toEqual({ kind: 'unattended', asked: true })
  })
})

describe('Do run risk', () => {
  const ACTIONS = ['browser_click', 'browser_type', 'browser_press', 'browser_select', 'browser_submit', 'browser_upload']
  it('AC-6.17 effective risk', () => {
    for (const tool of ACTIONS) {
      expect(effectiveRisk('do', tool, 'browse'), tool).toBe('publish')
      // outside a Do run the declared risk is untouched
      expect(effectiveRisk('other', tool, 'browse'), tool).toBe('browse')
      expect(effectiveRisk('other', tool, 'publish'), tool).toBe('publish')
    }
    // the six read tools and the sign-in tools keep their declared risk in a Do run too
    for (const tool of ['browser_open', 'browser_read', 'browser_find', 'browser_look', 'browser_scroll', 'browser_close']) expect(effectiveRisk('do', tool, 'read')).toBe('read')
    expect(effectiveRisk('do', 'browser_handoff', 'browse')).toBe('browse')
    // another tool of a Do run is not touched
    expect(effectiveRisk('do', 'write_file', 'write')).toBe('write')
  })
})

describe('Do run saved logins', () => {
  const build = { cookieEncryption: true }
  const cfg = { blocked: [] as string[], allowed: [] as string[] }
  const saved = [{ host: 'shop.example', forRecommended: true }, { host: 'news.example' }, { host: 'google', provider: 'google', forRecommended: true }, { host: 'microsoft', provider: 'microsoft' }]
  it('AC-6.21 keep logins off or no cookie encryption: nobody signs in', () => {
    // a build that cannot encrypt drops the list and the flag with it
    expect(sanitizeBrowserSettings({ keepLogins: true, saved }, { cookieEncryption: false }).saved).toEqual([])
  })
  it('AC-6.22 a Do run signs in only on a saved and flagged site', () => {
    // saved without the flag: never
    // not saved at all
    // a provider's sign-in host follows the provider entry
    // the flag is read from settings only when it is exactly true, and defaults to off
    const clean = sanitizeSaved([{ host: 'a.example', forRecommended: 'yes' }, { host: 'b.example', forRecommended: true }, { host: 'c.example' }])
    expect(clean).toEqual([{ host: 'a.example' }, { host: 'b.example', forRecommended: true }, { host: 'c.example' }])
    const patched = acceptBrowserPatch({ ...defaultBrowserSettings(), keepLogins: true }, { saved: [{ host: 'b.example', forRecommended: true }] }, build)
    expect(patched.saved).toEqual([{ host: 'b.example', forRecommended: true }])
    // Forget removes the entry and the flag with it
    expect(acceptBrowserPatch(patched, { saved: [] }, build).saved).toEqual([])
    expect(sanitizeBrowserSettings({ keepLogins: true, saved: [{ host: 'b.example', forRecommended: true }] }, build).saved).toEqual([{ host: 'b.example', forRecommended: true }])
  })
  it('AC-6.26 a saved login lowers nothing', () => {
    // a blocked-category site is never signed in by a Do run, flagged or not
    // the explicit-request exception of 036 AC-4.9 is closed to a Do run
    const verdict = classifySite('chase.com', cfg)
    expect(decideEntry(verdict, new Set(), runKindOf({ doRun: true }), true, 'chase.com')).toBe('blocked')
    expect(decideEntry(verdict, new Set(), runKindOf({}), true, 'chase.com')).toBe('needs-card')
    // acting still asks
    expect(effectiveRisk('do', 'browser_click', 'browse')).toBe('publish')
  })
})

describe('Do run acting card', () => {
  const page = { origin: 'https://shop.example', pageTitle: 'Checkout', control: 'Email', signedIn: false }
  it('AC-6.17 one card per acting call names the site, the page, the control and the masked value; Allow and Deny only', () => {
    const card = doActCard({ ...page, value: 'ana@example.com' }, [])
    expect(card).toEqual({ origin: 'https://shop.example', pageTitle: 'Checkout', control: 'Email', value: 'ana@example.com', signedIn: false, buttons: ['allow', 'deny'] })
    // a secret-looking value is masked, a held one too, and the value is cut at 200 characters
    expect(doActCard({ ...page, value: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789' }, []).value).toBe('••••••')
    expect(doActCard({ ...page, value: 'my held phrase' }, ['my held phrase']).value).toBe('••••••')
    expect(doActCard({ ...page, value: 'x'.repeat(500) }, []).value).toBe(`${'x'.repeat(200)}…`)
    expect(doActCard(page, []).value).toBeUndefined()
    // never «Always allow», and it says when the page is signed in with a saved login (AC-6.26)
    expect(doActCard({ ...page, signedIn: true }, []).signedIn).toBe(true)
    expect(doActCard(page, []).buttons).not.toContain('always')
  })
  it('AC-6.18 the host of an origin never throws: an empty or odd origin is shown as it came', () => {
    expect(hostOfOrigin('https://shop.example:8443/a?token=SECRET')).toBe('shop.example')
    expect(hostOfOrigin('')).toBe('')
    expect(hostOfOrigin('not a url')).toBe('not a url')
  })
})
