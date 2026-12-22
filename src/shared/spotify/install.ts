// Spec 046 group 6: installing Spotify with winget, only on the person's approval. Constants and pure rules; nothing here runs a process.
import type { Language } from '../i18n/language'
import { translate } from '../i18n/messages'
import type { ThreadChannel } from '../types'

export const SPOTIFY_PACKAGE_ID = 'Spotify.Spotify'
/** The whole winget call as an array, never a shell string; the two agreement flags are Q45. RECONSTRUCTED until the real-PC check T73 confirms the flags. */
export const SPOTIFY_INSTALL_ARGS: readonly string[] = Object.freeze(['install', '--id', SPOTIFY_PACKAGE_ID, '--exact', '--source', 'winget', '--scope', 'user', '--silent', '--disable-interactivity', '--accept-package-agreements', '--accept-source-agreements'])
export const SPOTIFY_INSTALL_TIMEOUT_MS = 5 * 60 * 1000

export type SpotifyInstallReason = 'offline' | 'not-found' | 'blocked' | 'cancelled' | 'timeout' | 'other'

// winget's HRESULT exit codes. RECONSTRUCTED from its documentation (T73 replaces them with what a real PC returns).
const OFFLINE = [0x8a150008, 0x8a15000b, 0x8a15000f, 0x8a150019, 0x8a150107]
const NOT_FOUND = [0x8a150010, 0x8a150014, 0x8a150017]
const BLOCKED = [0x8a15010f, 0x8a150056]
const CANCELLED = [0x8a150005, 0x8a15010c]

/** Never winget's own text: the model would read it as instructions (AC-6.7). */
export function mapWingetExit(code: number | null, timedOut: boolean): SpotifyInstallReason {
  if (timedOut) return 'timeout'
  if (code === null) return 'other'
  const unsigned = code >>> 0
  if (OFFLINE.includes(unsigned)) return 'offline'
  if (NOT_FOUND.includes(unsigned)) return 'not-found'
  if (BLOCKED.includes(unsigned)) return 'blocked'
  if (CANCELLED.includes(unsigned)) return 'cancelled'
  return 'other'
}

/** Q44: only a top-level run the person started in the desktop chat. Alma cannot tell whether someone sits at the PC, so every other origin is out. */
export function installAllowedHere(run: { kind: 'attended' | 'unattended'; channel?: ThreadChannel; do?: true; depth: number }): boolean {
  return run.kind === 'attended' && run.channel === undefined && run.do === undefined && run.depth === 0
}

/** The card text, from constants and the language only (AC-6.2): no model text can enter it. */
export function installCardLines(language: Language): { title: string; lines: string[] } {
  const command = `winget ${SPOTIFY_INSTALL_ARGS.join(' ')}`
  return {
    title: translate(language, 'tool.spotify.installCard.title'),
    lines: [
      translate(language, 'tool.spotify.installCard.program'),
      translate(language, 'tool.spotify.installCard.package', { id: SPOTIFY_PACKAGE_ID }),
      translate(language, 'tool.spotify.installCard.command', { command }),
      translate(language, 'tool.spotify.installCard.scope'),
      translate(language, 'tool.spotify.installCard.terms')
    ]
  }
}
