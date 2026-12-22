// Spec 046 Step 3 (BR-12): the only door to the browser for the YouTube tool. The coordinator sends an address; main
// opens it only if it is exactly the fixed search, so a compromised coordinator still cannot open another host.
import { isYoutubeSearchUrl } from '../shared/youtube'

export interface YoutubeOpenDeps {
  openExternal(url: string): Promise<void>
  /** Outcome only: never the address or the words. */
  audit(event: { action: 'youtube.open'; actor: 'agent'; outcome: 'ok' | 'denied' | 'error' }): void
}

export async function openYoutube(url: string, deps: YoutubeOpenDeps): Promise<{ ok: boolean; message: string }> {
  if (!isYoutubeSearchUrl(url)) {
    deps.audit({ action: 'youtube.open', actor: 'agent', outcome: 'denied' })
    return { ok: false, message: '' }
  }
  try {
    await deps.openExternal(url)
  } catch {
    deps.audit({ action: 'youtube.open', actor: 'agent', outcome: 'error' })
    return { ok: false, message: '' }
  }
  deps.audit({ action: 'youtube.open', actor: 'agent', outcome: 'ok' })
  return { ok: true, message: '' }
}
