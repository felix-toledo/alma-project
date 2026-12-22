import { describe, expect, it, vi } from 'vitest'
import { type InstallProbes, launchSpotify, readInstallState, SPOTIFY_ADDRESS } from '../src/main/spotify-host'
import type { HostRequest } from '../src/shared/types'

describe('opening the Spotify app (spec 046 AC-5.7)', () => {
  it('AC-5.7 (046) main opens only the constant address, takes no payload and audits the outcome only', async () => {
    const openExternal = vi.fn(async (_address: string) => {})
    const audit = vi.fn()
    // the host request has no field: a type test (this line fails to compile if a field is added)
    const request: Extract<HostRequest, { action: 'spotify.launch' }> = { action: 'spotify.launch' }
    expect(Object.keys(request)).toEqual(['action'])
    // anything a hostile caller passes beside the deps is ignored
    expect((await (launchSpotify as (...a: unknown[]) => ReturnType<typeof launchSpotify>)({ openExternal, audit }, 'https://evil.com', { address: 'x' })).ok).toBe(true)
    expect(openExternal).toHaveBeenCalledExactlyOnceWith(SPOTIFY_ADDRESS)
    expect(SPOTIFY_ADDRESS).toBe('spotify:')
    expect(audit).toHaveBeenCalledExactlyOnceWith({ action: 'spotify.launch', actor: 'agent', outcome: 'ok' })
    // a refused open is ok:false and audited as an error, with no detail
    const failing = { openExternal: vi.fn(async () => Promise.reject(new Error('No handler for spotify: C:\\Users\\Felix'))), audit: vi.fn() }
    expect((await launchSpotify(failing)).ok).toBe(false)
    expect(failing.audit).toHaveBeenCalledExactlyOnceWith({ action: 'spotify.launch', actor: 'agent', outcome: 'error' })
  })
})

describe('is Spotify installed (spec 046 AC-6.1; fixtures reconstructed until T73)', () => {
  const probes = (over: Partial<InstallProbes> = {}) => ({
    appData: 'C:\\Users\\U\\AppData\\Roaming',
    localAppData: 'C:\\Users\\U\\AppData\\Local',
    fileExists: vi.fn(async (_path: string) => false),
    registryHas: vi.fn(async (_key: string) => false),
    findWinget: vi.fn(async () => true),
    ...over
  })

  it('AC-6.1 (046) the install check reads fixed keys and paths and a failed read is unknown', async () => {
    // classic installer: the per-user folder
    const classic = probes({ fileExists: vi.fn(async (p: string) => p === 'C:\\Users\\U\\AppData\\Roaming\\Spotify\\Spotify.exe') })
    expect(await readInstallState(classic)).toEqual({ install: 'installed', winget: true })
    // Store app: its execution alias
    const store = probes({ fileExists: vi.fn(async (p: string) => p === 'C:\\Users\\U\\AppData\\Local\\Microsoft\\WindowsApps\\Spotify.exe') })
    expect((await readInstallState(store)).install).toBe('installed')
    // the protocol handler key
    expect((await readInstallState(probes({ registryHas: vi.fn(async () => true) }))).install).toBe('installed')
    // none
    const fileExists = vi.fn(async (_path: string) => false)
    const registryHas = vi.fn(async (_key: string) => false)
    const none = probes({ findWinget: vi.fn(async () => false), fileExists, registryHas })
    expect(await readInstallState(none)).toEqual({ install: 'not-installed', winget: false })
    // every path and key read is a constant of this file: nothing from outside is passed in
    const reads = [...fileExists.mock.calls.map(([p]) => p), ...registryHas.mock.calls.map(([k]) => k)]
    expect(reads.length).toBeGreaterThanOrEqual(3)
    expect(reads.every((r) => /Spotify|spotify/.test(r))).toBe(true)
    // a read that throws, or an environment with no folders, is unknown and never not-installed
    expect((await readInstallState(probes({ registryHas: vi.fn(async () => Promise.reject(new Error('boom'))) }))).install).toBe('unknown')
    expect((await readInstallState(probes({ appData: undefined }))).install).toBe('unknown')
    // a failing winget lookup is "no winget", not a failure of the check
    expect((await readInstallState(probes({ findWinget: vi.fn(async () => Promise.reject(new Error('x'))) }))).winget).toBe(false)
  })
})
