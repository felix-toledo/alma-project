import { isSpotifyClientId } from './client-id'

/** The person's own Spotify app (spec 046, Q15): the client id is not a secret. The tokens are in the credential store, never here. */
export interface SpotifySettings {
  clientId: string
}

export const defaultSpotifySettings = (): SpotifySettings => ({ clientId: '' })

/** From disk or an older version: anything that is not a client id reads as none (plan §3.4). */
export function sanitizeSpotifySettings(stored: unknown): SpotifySettings {
  const id = typeof stored === 'object' && stored !== null ? (stored as { clientId?: unknown }).clientId : undefined
  return { clientId: isSpotifyClientId(id) ? id : '' }
}
