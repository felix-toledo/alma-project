// What the Spotify tools may do (spec 046 plan §3.3): every method throws a `ToolError` in the person's words, none returns or logs a token.
import { neutral } from '../../shared/initiative/frame'
import { SPOTIFY_INSTALL_TOOL, YOUTUBE_TOOL } from '../../shared/music/names'
import { decidePlayStep, findPcDevice, SPOTIFY_LAUNCH_POLL_MS, SPOTIFY_LAUNCH_WAIT_MS, type SpotifyInstallState } from '../../shared/spotify/launch'
import { mapDevices, mapItem, mapSearch, resolveDevice } from '../../shared/spotify/map'
import type { SpotifyDevice, SpotifyFailure, SpotifyHit, SpotifyType } from '../../shared/spotify/types'
import { nextVolume } from '../../shared/spotify/volume'
import { ToolError } from '../tools/types'
import type { SpotifyApi, SpotifyRequest } from './api'

export interface SpotifyToolPort {
  /** Synchronous, from the last known state: decides whether the six tools are offered (AC-3.9). */
  connected(): boolean
  search(i: { query: string; type: SpotifyType }, signal: AbortSignal): Promise<SpotifyHit[]>
  devices(signal: AbortSignal): Promise<SpotifyDevice[]>
  /** `name` is missing when Spotify would not say what it started (the play itself worked). */
  play(i: { target: { uri: string } | { query: string; type: SpotifyType }; device?: string }, signal: AbortSignal): Promise<{ name?: string; artists: string[]; opened?: true }>
  transfer(device: string, signal: AbortSignal): Promise<{ device: string }>
  control(action: 'pause' | 'resume' | 'next' | 'previous', signal: AbortSignal): Promise<void>
  /** A relative change needs the active device's level; when it is unknown this throws noVolume and sends nothing. */
  volume(i: { level: number } | { change: number }, signal: AbortSignal): Promise<{ level: number }>
}

/** The devices as the model reads them: names are Spotify's data, so a closing tag in one cannot end the frame. */
export const deviceLines = (devices: SpotifyDevice[]): string =>
  devices.length
    ? devices.map((d) => `- ${neutral(d.name)} | ${neutral(d.type)} | ${d.active ? 'active' : 'inactive'}${d.volume === undefined ? '' : ` | volume ${d.volume}%`}`).join('\n')
    : '(no device is online)'

const CONTROL: Record<'pause' | 'resume' | 'next' | 'previous', Pick<SpotifyRequest, 'method' | 'path'>> = {
  pause: { method: 'PUT', path: '/v1/me/player/pause' },
  resume: { method: 'PUT', path: '/v1/me/player/play' },
  next: { method: 'POST', path: '/v1/me/player/next' },
  previous: { method: 'POST', path: '/v1/me/player/previous' }
}

const ITEM_PATH: Record<string, string> = { track: 'tracks', album: 'albums', artist: 'artists', playlist: 'playlists' }

/** What main does about the Spotify app (spec 046 plan 10.1): both calls carry no input. */
export interface SpotifyHostPort {
  launch(): Promise<{ ok: true } | { ok: false; reason: string }>
  state(): Promise<{ install: SpotifyInstallState; winget: boolean }>
}

export function createSpotifyPort(deps: {
  api: SpotifyApi
  connected(): boolean
  /** Without it `spotify_play` never opens the app and answers noDevice like the other tools. */
  launch?: { host: SpotifyHostPort; sleep(ms: number, signal: AbortSignal): Promise<void>; computerName(): string }
}): SpotifyToolPort {
  /** A failure as a sentence. "No device" carries the list, so the agent can offer one; the lookup never fails the sentence. */
  const raise = async (failure: SpotifyFailure, signal: AbortSignal): Promise<ToolError> => {
    switch (failure.kind) {
      case 'premiumRequired':
        return new ToolError('tool.spotify.premiumRequired', { youtube: YOUTUBE_TOOL })
      case 'failed':
        return new ToolError('tool.spotify.failed', { code: failure.reason })
      case 'noDevice': {
        const reply = await deps.api.call({ method: 'GET', path: '/v1/me/player/devices' }, signal)
        return new ToolError('tool.spotify.noDevice', { devices: deviceLines(reply.ok ? mapDevices(reply.json) : []) })
      }
      default:
        return new ToolError(`tool.spotify.${failure.kind}`)
    }
  }
  const call = async (request: SpotifyRequest, signal: AbortSignal): Promise<unknown> => {
    const reply = await deps.api.call(request, signal)
    if (!reply.ok) throw await raise(reply.failure, signal)
    return reply.json
  }
  const search: SpotifyToolPort['search'] = async (i, signal) => mapSearch(i.type, await call({ method: 'GET', path: '/v1/search', query: { q: i.query, type: i.type, limit: '5' } }, signal))
  const devices: SpotifyToolPort['devices'] = async (signal) => mapDevices(await call({ method: 'GET', path: '/v1/me/player/devices' }, signal))

  /** The device the person named, or the sentence that says why there is none. */
  const pick = async (name: string, signal: AbortSignal): Promise<SpotifyDevice> => {
    const all = await devices(signal)
    const found = resolveDevice(all, name)
    if (found.kind === 'one') return found.device
    if (found.kind === 'several') throw new ToolError('tool.spotify.severalDevices', { name, devices: deviceLines(found.devices) })
    throw new ToolError('tool.spotify.noSuchDevice', { name, devices: deviceLines(all) })
  }

  /** The device to play on when none is active: this PC's idle Spotify, else the app opened and waited for (AC-5.1, AC-5.2, AC-5.9). */
  const openOnce = async (launch: NonNullable<typeof deps.launch>, signal: AbortSignal): Promise<{ device: SpotifyDevice; opened: boolean }> => {
    const before = await devices(signal)
    const decide = (install: SpotifyInstallState) => decidePlayStep({ devices: before, named: false, computerName: launch.computerName(), install })
    let step = decide('unknown')
    if (step.step === 'open-app') {
      // A failed check is unknown, which counts as installed: an install is never triggered by it (Q43).
      const state = await launch.host.state().catch(() => ({ install: 'unknown' as const }))
      step = decide(state.install)
    }
    if (step.step === 'play-on' && step.device) return { device: step.device, opened: false }
    if (step.step === 'not-installed') throw new ToolError('tool.spotify.notInstalled', { install: SPOTIFY_INSTALL_TOOL })
    signal.throwIfAborted()
    const launched = await launch.host.launch().catch(() => ({ ok: false as const }))
    if (!launched.ok) throw new ToolError('tool.spotify.launchFailed')
    const known = new Set(before.map((d) => d.id))
    // ponytail: a fixed number of polls, the time the listing itself takes is not counted; a clock if it ever matters
    for (let waited = 0; waited < SPOTIFY_LAUNCH_WAIT_MS; waited += SPOTIFY_LAUNCH_POLL_MS) {
      await launch.sleep(SPOTIFY_LAUNCH_POLL_MS, signal)
      const found = findPcDevice(await devices(signal), launch.computerName(), known)
      if (found) return { device: found, opened: true }
    }
    throw new ToolError('tool.spotify.launchTimeout')
  }

  // Plays asked at the same time share one launch and one wait. ponytail: the first caller's signal governs it; a per-caller wait if that ever matters.
  let opening: ReturnType<typeof openOnce> | undefined
  const findOrOpen: typeof openOnce = (launch, signal) => {
    opening ??= openOnce(launch, signal).finally(() => {
      opening = undefined
    })
    return opening
  }

  return {
    connected: deps.connected,
    search,
    devices,

    async play(i, signal) {
      let uri: string
      let known: { name?: string; artists: string[] } | undefined
      if ('uri' in i.target) uri = i.target.uri
      else {
        const first = (await search(i.target, signal))[0]
        if (!first) throw new ToolError('tool.spotify.noResults', { type: i.target.type })
        uri = first.uri
        known = { name: first.name, artists: first.artists }
      }
      const device = i.device ? await pick(i.device, signal) : undefined
      const send = (id?: string) => deps.api.call({ method: 'PUT', path: '/v1/me/player/play', ...(id ? { query: { device_id: id } } : {}), body: uri.startsWith('spotify:track:') ? { uris: [uri] } : { context_uri: uri } }, signal)
      let reply = await send(device?.id)
      let opened = false
      // Only an unnamed play that Spotify answers "no active device" goes on to this PC's Spotify (AC-3.3, AC-5.1).
      if (!reply.ok && reply.failure.kind === 'noDevice' && !device && deps.launch) {
        const target = await findOrOpen(deps.launch, signal)
        opened = target.opened
        reply = await send(target.device.id)
      }
      if (!reply.ok) throw await raise(reply.failure, signal)
      if (known) return { ...known, ...(opened ? { opened: true as const } : {}) }
      // One cheap lookup for the name; if it fails the start still happened, so the answer says so without a name.
      const [, type, id] = uri.split(':')
      const item = await deps.api.call({ method: 'GET', path: `/v1/${ITEM_PATH[type]}/${id}`, ...(type === 'playlist' ? { query: { fields: 'name' } } : {}) }, signal)
      return { ...(item.ok ? mapItem(item.json) : { artists: [] }), ...(opened ? { opened: true as const } : {}) }
    },

    async transfer(name, signal) {
      const device = await pick(name, signal)
      // `play` is left out on purpose: what was playing keeps playing, what was paused stays paused.
      await call({ method: 'PUT', path: '/v1/me/player', body: { device_ids: [device.id] } }, signal)
      return { device: device.name }
    },

    async control(action, signal) {
      await call(CONTROL[action], signal)
    },

    async volume(i, signal) {
      const level = nextVolume('change' in i ? (await devices(signal)).find((d) => d.active)?.volume : undefined, i)
      if (level === undefined) throw new ToolError('tool.spotify.noVolume')
      await call({ method: 'PUT', path: '/v1/me/player/volume', query: { volume_percent: String(level) } }, signal)
      return { level }
    }
  }
}
