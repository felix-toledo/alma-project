import type { MessageKey } from '../i18n/messages'
import type { MediaStatus, SpotifyConnectError, SpotifyStatus } from './types'

export interface MusicTabView {
  connected: boolean
  displayName?: string
  /** AC-2.1: nothing can be started without a saved client id, and with a login there is nothing to start. */
  connectDisabled: boolean
  /** The line shown in place of the button's promise when the client id is missing. */
  needClientId?: MessageKey
  showGuide: boolean
  /** The login lives in memory only (the system cannot seal it). */
  sessionOnlyWarning: boolean
  redirectUri: string
  /** The Step 1 line (Windows media session); missing until the answer arrives. */
  session?: { key: MessageKey; params?: { app: string } }
}

function sessionLine(media: MediaStatus | undefined): MusicTabView['session'] {
  if (!media) return undefined
  if ('failed' in media) return { key: 'settings.music.session.failed' }
  const playing = media.sessions.find((s) => s.playing)
  return playing ? { key: 'settings.music.session.playing', params: { app: playing.app } } : { key: 'settings.music.session.none' }
}

/** What the «Música» tab shows for a status (spec 046 plan §6): the window decides nothing itself. */
export function musicTabView(status: SpotifyStatus | undefined, media?: MediaStatus): MusicTabView {
  const session = sessionLine(media)
  if (!status) return { connected: false, connectDisabled: true, showGuide: false, sessionOnlyWarning: false, redirectUri: '', ...(session ? { session } : {}) }
  return {
    ...(session ? { session } : {}),
    connected: status.connected,
    ...(status.displayName ? { displayName: status.displayName } : {}),
    connectDisabled: status.connected || !status.clientSaved,
    ...(!status.connected && !status.clientSaved ? { needClientId: 'settings.music.needClientId' as const } : {}),
    showGuide: !status.connected,
    sessionOnlyWarning: status.connected && status.sessionOnly,
    redirectUri: status.redirectUri
  }
}

const ERROR_KEYS: Record<SpotifyConnectError, MessageKey> = {
  'no-client': 'settings.music.needClientId',
  'port-busy': 'settings.music.portBusy',
  denied: 'settings.music.denied',
  timeout: 'settings.music.timeout',
  'bad-state': 'settings.music.badState',
  cancelled: 'settings.music.cancelled',
  'browser-failed': 'settings.music.browserFailed',
  offline: 'settings.music.offline',
  'not-allowed': 'settings.music.notAllowed',
  error: 'settings.music.error'
}

/** AC-2.3, AC-2.4: the cause of a login that did not finish, as a dictionary key. */
export const connectErrorKey = (error: SpotifyConnectError): MessageKey => ERROR_KEYS[error]
