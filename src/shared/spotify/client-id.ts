/** A Spotify dashboard client id is 32 hex characters, kept lowercase (AC-2.10). The caller trims and lowercases what the person typed; no spaces are forgiven here. */
export function isSpotifyClientId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value)
}
