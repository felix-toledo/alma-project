import type { MessageKey } from '../i18n/messages'

/** Spec 046 AC-2.9: the five steps are data, the words are in the dictionary (`settings.music.guide.*`) so a renamed Spotify screen is a text change. */
export interface SpotifyGuideStep {
  title: MessageKey
  text: MessageKey
}

const step = (n: number): SpotifyGuideStep => ({ title: `settings.music.guide.step${n}.title` as MessageKey, text: `settings.music.guide.step${n}.text` as MessageKey })

export const SPOTIFY_GUIDE: { intro: MessageKey; steps: SpotifyGuideStep[] } = {
  intro: 'settings.music.guide.intro',
  // Premium, create the app, add the redirect URI, add the person's own user, copy the Client ID
  steps: [1, 2, 3, 4, 5].map(step)
}
