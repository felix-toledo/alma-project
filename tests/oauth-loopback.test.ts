import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { networkInterfaces } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLoopback, type Loopback } from '../src/main/oauth/loopback'
import { OAUTH_LOGIN_TIMEOUT_MS } from '../src/shared/oauth'

const SERVER = 'https://mcp.example.com/mcp'
const AUTH = 'https://auth.example.com/authorize?x=1'
const text = { done: 'DONE-PAGE', denied: 'DENIED-PAGE', error: 'ERROR-PAGE' }

let loopback: Loopback | undefined
const ids: string[] = []
afterEach(() => {
  for (const id of ids.splice(0)) loopback?.cancel(id)
})

/** Builds a loopback whose "browser" runs `browse(redirectUrl)` when asked to open the authorization page. */
function setup(browse: (redirectUrl: string) => Promise<unknown>, extra: Partial<Parameters<typeof createLoopback>[0]> = {}) {
  let redirectUrl = ''
  const openExternal = vi.fn(async () => {
    await browse(redirectUrl)
  })
  loopback = createLoopback({ openExternal, timeoutMs: OAUTH_LOGIN_TIMEOUT_MS, setTimer: setTimeout, clearTimer: (h) => clearTimeout(h as NodeJS.Timeout), pageText: (kind) => text[kind], ...extra })
  return {
    openExternal,
    async listen(id: string, port: 'any' | number = 'any') {
      ids.push(id)
      const result = await (loopback as Loopback).listen(id, port)
      if (result.ok) redirectUrl = result.redirectUrl
      return result
    }
  }
}

const portOf = (url: string): number => Number(new URL(url).port)

describe('loopback listener', () => {
  it('AC-3.7 (051) binds 127.0.0.1 only and closes after one callback', async () => {
    let page = ''
    const h = setup(async (redirect) => {
      const response = await fetch(`${redirect}?code=the-code&state=S1`)
      page = await response.text()
    })
    const listened = await h.listen('a')
    expect(listened.ok).toBe(true)
    if (!listened.ok) return
    expect(listened.redirectUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/oauth\/callback$/)
    // no other interface answers on that port
    const external = Object.values(networkInterfaces())
      .flat()
      .find((i) => i && i.family === 'IPv4' && !i.internal)
    if (external) await expect(fetch(`http://${external.address}:${portOf(listened.redirectUrl)}/`)).rejects.toThrow()
    await expect(fetch(`http://[::1]:${portOf(listened.redirectUrl)}/`)).rejects.toThrow()

    const result = await (loopback as Loopback).authorize({ loginId: 'a', url: AUTH, state: 'S1', serverUrl: SERVER })
    expect(result).toEqual({ ok: true, code: 'the-code' })
    expect(h.openExternal).toHaveBeenCalledWith(AUTH)
    await vi.waitFor(() => expect(page).toContain('DONE-PAGE'))
    // a second callback is refused: nobody listens any more
    await expect(fetch(`${listened.redirectUrl}?code=another&state=S1`)).rejects.toThrow()
  })

  it("AC-3.7 (051) a random free port when asked for 'any', and the number asked for when given", async () => {
    const h = setup(async () => {})
    const one = await h.listen('one')
    const two = await h.listen('two')
    expect(one.ok && two.ok).toBe(true)
    if (!one.ok || !two.ok) return
    expect(portOf(one.redirectUrl)).toBeGreaterThan(0)
    expect(portOf(one.redirectUrl)).not.toBe(portOf(two.redirectUrl))
    const probe = createServer()
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
    const free = (probe.address() as AddressInfo).port
    await new Promise<void>((resolve) => probe.close(() => resolve()))
    const fixed = await h.listen('three', free)
    expect(fixed).toEqual({ ok: true, redirectUrl: `http://127.0.0.1:${free}/oauth/callback` })
  })

  it('AC-3.4 (051) the listener keeps waiting after a bad request', async () => {
    const statuses: number[] = []
    const h = setup(async (redirect) => {
      const bad = async (url: string, init?: RequestInit): Promise<void> => {
        statuses.push((await fetch(url, init)).status)
      }
      await bad(`${redirect}?code=x&state=WRONG`)
      await bad(`${redirect}?code=x`)
      await bad(redirect.replace('/oauth/callback', '/other?code=x&state=S1'))
      await bad(`${redirect}?code=x&state=S1`, { method: 'POST' })
      await bad(`${redirect}?code=${'a'.repeat(10_000)}&state=S1`)
      statuses.push((await fetch(`${redirect}?code=right&state=S1`)).status)
    })
    const listened = await h.listen('keep')
    expect(listened.ok).toBe(true)
    const result = await (loopback as Loopback).authorize({ loginId: 'keep', url: AUTH, state: 'S1', serverUrl: SERVER })
    expect(result).toEqual({ ok: true, code: 'right' })
    await vi.waitFor(() => expect(statuses).toHaveLength(6))
    expect(statuses).toEqual([400, 400, 404, 405, 400, 200])
  })

  it('AC-2.3 (046) strictState ends the login on a wrong or missing state; without it the listener keeps waiting (051)', async () => {
    for (const query of ['code=x&state=WRONG', 'code=x', 'error=access_denied']) {
      let status = 0
      const h = setup(async (redirect) => {
        status = (await fetch(`${redirect}?${query}`)).status
      })
      await h.listen('strict')
      const result = await (loopback as Loopback).authorize({ loginId: 'strict', url: AUTH, state: 'S1', serverUrl: SERVER, strictState: true })
      expect(result, query).toEqual({ ok: false, reason: 'bad-state' })
      await vi.waitFor(() => expect(status).toBe(400))
    }
    // strict still takes the right callback, and ignores a stray path and another method on the way
    const statuses: number[] = []
    const h = setup(async (redirect) => {
      statuses.push((await fetch(redirect.replace('/oauth/callback', '/other?code=x&state=WRONG'))).status)
      statuses.push((await fetch(`${redirect}?code=x&state=WRONG`, { method: 'POST' })).status)
      statuses.push((await fetch(`${redirect}?code=right&state=S1`)).status)
    })
    await h.listen('strict-ok')
    expect(await (loopback as Loopback).authorize({ loginId: 'strict-ok', url: AUTH, state: 'S1', serverUrl: SERVER, strictState: true })).toEqual({ ok: true, code: 'right' })
    await vi.waitFor(() => expect(statuses).toEqual([404, 405, 200]))
  })

  const portFree = (port: number): Promise<boolean> =>
    new Promise((resolve) => {
      const probe = createServer()
      probe.once('error', () => resolve(false))
      probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
    })

  it('AC-3.5 (051) a denied callback returns denied', async () => {
    const h = setup(async (redirect) => {
      await fetch(`${redirect}?error=access_denied&state=S1`)
    })
    expect((await h.listen('d')).ok).toBe(true)
    expect(await (loopback as Loopback).authorize({ loginId: 'd', url: AUTH, state: 'S1', serverUrl: SERVER })).toEqual({ ok: false, reason: 'denied' })
  })

  it('AC-3.6 (051) the 5-minute limit frees the port', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const h = setup(async () => {}, { setTimer: setTimeout, clearTimer: (x) => clearTimeout(x as NodeJS.Timeout) })
      const listened = await h.listen('t')
      if (!listened.ok) throw new Error('no listener')
      const pending = (loopback as Loopback).authorize({ loginId: 't', url: AUTH, state: 'S1', serverUrl: SERVER })
      await vi.advanceTimersByTimeAsync(OAUTH_LOGIN_TIMEOUT_MS - 1)
      let settled = false
      void pending.then(() => (settled = true))
      await vi.advanceTimersByTimeAsync(0)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(await pending).toEqual({ ok: false, reason: 'timed-out' })
      vi.useRealTimers()
      expect(await portFree(portOf(listened.redirectUrl))).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('AC-3.6 (051) cancel frees the port', async () => {
    const h = setup(async () => {})
    const listened = await h.listen('c')
    if (!listened.ok) throw new Error('no listener')
    const pending = (loopback as Loopback).authorize({ loginId: 'c', url: AUTH, state: 'S1', serverUrl: SERVER })
    ;(loopback as Loopback).cancel('c')
    expect(await pending).toEqual({ ok: false, reason: 'cancelled' })
    expect(await portFree(portOf(listened.redirectUrl))).toBe(true)
  })

  it('AC-3.8 (051) main refuses a bad url and never opens the browser', async () => {
    const h = setup(async () => {})
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'http://auth.example.com/a', 'https://127.0.0.1/a', 'https://user:pw@auth.example.com/a']) {
      const listened = await h.listen('b')
      if (!listened.ok) throw new Error('no listener')
      expect(await (loopback as Loopback).authorize({ loginId: 'b', url, state: 'S1', serverUrl: SERVER })).toEqual({ ok: false, reason: 'bad-url' })
      expect(await portFree(portOf(listened.redirectUrl))).toBe(true)
    }
    expect(h.openExternal).not.toHaveBeenCalled()
  })

  it('AC-6.7 (051) a busy fixed port answers port-busy', async () => {
    const holder = createServer()
    await new Promise<void>((resolve) => holder.listen(0, '127.0.0.1', resolve))
    try {
      const h = setup(async () => {})
      expect(await h.listen('busy', (holder.address() as AddressInfo).port)).toEqual({ ok: false, reason: 'port-busy' })
      expect(h.openExternal).not.toHaveBeenCalled()
    } finally {
      holder.close()
    }
  })

  it('AC-3.16 (051) a failing openExternal returns browser-failed and closes the listener', async () => {
    const h = setup(async () => {
      throw new Error('no browser')
    })
    const listened = await h.listen('f')
    if (!listened.ok) throw new Error('no listener')
    expect(await (loopback as Loopback).authorize({ loginId: 'f', url: AUTH, state: 'S1', serverUrl: SERVER })).toEqual({ ok: false, reason: 'browser-failed' })
    expect(await portFree(portOf(listened.redirectUrl))).toBe(true)
  })
})
