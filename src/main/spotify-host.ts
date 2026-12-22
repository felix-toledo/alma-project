// Spec 046 group 5 and 6: the two host actions that touch the Spotify app. They take no input from the coordinator (AC-5.7).
import { join } from 'node:path'
import type { SpotifyInstallState } from '../shared/spotify/launch'
import { type ProcessRun, system32, wingetPath } from './process-run'

/** Opens or focuses the app through its protocol handler. A constant: no model text reaches it. */
export const SPOTIFY_ADDRESS = 'spotify:'

export async function launchSpotify(deps: { openExternal(address: string): Promise<void>; audit(entry: { action: 'spotify.launch'; actor: 'agent'; outcome: 'ok' | 'error' }): void }): Promise<{ ok: boolean; message: string }> {
  try {
    await deps.openExternal(SPOTIFY_ADDRESS)
  } catch {
    deps.audit({ action: 'spotify.launch', actor: 'agent', outcome: 'error' })
    return { ok: false, message: '' }
  }
  deps.audit({ action: 'spotify.launch', actor: 'agent', outcome: 'ok' })
  return { ok: true, message: '' }
}

// Reconstructed (plan 8b item 2) until the owner's real-PC check T73 confirms them: the protocol handler key, the classic per-user folder, the Store execution alias.
const PROTOCOL_KEY = 'HKCU\\Software\\Classes\\spotify\\shell\\open\\command'
const CLASSIC_EXE = ['Spotify', 'Spotify.exe']
const STORE_ALIAS = ['Microsoft', 'WindowsApps', 'Spotify.exe']

export interface InstallProbes {
  appData: string | undefined
  localAppData: string | undefined
  fileExists(path: string): Promise<boolean>
  /** True when the key exists, false when it does not; throws when the read itself failed. */
  registryHas(key: string): Promise<boolean>
  findWinget(): Promise<boolean>
}

/** Read-only. A read that fails is `unknown`, which the caller treats as installed (Q43). */
export async function readInstallState(probes: InstallProbes): Promise<{ install: SpotifyInstallState; winget: boolean }> {
  const winget = await probes.findWinget().catch(() => false)
  try {
    if (!probes.appData || !probes.localAppData) return { install: 'unknown', winget }
    const found = (await probes.fileExists(join(probes.appData, ...CLASSIC_EXE))) || (await probes.fileExists(join(probes.localAppData, ...STORE_ALIAS))) || (await probes.registryHas(PROTOCOL_KEY))
    return { install: found ? 'installed' : 'not-installed', winget }
  } catch {
    return { install: 'unknown', winget }
  }
}

/** The real probes: `reg query` exits 0 when the key exists and 1 when it does not; anything else is a failed read. */
export function realInstallProbes(run: ProcessRun, fileExists: (path: string) => Promise<boolean>, env: NodeJS.ProcessEnv): InstallProbes {
  return {
    appData: env.APPDATA,
    localAppData: env.LOCALAPPDATA,
    fileExists,
    async registryHas(key) {
      const { code } = await run(system32('reg.exe', env), ['query', key], { timeoutMs: 5000 })
      if (code === 0) return true
      if (code === 1) return false
      throw new Error(String(code))
    },
    async findWinget() {
      return fileExists(wingetPath(env))
    }
  }
}
