import type { MessageKey } from '../../i18n/messages'

/** Spec 053 group 1: the steps are data, the words are in the dictionary (`calendar.google.guide.*`) so a renamed Google screen is a text change. */
export interface GuideStep {
  title: MessageKey
  do: MessageKey
  next: MessageKey
}

const step = (n: number): GuideStep => ({
  title: `calendar.google.guide.step${n}.title` as MessageKey,
  do: `calendar.google.guide.step${n}.do` as MessageKey,
  next: `calendar.google.guide.step${n}.next` as MessageKey
})

export const GOOGLE_GUIDE: { intro: MessageKey; simplerWay: MessageKey; steps: GuideStep[] } = {
  intro: 'calendar.google.guide.intro',
  simplerWay: 'calendar.google.guide.simplerWay',
  // project, calendar service, consent screen, publishing, the app's id, copy the pair into Alma
  steps: [1, 2, 3, 4, 5, 6].map(step)
}

const CLIENT_ID = /^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/

/** AC-1.4: a client id looks like `1234-abc.apps.googleusercontent.com`; a pasted JSON file or a link is not one. */
export const isClientId = (text: string): boolean => CLIENT_ID.test(text.trim())
