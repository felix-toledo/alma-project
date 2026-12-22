import { createSpotifyApi } from '../../src/coordinator/spotify/api'
import { createSpotifyPort } from '../../src/coordinator/spotify/port'
import type { ToolContext } from '../../src/coordinator/tools/types'
import { defaultSettings } from '../../src/shared/defaults'

type Answer = { status?: number; json?: unknown } | 'network'
export interface SeenCall {
  method: string
  path: string
  query: Record<string, string>
  body: unknown
}

/** The Spotify Web API as a table of `"METHOD /path"` to an answer (or a function of the call); every request is recorded, an unlisted one is a 404. */
export interface LaunchOptions {
  launch?: { ok: true } | { ok: false; reason: string } | 'throws'
  state?: { install: 'installed' | 'not-installed' | 'unknown'; winget: boolean } | 'throws'
  computerName?: string
}

export function spotifyToolsHarness(routes: Record<string, Answer | ((call: SeenCall) => Answer)> = {}, options: LaunchOptions = {}) {
  const calls: SeenCall[] = []
  const table = { ...routes }
  const api = createSpotifyApi({
    auth: { accessToken: async () => ({ ok: true, token: 'T' }) },
    fetch: (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = new URL(String(input))
      const call: SeenCall = { method: init?.method ?? 'GET', path: url.pathname, query: Object.fromEntries(url.searchParams), body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }
      calls.push(call)
      const route = table[`${call.method} ${call.path}`] ?? { status: 404, json: {} }
      const answer = typeof route === 'function' ? route(call) : route
      if (answer === 'network') throw new TypeError('fetch failed')
      return new Response(answer.status === 204 ? null : JSON.stringify(answer.json ?? {}), { status: answer.status ?? 200 })
    }) as typeof fetch,
    sleep: async () => undefined
  })
  // The host and the clock of the open-the-app step (spec 046 group 5): every call is recorded, the sleep returns at once.
  const launches: string[] = []
  const sleeps: number[] = []
  const port = createSpotifyPort({
    api,
    connected: () => true,
    launch: {
      host: {
        async launch() {
          launches.push('launch')
          if (options.launch === 'throws') throw new Error('host down')
          return options.launch ?? { ok: true }
        },
        async state() {
          launches.push('state')
          if (options.state === 'throws') throw new Error('host down')
          return options.state ?? { install: 'installed', winget: true }
        }
      },
      sleep: async (ms, signal) => {
        signal.throwIfAborted()
        sleeps.push(ms)
      },
      computerName: () => options.computerName ?? 'DESKTOP-1'
    }
  })
  const shown: Array<{ key: string; params?: unknown }> = []
  const ctx = (over: Partial<ToolContext> = {}): ToolContext =>
    ({ workspace: '.', signal: new AbortController().signal, settings: defaultSettings(), host: { request: async () => ({ ok: true, message: '' }) }, reportText: (t) => void shown.push(t), spotify: port, ...over }) as ToolContext
  return { calls, routes: table, port, ctx, shown, launches, sleeps }
}

export const devicesJson = (...devices: Array<{ id: string; name: string; type?: string; is_active?: boolean; volume_percent?: number | null }>) => ({ json: { devices: devices.map((d) => ({ type: 'Computer', is_active: false, volume_percent: 50, ...d })) } })
