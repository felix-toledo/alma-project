// Spec 046 group 5: what spotify_play does about the Spotify app when no device is active (AC-5.1, AC-5.9, AC-5.10).
import { fold } from '../music/fold'
import type { SpotifyDevice } from './types'

export const SPOTIFY_LAUNCH_WAIT_MS = 15000
export const SPOTIFY_LAUNCH_POLL_MS = 1000

export type SpotifyInstallState = 'installed' | 'not-installed' | 'unknown'
export type PlayStep =
  /** `device` undefined: Spotify's own active device, or the one the person named (resolved elsewhere). */
  | { step: 'play-on'; device: SpotifyDevice | undefined }
  | { step: 'open-app' }
  | { step: 'not-installed' }

const isComputer = (d: SpotifyDevice): boolean => fold(d.type) === 'computer'

/** This PC's Spotify: the Computer named as the Windows computer, else the single new Computer device (several and none named: none). */
export function findPcDevice(devices: SpotifyDevice[], computerName: string, before: ReadonlySet<string>): SpotifyDevice | undefined {
  const computers = devices.filter(isComputer)
  const wanted = fold(computerName)
  const named = wanted ? computers.find((d) => fold(d.name) === wanted) : undefined
  if (named) return named
  const fresh = computers.filter((d) => !before.has(d.id))
  return fresh.length === 1 ? fresh[0] : undefined
}

/** `unknown` is treated as installed (Q43); only spotify_play asks, the other tools keep answering noDevice (Q39). */
export function decidePlayStep(i: { devices: SpotifyDevice[]; named: boolean; computerName: string; install: SpotifyInstallState }): PlayStep {
  if (i.named) return { step: 'play-on', device: undefined }
  const active = i.devices.find((d) => d.active)
  if (active) return { step: 'play-on', device: active }
  // Before the app is opened nothing is "new": only a Computer named as this PC counts.
  const pc = findPcDevice(i.devices, i.computerName, new Set(i.devices.map((d) => d.id)))
  if (pc) return { step: 'play-on', device: pc }
  return i.install === 'not-installed' ? { step: 'not-installed' } : { step: 'open-app' }
}
