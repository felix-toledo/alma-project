/** What `isAllowedOAuthUrl` is given as the server: Spotify's login pages are public https. */
export const SPOTIFY_ORIGIN = 'https://accounts.spotify.com'
export const SPOTIFY_TOKEN_URL = `${SPOTIFY_ORIGIN}/api/token`

/** Q8: read the player, change it, read what is playing, read private playlists. Nothing that edits the library. */
export const SPOTIFY_SCOPES = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing', 'playlist-read-private'] as const

/** PKCE only: there is no client secret anywhere (BR-2). */
export function spotifyAuthorizeUrl(i: { clientId: string; redirectUrl: string; state: string; challenge: string }): string {
  const url = new URL('/authorize', SPOTIFY_ORIGIN)
  const q = url.searchParams
  q.set('client_id', i.clientId)
  q.set('response_type', 'code')
  q.set('redirect_uri', i.redirectUrl)
  q.set('scope', SPOTIFY_SCOPES.join(' '))
  q.set('state', i.state)
  q.set('code_challenge', i.challenge)
  q.set('code_challenge_method', 'S256')
  return url.toString()
}
