import { describe, expect, it } from 'vitest'
import { configureContents, configureSession, ownPartition, PAGE_WEB_PREFERENCES, type ContentsLike, type SessionDeps, type SessionLike } from '../src/main/browser/session'
import type { BrowserNote } from '../src/shared/browser/reply'

type Handler = (...args: any[]) => any

class FakeSession implements SessionLike {
  permissionRequest: Handler = () => {}
  permissionCheck: Handler = () => true
  devicePermission: Handler = () => true
  events = new Map<string, Handler>()
  beforeRequest: Handler = () => {}
  headersReceived: Handler = () => {}
  userAgent = ''
  languages: string | undefined
  setPermissionRequestHandler(h: Handler) {
    this.permissionRequest = h
  }
  setPermissionCheckHandler(h: Handler) {
    this.permissionCheck = h
  }
  setDevicePermissionHandler(h: Handler) {
    this.devicePermission = h
  }
  on(event: string, h: Handler) {
    this.events.set(event, h)
  }
  webRequest = {
    onBeforeRequest: (h: Handler) => {
      this.beforeRequest = h
    },
    onHeadersReceived: (h: Handler) => {
      this.headersReceived = h
    }
  }
  setUserAgent(ua: string, languages?: string) {
    this.userAgent = ua
    this.languages = languages
  }
}

class FakeContents implements ContentsLike {
  events = new Map<string, Handler>()
  openHandler: Handler = () => ({ action: 'allow' })
  on(event: string, h: Handler) {
    this.events.set(event, h)
  }
  setWindowOpenHandler(h: Handler) {
    this.openHandler = h
  }
}

function build(extra: Partial<SessionDeps> = {}) {
  const session = new FakeSession()
  const notes: BrowserNote[] = []
  const refused: Array<[string, string]> = []
  const opened: string[] = []
  let files = 0
  configureSession(session, {
    rules: () => ({ blocked: [], allowed: [], entered: new Set() }),
    resolve: async () => ['93.184.216.34'],
    userAgent: 'Mozilla/5.0 Chrome/126.0.0.0 Safari/537.36 BROWSER/1.0',
    language: 'es',
    note: (kind) => notes.push(kind),
    refused: (reason, host) => refused.push([reason, host]),
    file: () => files++,
    ...extra
  })
  const contents = new FakeContents()
  configureContents(contents, { note: (kind) => notes.push(kind), openHere: (url) => opened.push(url) })
  return { session, contents, notes, refused, opened, files: () => files }
}

describe('browser session rules', () => {
  it('AC-3.3 every permission is denied without a question', () => {
    const { session } = build()
    const wanted = ['media', 'camera', 'microphone', 'geolocation', 'notifications', 'clipboard-read', 'usb', 'serial', 'hid', 'bluetooth', 'midi', 'display-capture', 'persistent-storage', 'a-permission-nobody-heard-of']
    for (const permission of wanted) {
      const answers: boolean[] = []
      session.permissionRequest({}, permission, (granted: boolean) => answers.push(granted), {})
      expect(answers, permission).toEqual([false])
      expect(session.permissionCheck({}, permission, 'https://a.example', {}), permission).toBe(false)
    }
    expect(session.devicePermission({ deviceType: 'usb' })).toBe(false)
  })

  it('AC-3.1 the partition name has no persist prefix and AC-3.2 is never the default session nor the Instagram partition', () => {
    expect(ownPartition('alma-browser-1-1')).toBe('alma-browser-1-1')
    for (const bad of ['', 'persist:instagram', 'persist:alma-browser-1', 'persist:']) expect(() => ownPartition(bad), bad).toThrow()
  })

  it('AC-3.9 PAGE_WEB_PREFERENCES has sandbox, context isolation, no node and no preload', () => {
    expect(PAGE_WEB_PREFERENCES).toEqual({ sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true })
    expect(Object.keys(PAGE_WEB_PREFERENCES)).not.toContain('preload')
  })

  it("AC-3.6 the page's preferences are unchanged: no preload, no Node, sandbox, context isolation, the run's own session", () => {
    expect(PAGE_WEB_PREFERENCES).toEqual({ sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true })
    expect(Object.keys(PAGE_WEB_PREFERENCES)).not.toContain('preload')
    expect(ownPartition('alma-browser-1-1')).toBe('alma-browser-1-1')
    expect(() => ownPartition('persist:alma-browser-1-1')).toThrow()
  })

  it('AC-7.7 the session uses the browser user agent and the Accept-Language of the app language', () => {
    const es = build()
    expect(es.session.userAgent).toContain('BROWSER/1.0')
    expect(es.session.userAgent).not.toMatch(/Alma|Electron/)
    expect(es.session.languages).toBe('es-ES,es')
    expect(build({ language: 'en' }).session.languages).toBe('en-US,en')
  })

  it('AC-3.4 a download is cancelled and nothing is written; a chooser and an authentication prompt are cancelled; the next result says so', () => {
    const { session, contents, notes } = build()
    let prevented = 0
    let cancelled = 0
    session.events.get('will-download')?.({ preventDefault: () => prevented++ }, { cancel: () => cancelled++, setSavePath: () => { throw new Error('written') } })
    expect(prevented + cancelled).toBeGreaterThan(0)
    for (const device of ['select-hid-device', 'select-serial-port', 'select-usb-device', 'select-bluetooth-device']) {
      let answer: unknown = 'unset'
      session.events.get(device)?.({ preventDefault: () => {} }, {}, (value?: unknown) => (answer = value))
      expect(answer, device).toBeUndefined()
    }
    let credentials: unknown[] | undefined
    contents.events.get('login')?.({ preventDefault: () => {} }, {}, (...args: unknown[]) => (credentials = args))
    expect(credentials).toEqual([])
    expect(notes).toEqual(['download', 'chooser', 'chooser', 'chooser', 'chooser', 'auth'])
  })

  it('AC-3.4 a script dialog and beforeunload are dismissed without accepting', () => {
    const { contents, notes } = build()
    let prevented = 0
    contents.events.get('will-prevent-unload')?.({ preventDefault: () => prevented++ })
    expect(prevented).toBe(1)
    expect(notes).toEqual(['dialog'])
  })

  it('AC-3.5 the external-protocol handler opens nothing', () => {
    const { contents, notes } = build()
    for (const url of ['mailto:a@b.example', 'tel:+1', 'zoommtg://x', 'file:///C:/x', 'javascript:alert(1)']) {
      let prevented = 0
      contents.events.get('will-navigate')?.({ preventDefault: () => prevented++, url })
      expect(prevented, url).toBe(1)
    }
    let ok = 0
    contents.events.get('will-navigate')?.({ preventDefault: () => ok++, url: 'https://a.example/' })
    expect(ok).toBe(0)
    expect(notes).toEqual(['protocol', 'protocol', 'protocol', 'protocol', 'protocol'])
  })

  it('AC-3.6 a new window is never created: an http address loads in the same browser, anything else is dropped', () => {
    const { contents, opened } = build()
    expect(contents.openHandler({ url: 'https://a.example/popup' })).toEqual({ action: 'deny' })
    expect(contents.openHandler({ url: 'javascript:alert(1)' })).toEqual({ action: 'deny' })
    expect(contents.openHandler({ url: 'mailto:a@b.example' })).toEqual({ action: 'deny' })
    expect(opened).toEqual(['https://a.example/popup'])
  })

  it('AC-4.1 the request filter cancels what decideRequest refuses and says why', async () => {
    const { session, refused } = build()
    const run = (url: string, resourceType = 'mainFrame', method = 'GET') =>
      new Promise<{ cancel?: boolean }>((resolve) => session.beforeRequest({ url, method, resourceType }, resolve))
    expect(await run('http://127.0.0.1/')).toEqual({ cancel: true })
    expect(await run('https://secure.chase.com/')).toEqual({ cancel: true })
    expect(await run('https://example.com/form', 'mainFrame', 'POST')).toEqual({ cancel: true })
    expect(await run('https://example.com/api', 'xhr', 'POST')).toEqual({})
    expect(refused).toEqual([['private', '127.0.0.1'], ['category', 'secure.chase.com'], ['non-get-navigation', 'example.com']])
  })

  it('AC-4.2 a resolver that fails cancels the request', async () => {
    const { session } = build({ resolve: async () => Promise.reject(new Error('no')) })
    const answer = await new Promise((resolve) => session.beforeRequest({ url: 'https://x.example/', method: 'GET', resourceType: 'image' }, resolve))
    expect(answer).toEqual({ cancel: true })
  })

  it('AC-1.11 a top-level answer that is a file is cancelled and reported; a page and a subresource pass', () => {
    const { session, files } = build()
    const answer = (resourceType: string, type: string, disposition?: string) => {
      let result: unknown
      session.headersReceived({ resourceType, responseHeaders: { 'Content-Type': [type], ...(disposition ? { 'Content-Disposition': [disposition] } : {}) } }, (r: unknown) => (result = r))
      return result
    }
    expect(answer('mainFrame', 'application/pdf')).toEqual({ cancel: true })
    expect(answer('mainFrame', 'text/html', 'attachment; filename=a.html')).toEqual({ cancel: true })
    expect(files()).toBe(2)
    expect(answer('mainFrame', 'text/html; charset=utf-8')).toEqual({})
    expect(answer('image', 'image/png')).toEqual({})
    expect(files()).toBe(2)
  })
})

describe('browser session redirects', () => {
  it('AC-1.11 a redirect is never taken for a file, whatever type its body claims (Google answers with application/binary)', () => {
    const { session, files } = build()
    let result: unknown
    session.headersReceived({ resourceType: 'mainFrame', statusCode: 302, responseHeaders: { 'Content-Type': ['application/binary'], Location: ['https://accounts.example/login'] } }, (r: unknown) => (result = r))
    expect(result).toEqual({})
    expect(files()).toBe(0)
    session.headersReceived({ resourceType: 'mainFrame', statusCode: 200, responseHeaders: { 'Content-Type': ['application/binary'] } }, (r: unknown) => (result = r))
    expect(result).toEqual({ cancel: true })
  })
})

describe('browser session rules for acting (spec 037)', () => {
  it('AC-2.5 a top-level data navigation passes only while browser_submit is clicking; every other rule still applies', async () => {
    let submitting = false
    const { session, refused } = build({ submitting: () => submitting })
    const run = (url: string, resourceType = 'mainFrame', method = 'GET') =>
      new Promise<{ cancel?: boolean }>((resolve) => session.beforeRequest({ url, method, resourceType }, resolve))
    expect(await run('https://example.com/form', 'mainFrame', 'POST')).toEqual({ cancel: true })
    submitting = true
    expect(await run('https://example.com/form', 'mainFrame', 'POST')).toEqual({})
    expect(await run('https://secure.chase.com/pay', 'mainFrame', 'POST')).toEqual({ cancel: true })
    expect(await run('http://127.0.0.1/', 'mainFrame', 'POST')).toEqual({ cancel: true })
    submitting = false
    expect(await run('https://example.com/form', 'mainFrame', 'POST')).toEqual({ cancel: true })
    expect(refused.map(([reason]) => reason)).toEqual(['non-get-navigation', 'category', 'private', 'non-get-navigation'])
  })

  it('AC-5.1 a download is taken by the engine only when the run may have it; otherwise it is cancelled as before', () => {
    let taken = 0
    let on = true
    const { session, notes } = build({ download: { on: () => on, take: () => void taken++ } })
    let prevented = 0
    let cancelled = 0
    session.events.get('will-download')?.({ preventDefault: () => prevented++ }, { cancel: () => cancelled++ })
    expect([taken, prevented, cancelled, notes]).toEqual([1, 0, 0, []])
    on = false
    session.events.get('will-download')?.({ preventDefault: () => prevented++ }, { cancel: () => cancelled++ })
    expect([taken, prevented, cancelled, notes]).toEqual([1, 1, 1, ['download']])
  })
})
