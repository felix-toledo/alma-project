// Spec 046 group 7: YouTube played in Alma's own browser by a fixed flow run in main. Pure rules: which address may be
// loaded (BR-16), which result is "the first" (Q36), which control is the consent screen's reject (Q37), what a watch page is.
import type { AxNode } from './browser/outline'
import { neutral } from './initiative/frame'
import { YOUTUBE_ORIGIN } from './youtube'

export const YOUTUBE_WATCH_PREFIX = `${YOUTUBE_ORIGIN}/watch?v=` as const

// A YouTube video id: 11 characters of the URL-safe base64 alphabet.
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

export function youtubeWatchUrl(videoId: string): string {
  if (!VIDEO_ID.test(videoId)) throw new Error('invalid video id')
  return YOUTUBE_WATCH_PREFIX + videoId
}

/** True only for the exact address `youtubeWatchUrl` builds: https, host, no port or credentials, `/watch`, one parameter `v`. */
export function isYoutubeWatchUrl(url: string): boolean {
  return typeof url === 'string' && url.startsWith(YOUTUBE_WATCH_PREFIX) && VIDEO_ID.test(url.slice(YOUTUBE_WATCH_PREFIX.length))
}

// ---- Reading the page. Everything below works over the plain accessibility tree and decides nothing about the network. ----

/** The only controls the flow ever presses (AC-7.4): the consent screen's reject and the player's play. Never "Skip ads". */
export const FLOW_PRESSABLE = ['consent-reject', 'play'] as const

const textsOf = (nodes: AxNode[]): AxNode[] =>
  nodes.flatMap((n) => (n.hidden ? [] : [n, ...textsOf(n.children)]))

const REJECT = /^(reject all|rechazar todo|rechazar todas|alle ablehnen|tout refuser)$/i
const PLAY = /^(play|reproducir)( \(k\))?$/i
// "Ad" is a label only when it stands alone (or before a dot): a title that starts with it ("Ad Astra") is a video.
const SPONSORED = /^(sponsored|patrocinado|anuncio)( |$|·|•)|^ad\s*([·•]|$)/i
const LIVE = /^(live|en vivo)$|\b(watching|viendo)\b/i

/** The first visible button whose name passes `ok`; the id is the page's own node id the engine presses. */
const firstButton = (nodes: AxNode[], ok: (name: string) => boolean): { id: number } | undefined => {
  const hit = textsOf(nodes).find((n) => n.role === 'button' && n.id !== undefined && ok(n.name.trim()))
  return hit && { id: hit.id as number }
}

/** The consent screen's "reject all" button (Q37), or undefined. Any other interstitial is classified, never answered. */
export const findConsentReject = (nodes: AxNode[]): { id: number } | undefined => firstButton(nodes, (name) => REJECT.test(name))

/** The player's play button, only while it offers play (a playing page offers pause, and Skip ads never matches). */
export const findPlayButton = (nodes: AxNode[]): { id: number } | undefined => firstButton(nodes, (name) => PLAY.test(name))

const videoIdOf = (href: string | undefined): string | undefined => {
  try {
    const url = new URL(href ?? '')
    const id = url.searchParams.get('v') ?? ''
    // The address is rebuilt from the id (BR-16): the page's own query (`pp`, tracking) is dropped; a playlist is not a video.
    return url.origin === YOUTUBE_ORIGIN && url.pathname === '/watch' && !url.searchParams.has('list') && VIDEO_ID.test(id) ? id : undefined
  } catch {
    return undefined
  }
}

/** The first organic video of a results page (Q36): not sponsored, a Short, a playlist, a channel or a live stream. */
export function pickFirstVideo(nodes: AxNode[]): { videoId: string; title: string } | undefined {
  // A result is the nearest list item around its link; ponytail: a page with no list items reads the link alone.
  const search = (list: AxNode[], unit?: AxNode): { videoId: string; title: string } | undefined => {
    for (const n of list) {
      if (n.hidden) continue
      const scope = n.role === 'listitem' ? n : unit
      const videoId = n.role === 'link' && n.name.trim() ? videoIdOf(n.href) : undefined
      if (videoId) {
        const around = textsOf(scope ? [scope] : [n])
        const odd = around.some((x) => (x.role === 'text' || x.role === 'StaticText') && (SPONSORED.test(x.name.trim()) || LIVE.test(x.name.trim())))
        if (!odd && !LIVE.test(n.name)) return { videoId, title: n.name.trim() }
      }
      const found = search(n.children, scope)
      if (found) return found
    }
    return undefined
  }
  return search(nodes)
}

export type YoutubeCannotPlay = 'blocked-site' | 'no-result' | 'unavailable' | 'signin' | 'check' | 'consent' | 'timeout' | 'browser-off' | 'other'
export type WatchPageState = 'playing' | 'paused' | 'unavailable' | 'signin' | 'check' | 'unknown'

const PAUSE = /^(pause|pausa)( \(k\))?$/i
const CHECK = /not a bot|unusual traffic|no eres un robot|tráfico inusual/i
const UNAVAILABLE = /video unavailable|video (isn't|is not) available|private video|video no disponible|no está disponible|vídeo privado|video privado/i
const SIGNIN = /confirm your age|inappropriate for some users|confirmar tu edad|puede ser inapropiado/i
const MAX_TITLE = 200

/** A title read from the page is external data: one line, cut, and unable to close the data frame (BR-5, AC-7.8). */
export const cleanTitle = (text: string): string => neutral(text.replace(/\s+/g, ' ').trim()).slice(0, MAX_TITLE)

/** What the watch page shows (AC-7.5, AC-7.8): the player's own button says playing or paused; a phrase where the player should be says why not. Only text nodes are read for phrases, never a link title. */
export function classifyWatchPage(nodes: AxNode[]): { state: WatchPageState; title?: string } {
  const all = textsOf(nodes)
  const heading = all.find((n) => n.role === 'heading' && n.name.trim())
  const title = heading ? cleanTitle(heading.name) : undefined
  const named = (re: RegExp) => all.some((n) => n.role === 'button' && re.test(n.name.trim()))
  const said = (re: RegExp) => all.some((n) => ['text', 'StaticText', 'heading'].includes(n.role) && re.test(n.name))
  const state: WatchPageState = named(PAUSE)
    ? 'playing'
    : named(PLAY)
      ? 'paused'
      : said(CHECK)
        ? 'check'
        : said(UNAVAILABLE)
          ? 'unavailable'
          : said(SIGNIN)
            ? 'signin'
            : 'unknown'
  return title === undefined ? { state } : { state, title }
}

/** The only origin where a page of this tool may make sound (Q29): https, the exact host, nothing else. */
export function isYoutubeAudioUrl(url: string): boolean {
  try {
    return new URL(url).origin === YOUTUBE_ORIGIN
  } catch {
    return false
  }
}

/** Which page of YouTube an address is, without the tracking parameters the site adds as it plays: the path and the video. */
export function youtubePageKey(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.pathname}?v=${parsed.searchParams.get('v') ?? ''}`
  } catch {
    return ''
  }
}

/** The only pages the flow reads and presses on (AC-7.2, AC-7.4): YouTube itself and its consent screen, both over https. */
export function isYoutubeFlowUrl(url: string): boolean {
  try {
    const origin = new URL(url).origin
    return origin === YOUTUBE_ORIGIN || origin === 'https://consent.youtube.com'
  } catch {
    return false
  }
}
