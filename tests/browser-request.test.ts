import { describe, expect, it } from 'vitest'
import { decideRequest, type RequestFacts } from '../src/shared/browser/request'

const rules = { blocked: [] as string[], allowed: [] as string[], entered: new Set<string>() }
const publicDns = async () => ['93.184.216.34']
const facts = (url: string, extra: Partial<RequestFacts> = {}): RequestFacts => ({ url, method: 'GET', resourceType: 'mainFrame', isTopLevel: true, ...extra })
const reason = async (f: RequestFacts, r = rules, resolve: (host: string) => Promise<string[]> = publicDns) => {
  const verdict = await decideRequest(f, r, resolve)
  return verdict.allow ? 'allow' : verdict.reason
}

describe('browser request decision', () => {
  it('AC-4.1 a private host is cancelled for every resource type and frame', async () => {
    const hosts = ['http://127.0.0.1/', 'http://[::1]/', 'http://10.0.0.1/x', 'http://169.254.1.1/', 'http://localhost/', 'http://2130706433/', 'http://0177.0.0.1/', 'http://0x7f.1/', 'http://[::ffff:7f00:1]/', 'http://app.localhost/', 'http://printer.local/']
    for (const resourceType of ['mainFrame', 'subFrame', 'script', 'image', 'xhr', 'webSocket', 'other']) {
      for (const url of hosts) {
        for (const isTopLevel of [true, false]) {
          expect(await reason(facts(url, { resourceType, isTopLevel, frameHost: 'example.com' })), `${resourceType} ${url}`).toBe('private')
        }
      }
    }
    expect(await reason(facts('https://example.com/'))).toBe('allow')
  })

  it('AC-4.2 a name whose DNS answer includes a private address is cancelled', async () => {
    expect(await reason(facts('https://rebind.example/'), rules, async () => ['93.184.216.34', '127.0.0.1'])).toBe('dns-private')
    expect(await reason(facts('https://rebind.example/', { isTopLevel: false, resourceType: 'image' }), rules, async () => ['10.1.2.3'])).toBe('dns-private')
    expect(await reason(facts('https://broken.example/'), rules, async () => Promise.reject(new Error('no dns')))).toBe('dns-private')
    expect(await reason(facts('https://ok.example/'), rules, async () => ['93.184.216.34', '2606:2800:220:1::1'])).toBe('allow')
  })

  it('AC-4.2 an address literal never asks the resolver', async () => {
    let calls = 0
    await decideRequest(facts('https://93.184.216.34/'), rules, async () => (calls++, []))
    expect(calls).toBe(0)
  })

  it('AC-4.3 a category host is refused in any frame', async () => {
    expect(await reason(facts('https://secure.chase.com/login'))).toBe('category')
    expect(await reason(facts('https://mail.google.com/', { resourceType: 'subFrame', isTopLevel: false, frameHost: 'example.com' }))).toBe('category')
    expect(await reason(facts('https://mybank.example/', { resourceType: 'script', isTopLevel: false }))).toBe('category')
    // a redirect target is judged before its request: the same function is called for it
    expect(await reason(facts('https://www.chase.com/after-redirect'))).toBe('category')
  })

  it('AC-4.3 an entered host passes, but not the local network nor the own list', async () => {
    const entered = { ...rules, entered: new Set(['chase.com']) }
    expect(await reason(facts('https://secure.chase.com/'), entered)).toBe('allow')
    expect(await reason(facts('https://gmail.com/'), entered)).toBe('category')
    const both = { blocked: ['chase.com'], allowed: [], entered: new Set(['chase.com']) }
    expect(await reason(facts('https://chase.com/'), both)).toBe('own-list')
    expect(await reason(facts('http://127.0.0.1/'), { ...rules, entered: new Set(['127.0.0.1']) })).toBe('private')
  })

  it('AC-4.4 the own list wins over allowed', async () => {
    const r = { blocked: ['example.com'], allowed: ['example.com'], entered: new Set<string>() }
    expect(await reason(facts('https://www.example.com/'), r)).toBe('own-list')
    expect(await reason(facts('https://other.example/'), r)).toBe('allow')
  })

  it('AC-3.5 mailto, tel, custom protocols and file paths are blocked', async () => {
    for (const url of ['mailto:a@b.example', 'tel:+123', 'sms:1', 'zoommtg://x', 'C:\\x\\y', 'steam://run/1']) {
      expect(await reason(facts(url, { isTopLevel: false, resourceType: 'other' })), url).toBe('external-protocol')
    }
    for (const url of ['file:///C:/x', 'javascript:alert(1)', 'chrome://settings', 'devtools://x', 'view-source:https://a.example', 'ftp://a.example/x']) {
      expect(await reason(facts(url)), url).toBe('scheme')
    }
    expect(await reason(facts('data:text/html,hi'))).toBe('scheme')
    expect(await reason(facts('blob:https://a.example/x'))).toBe('scheme')
    // inline subresources are the page's own content
    expect(await reason(facts('data:image/png;base64,AAAA', { isTopLevel: false, resourceType: 'image' }))).toBe('allow')
    expect(await reason(facts('blob:https://a.example/x', { isTopLevel: false, resourceType: 'image' }))).toBe('allow')
    expect(await reason(facts('wss://a.example/socket', { isTopLevel: false, resourceType: 'webSocket' }))).toBe('allow')
  })

  it('AC-3.6 a new window loads in the same browser after the checks or is dropped', async () => {
    // the window-open handler asks the same function with the target as a top-level GET
    expect(await reason(facts('https://example.com/popup'))).toBe('allow')
    expect(await reason(facts('https://secure.chase.com/popup'))).toBe('category')
    expect(await reason(facts('javascript:alert(1)'))).toBe('scheme')
    expect(await reason(facts('http://127.0.0.1:8080/'))).toBe('private')
  })

  it('AC-3.7 a top-level non-GET navigation is cancelled and subresource POSTs are allowed', async () => {
    expect(await reason(facts('https://example.com/form', { method: 'POST' }))).toBe('non-get-navigation')
    expect(await reason(facts('https://example.com/form', { method: 'PUT' }))).toBe('non-get-navigation')
    expect(await reason(facts('https://example.com/api', { method: 'POST', isTopLevel: false, resourceType: 'xhr' }))).toBe('allow')
    expect(await reason(facts('https://example.com/', { method: 'HEAD' }))).toBe('non-get-navigation')
  })

  it('AC-2.4 a navigation the person started to a blocked address is stopped like Alma\'s', async () => {
    expect(await reason(facts('https://login.live.com/'))).toBe('category')
    expect(await reason(facts('http://192.168.1.1/'))).toBe('private')
    expect(await reason(facts('https://example.com/post', { method: 'POST' }))).toBe('non-get-navigation')
  })
})
