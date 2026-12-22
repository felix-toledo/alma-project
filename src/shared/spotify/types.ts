export type SpotifyType = 'track' | 'album' | 'artist' | 'playlist'

export type SpotifyFailure =
  | { kind: 'relogin' }
  | { kind: 'notConnected' }
  | { kind: 'premiumRequired' }
  | { kind: 'notAllowed' }
  | { kind: 'noDevice' }
  | { kind: 'noVolume' }
  | { kind: 'busy' }
  | { kind: 'unreachable' }
  | { kind: 'failed'; reason: string }

export interface SpotifyHit {
  name: string
  artists: string[]
  uri: string
}

export interface SpotifyDevice {
  id: string
  name: string
  type: string
  active: boolean
  volume?: number
}

/** What the «Música» tab is told about the Windows media sessions (Step 1): enough for one line, nothing else of them. */
export type MediaStatus = { sessions: { app: string; title?: string; playing: boolean }[] } | { failed: true }

/** What the «Música» tab is told about the account (plan §3.4). */
export interface SpotifyStatus {
  clientSaved: boolean
  connected: boolean
  displayName?: string
  /** The login is held in memory only because the system cannot seal it. */
  sessionOnly: boolean
  /** The exact address the person adds to their own app in the Spotify dashboard. */
  redirectUri: string
}

/** Why a login did not finish (plan §3.4). */
export type SpotifyConnectError = 'no-client' | 'port-busy' | 'denied' | 'timeout' | 'bad-state' | 'cancelled' | 'browser-failed' | 'offline' | 'not-allowed' | 'error'
