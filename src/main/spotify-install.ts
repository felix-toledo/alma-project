// Spec 046 AC-6.3, AC-6.10, AC-6.13: the one place that installs software. A fixed winget call by its absolute path, no input, one attempt, a time limit.
import { mapWingetExit, SPOTIFY_INSTALL_ARGS, SPOTIFY_INSTALL_TIMEOUT_MS } from '../shared/spotify/install'
import { type ProcessRun, wingetPath } from './process-run'

export interface SpotifyInstallDeps {
  run: ProcessRun
  /** The run's own: ends the winget process this call started. */
  signal: AbortSignal
  /** Outcome and a reason code only: never winget's output, a path or a version (AC-6.10). */
  audit(entry: { action: 'spotify.install'; actor: 'agent'; outcome: 'ok' | 'error'; detail?: { reason: string } }): void
}

let installing = false

/** The reply `message` is the reason on a failure (a code from the fixed list), empty on success. */
export async function installSpotify(deps: SpotifyInstallDeps): Promise<{ ok: boolean; message: string }> {
  const fail = (reason: string): { ok: false; message: string } => {
    deps.audit({ action: 'spotify.install', actor: 'agent', outcome: 'error', detail: { reason } })
    return { ok: false, message: reason }
  }
  if (installing) return fail('other')
  if (deps.signal.aborted) return fail('cancelled')
  installing = true
  try {
    const { code, timedOut } = await deps.run(wingetPath(), SPOTIFY_INSTALL_ARGS, { signal: deps.signal, timeoutMs: SPOTIFY_INSTALL_TIMEOUT_MS })
    if (code === 0 && !timedOut) {
      deps.audit({ action: 'spotify.install', actor: 'agent', outcome: 'ok' })
      return { ok: true, message: '' }
    }
    return fail(deps.signal.aborted ? 'cancelled' : mapWingetExit(code, timedOut))
  } finally {
    installing = false
  }
}
