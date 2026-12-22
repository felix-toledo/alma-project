import { describe, expect, it } from 'vitest'
import { decidePlayStep, findPcDevice, SPOTIFY_LAUNCH_POLL_MS, SPOTIFY_LAUNCH_WAIT_MS } from '../src/shared/spotify/launch'
import { spotifyControlTool, spotifyPlayTool, spotifyTransferTool, spotifyVolumeTool } from '../src/coordinator/tools/spotify'
import { ToolError } from '../src/coordinator/tools/types'
import type { SpotifyDevice } from '../src/shared/spotify/types'
import { hostSpotifyPort } from '../src/coordinator/spotify/host-port'
import { devicesJson, spotifyToolsHarness } from './support/spotify-tools-harness'

const dev = (id: string, name: string, type = 'Computer', active = false): SpotifyDevice => ({ id, name, type, active })

describe('which step spotify_play takes with no active device (spec 046 group 5)', () => {
  it('(046) the wait is 15 s looked at once a second', () => {
    expect([SPOTIFY_LAUNCH_WAIT_MS, SPOTIFY_LAUNCH_POLL_MS]).toEqual([15000, 1000])
  })

  it("(046) decidePlayStep opens the app only with no active device, none named, this PC's Spotify not listed and the app installed or unknown (unknown counts as installed); not-installed answers notInstalled; a named device never opens; this PC's idle Spotify is played on without opening", () => {
    const base = { devices: [dev('p', 'Phone', 'Smartphone')], named: false, computerName: 'DESKTOP-1', install: 'installed' as const }
    expect(decidePlayStep(base)).toEqual({ step: 'open-app' })
    expect(decidePlayStep({ ...base, install: 'unknown' })).toEqual({ step: 'open-app' })
    expect(decidePlayStep({ ...base, devices: [] })).toEqual({ step: 'open-app' })
    expect(decidePlayStep({ ...base, install: 'not-installed' })).toEqual({ step: 'not-installed' })
    expect(decidePlayStep({ ...base, named: true })).toEqual({ step: 'play-on', device: undefined })
    const active = dev('a', 'Echo', 'Speaker', true)
    expect(decidePlayStep({ ...base, devices: [active] })).toEqual({ step: 'play-on', device: active })
    const pc = dev('c', 'desktop-1')
    expect(decidePlayStep({ ...base, devices: [dev('p', 'Phone', 'Smartphone'), pc], install: 'not-installed' })).toEqual({ step: 'play-on', device: pc })
  })

  it('AC-5.9 (046) a Computer that is not named like this PC is not this PC when the app was not just opened', () => {
    expect(decidePlayStep({ devices: [dev('o', 'OFFICE-PC')], named: false, computerName: 'DESKTOP-1', install: 'installed' })).toEqual({ step: 'open-app' })
  })

  it('AC-5.10 (046) findPcDevice picks the Computer device named as the PC, else the single new Computer device, and ignores phones and speakers', () => {
    const before = new Set(['old'])
    const named = dev('n', 'Desktop-1')
    expect(findPcDevice([dev('x', 'Other'), named], 'DESKTOP-1', before)).toBe(named)
    // one new Computer: it
    const fresh = dev('f', 'Whatever')
    expect(findPcDevice([dev('p', 'Phone', 'Smartphone'), dev('s', 'Echo', 'Speaker'), fresh], 'DESKTOP-1', before)).toBe(fresh)
    // two new Computers and none named: none
    expect(findPcDevice([dev('a', 'A'), dev('b', 'B')], 'DESKTOP-1', before)).toBeUndefined()
    // a Computer that was already there is not new
    expect(findPcDevice([dev('old', 'Old')], 'DESKTOP-1', before)).toBeUndefined()
    // a phone named like the PC is ignored
    expect(findPcDevice([dev('p', 'DESKTOP-1', 'Smartphone')], 'DESKTOP-1', before)).toBeUndefined()
  })
})

const URI = 'spotify:track:4uLU6hMCjMI75M1A2tKUQC'
const noDevice = { status: 404, json: { error: { status: 404, message: 'Player command failed: No active device found', reason: 'NO_ACTIVE_DEVICE' } } }
type Harness = ReturnType<typeof spotifyToolsHarness>
const playRoute = (call: { query: Record<string, string> }) => (call.query.device_id ? { status: 204 } : noDevice)
/** The PC shows up as a device after `after` one-second waits; a phone is there from the start. */
const pcAfter = (after: number, h: () => Harness, extra: Parameters<typeof devicesJson> = []) => () =>
  devicesJson({ id: 'ph', name: 'Phone', type: 'Smartphone' }, ...(h().sleeps.length >= after ? [{ id: 'pc', name: 'DESKTOP-1' }] : []), ...extra)
const plays = (h: Harness) => h.calls.filter((c) => c.method === 'PUT' && c.path === '/v1/me/player/play')

describe('opening the app and waiting for it (spec 046 group 5)', () => {
  it('AC-5.1 (046) with no active device and none named, the installed app is opened with no question and the item plays on this PC', async () => {
    for (const state of [{ install: 'installed' as const, winget: true }, { install: 'unknown' as const, winget: false }, 'throws' as const]) {
      const h: Harness = spotifyToolsHarness({ 'PUT /v1/me/player/play': playRoute, 'GET /v1/me/player/devices': pcAfter(1, () => h) }, { state })
      expect(await spotifyPlayTool.run({ uri: URI }, h.ctx()), String(state)).toMatch(/Alma opened the Spotify app/)
      expect(h.launches).toEqual(['state', 'launch'])
    }
    // not installed: it is never opened
    const missing: Harness = spotifyToolsHarness({ 'PUT /v1/me/player/play': playRoute, 'GET /v1/me/player/devices': pcAfter(1, () => missing) }, { state: { install: 'not-installed', winget: true } })
    await expect(spotifyPlayTool.run({ uri: URI }, missing.ctx())).rejects.toThrow(/not installed.*install_spotify/s)
    expect(missing.launches).toEqual(['state'])
    // the other tools never open the app (Q39): they keep answering noDevice
    const control: Harness = spotifyToolsHarness({ 'PUT /v1/me/player/pause': noDevice, 'PUT /v1/me/player/volume': noDevice, 'GET /v1/me/player/devices': devicesJson({ id: 'ph', name: 'Phone', type: 'Smartphone' }) })
    await expect(spotifyControlTool.run({ action: 'pause' }, control.ctx())).rejects.toThrow(/No Spotify device is active/)
    await expect(spotifyVolumeTool.run({ level: 30 }, control.ctx())).rejects.toThrow(/No Spotify device is active/)
    await expect(spotifyTransferTool.run({ device: 'pc' }, control.ctx())).rejects.toThrow(/No device is named "pc"/)
    expect(control.launches).toEqual([])
  })

  it('AC-5.2 (046) after the open it polls the devices until this PC shows up, then plays on it and says it opened the app', async () => {
    // appears at poll 1, and at the 15th second
    for (const after of [1, 15]) {
      const h: Harness = spotifyToolsHarness({ 'PUT /v1/me/player/play': playRoute, 'GET /v1/me/player/devices': pcAfter(after, () => h) })
      expect(await spotifyPlayTool.run({ uri: URI }, h.ctx())).toMatch(/Alma opened the Spotify app/)
      expect(h.sleeps, String(after)).toEqual(Array(after).fill(SPOTIFY_LAUNCH_POLL_MS))
      expect(plays(h).at(-1)?.query).toEqual({ device_id: 'pc' })
      // a phone that was listed all along was never chosen: the only play with a device is this PC's
      expect(plays(h).filter((c) => c.query.device_id).map((c) => c.query.device_id)).toEqual(['pc'])
    }
    // one second after the wait: timeout
    const late: Harness = spotifyToolsHarness({ 'PUT /v1/me/player/play': playRoute, 'GET /v1/me/player/devices': pcAfter(16, () => late) })
    await expect(spotifyPlayTool.run({ uri: URI }, late.ctx())).rejects.toThrow(/did not show up as a device in time/)
    expect(late.sleeps).toHaveLength(SPOTIFY_LAUNCH_WAIT_MS / SPOTIFY_LAUNCH_POLL_MS)
    // two new Computer devices and none named like the PC: none is chosen
    const two: Harness = spotifyToolsHarness({ 'PUT /v1/me/player/play': playRoute, 'GET /v1/me/player/devices': () => devicesJson(...(two.sleeps.length ? [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] : [])) })
    await expect(spotifyPlayTool.run({ uri: URI }, two.ctx())).rejects.toThrow(/did not show up/)
    expect(plays(two).filter((c) => c.query.device_id)).toEqual([])
    // the single new Computer device is this PC when none is named like it
    const one: Harness = spotifyToolsHarness({ 'PUT /v1/me/player/play': playRoute, 'GET /v1/me/player/devices': () => devicesJson(...(one.sleeps.length ? [{ id: 'n', name: 'Laptop' }] : [])) })
    await spotifyPlayTool.run({ uri: URI }, one.ctx())
    expect(plays(one).at(-1)?.query).toEqual({ device_id: 'n' })
  })

  it('AC-5.3 (046) no device in the wait answers launchTimeout and attempts nothing else', async () => {
    const h: Harness = spotifyToolsHarness({ 'PUT /v1/me/player/play': playRoute, 'GET /v1/me/player/devices': devicesJson({ id: 'ph', name: 'Phone', type: 'Smartphone' }) })
    const error = (await spotifyPlayTool.run({ uri: URI }, h.ctx()).catch((e: Error) => e)) as Error
    expect(error).toBeInstanceOf(ToolError)
    expect(error.message).toMatch(/sign in/)
    expect(error.message).not.toMatch(/youtube/i)
    expect(h.launches).toEqual(['state', 'launch'])
    expect(h.calls.some((c) => c.path === '/v1/me/player')).toBe(false)
    expect(plays(h).filter((c) => c.query.device_id)).toEqual([])
  })

  it('AC-5.4 (046) a refused open answers launchFailed and does not wait', async () => {
    for (const launch of [{ ok: false as const, reason: 'no-handler' }, { ok: false as const, reason: 'failed' }, 'throws' as const]) {
      const h: Harness = spotifyToolsHarness({ 'PUT /v1/me/player/play': playRoute, 'GET /v1/me/player/devices': devicesJson() }, { launch })
      const error = (await spotifyPlayTool.run({ uri: URI }, h.ctx()).catch((e: Error) => e)) as Error
      expect(error.message, String(launch)).toMatch(/could not open the Spotify app/)
      expect(error.message).not.toMatch(/install_spotify|youtube/i)
      expect(h.sleeps).toEqual([])
    }
  })

  it('AC-5.5 (046) an active device or a named device opens nothing', async () => {
    const active = spotifyToolsHarness({ 'PUT /v1/me/player/play': { status: 204 } })
    await spotifyPlayTool.run({ uri: URI }, active.ctx())
    const named = spotifyToolsHarness({ 'PUT /v1/me/player/play': { status: 204 }, 'GET /v1/me/player/devices': devicesJson({ id: 'a', name: 'Echo' }) })
    await spotifyPlayTool.run({ uri: URI, device: 'echo' }, named.ctx())
    expect([...active.launches, ...named.launches]).toEqual([])
  })

  it('AC-5.6 (046) a cancelled run opens nothing before and stops waiting during', async () => {
    // before the open: the cancel arrives while the devices are listed
    const before = new AbortController()
    const a: Harness = spotifyToolsHarness({
      'PUT /v1/me/player/play': playRoute,
      'GET /v1/me/player/devices': () => {
        before.abort()
        return devicesJson()
      }
    })
    await expect(spotifyPlayTool.run({ uri: URI }, a.ctx({ signal: before.signal }))).rejects.toThrow()
    expect(a.launches).not.toContain('launch')
    // during the wait: the cancel arrives at the first poll; no play request follows
    const during = new AbortController()
    const b: Harness = spotifyToolsHarness({
      'PUT /v1/me/player/play': playRoute,
      'GET /v1/me/player/devices': () => {
        if (b.launches.includes('launch')) during.abort()
        return devicesJson()
      }
    })
    await expect(spotifyPlayTool.run({ uri: URI }, b.ctx({ signal: during.signal }))).rejects.toThrow()
    expect(b.launches).toEqual(['state', 'launch'])
    expect(plays(b)).toHaveLength(1)
  })

  it("AC-5.9 (046) this PC's own idle Spotify is played on with device_id and nothing is opened", async () => {
    const h = spotifyToolsHarness({
      'PUT /v1/me/player/play': playRoute,
      'GET /v1/me/player/devices': devicesJson({ id: 'ph', name: 'Phone', type: 'Smartphone' }, { id: 'sp', name: 'Echo', type: 'Speaker' }, { id: 'pc', name: 'desktop-1' })
    })
    const text = await spotifyPlayTool.run({ uri: URI }, h.ctx())
    expect(text).not.toMatch(/opened/)
    expect(h.launches).toEqual([])
    expect(plays(h).filter((c) => c.query.device_id).map((c) => c.query.device_id)).toEqual(['pc'])
    expect(h.calls.some((c) => c.path === '/v1/me/player')).toBe(false)
  })
})

describe('the host port of the Spotify app (spec 046)', () => {
  const portOf = (reply: { ok: boolean; message: string }) => hostSpotifyPort(async () => reply)

  it('AC-6.1 (046) the state reply is read as {install, winget}; anything else is unknown with no winget', async () => {
    expect(await portOf({ ok: true, message: JSON.stringify({ install: 'not-installed', winget: true }) }).state()).toEqual({ install: 'not-installed', winget: true })
    for (const message of ['not json', '{}', JSON.stringify({ install: 'maybe', winget: 1 }), '']) expect(await portOf({ ok: true, message }).state(), message).toEqual({ install: 'unknown', winget: false })
    expect(await portOf({ ok: false, message: '' }).state()).toEqual({ install: 'unknown', winget: false })
  })

  it('AC-5.7 (046) launch sends the action with no field', async () => {
    const seen: unknown[] = []
    const port = hostSpotifyPort(async (request) => (seen.push(request), { ok: true, message: '' }))
    expect(await port.launch()).toEqual({ ok: true })
    expect(seen).toEqual([{ action: 'spotify.launch' }])
    expect(await portOf({ ok: false, message: 'x' }).launch()).toEqual({ ok: false, reason: 'failed' })
  })
})
