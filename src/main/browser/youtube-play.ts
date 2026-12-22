// Spec 046 group 7: the fixed flow that plays the first YouTube result in Alma's own browser. Main runs it on the engine's own
// methods (the port), never through the model-facing `browser_*` tools (Q35). The model supplies only the search words; every
// address is built here from fixed forms and checked again before the browser loads it (BR-12, BR-16). Pure over its port.
import * as z from 'zod/v4'
import type { AuditEvent } from '../../shared/audit'
import type { BrowserRun } from '../../shared/browser/host'
import type { AxNode } from '../../shared/browser/outline'
import { isYoutubeSearchUrl, YOUTUBE_ORIGIN, YoutubeQuerySchema, youtubeSearchUrl } from '../../shared/youtube'
import { classifyWatchPage, cleanTitle, findConsentReject, findPlayButton, isYoutubeAudioUrl, isYoutubeFlowUrl, isYoutubeWatchUrl, pickFirstVideo, type YoutubeCannotPlay, youtubeWatchUrl } from '../../shared/youtube-play'

export type FlowOpen = { ok: true } | { ok: false; reason: YoutubeCannotPlay }
export type PlayResult = { ok: true; playing: boolean; title?: string } | { ok: false; reason: YoutubeCannotPlay }

/** What the flow needs of the browser: the engine's own steps, with the browser's request filter, site rules and limits applied inside. */
export interface BrowserFlowPort {
  open(url: string): Promise<FlowOpen>
  /** The settled accessibility tree of the page shown and its address, or undefined when there is no page. */
  read(): Promise<{ tree: AxNode[]; url: string } | undefined>
  /** One click on a node of the page's own tree; false when it could not be pressed. */
  press(nodeId: number): Promise<boolean>
  /** Turns the sound on for this page (AC-7.3). */
  unmute(): Promise<void>
  /** Called once when the flow is over: drops what the port hooked on the run's signal. */
  release?(): void
}

export interface PlayDeps {
  port: BrowserFlowPort
  audit(event: AuditEvent): void
  signal: AbortSignal
}

const YOUTUBE_HOST = new URL(YOUTUBE_ORIGIN).host
const OTHER: PlayResult = { ok: false, reason: 'other' }

/** The only two addresses the flow may load (AC-7.2): anything else is refused here, whatever called. */
export async function openChecked(port: BrowserFlowPort, url: string): Promise<FlowOpen> {
  if (!isYoutubeSearchUrl(url) && !isYoutubeWatchUrl(url)) return { ok: false, reason: 'other' }
  return port.open(url)
}

const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** The page's tree; a consent screen is answered once with "Reject all" and nothing else is ever pressed on it (Q37). */
async function readAnswering(deps: PlayDeps): Promise<{ tree: AxNode[]; url: string } | PlayResult> {
  const { port, signal } = deps
  let seen = await port.read()
  // A page that ended on another host is neither read for a button nor pressed (AC-7.2, AC-7.4).
  if (!seen || signal.aborted || !isYoutubeFlowUrl(seen.url)) return OTHER
  const reject = findConsentReject(seen.tree)
  if (!reject) return seen
  if (!(await port.press(reject.id)) || signal.aborted) return { ok: false, reason: 'consent' }
  seen = await port.read()
  if (!seen || signal.aborted || !isYoutubeFlowUrl(seen.url)) return OTHER
  return findConsentReject(seen.tree) ? { ok: false, reason: 'consent' } : seen
}

const failed = (value: { tree: AxNode[]; url: string } | PlayResult): value is PlayResult => 'ok' in value

async function flow(query: string, deps: PlayDeps): Promise<PlayResult> {
  const { port, signal } = deps
  const words = YoutubeQuerySchema.safeParse(query)
  if (!words.success || signal.aborted) return OTHER
  const searched = await openChecked(port, youtubeSearchUrl(words.data))
  if (!searched.ok || signal.aborted) return searched.ok ? OTHER : searched
  const results = await readAnswering(deps)
  if (failed(results)) return results
  const pick = pickFirstVideo(results.tree)
  if (!pick) {
    const state = classifyWatchPage(results.tree).state
    if (state === 'check' || state === 'signin') return { ok: false, reason: state }
    return { ok: false, reason: hostOf(results.url) === 'consent.youtube.com' ? 'consent' : 'no-result' }
  }
  const watched = await openChecked(port, youtubeWatchUrl(pick.videoId))
  if (!watched.ok || signal.aborted) return watched.ok ? OTHER : watched
  const page = await readAnswering(deps)
  if (failed(page)) return page
  let state = classifyWatchPage(page.tree)
  if (state.state === 'unavailable' || state.state === 'signin' || state.state === 'check') return { ok: false, reason: state.state }
  if (!isYoutubeAudioUrl(page.url)) return OTHER
  await port.unmute()
  if (signal.aborted) return OTHER
  if (state.state !== 'playing') {
    const play = findPlayButton(page.tree)
    if (play && (await port.press(play.id)) && !signal.aborted) {
      const after = await port.read()
      if (after) state = classifyWatchPage(after.tree)
    }
  }
  const title = state.title ?? cleanTitle(pick.title)
  return { ok: true, playing: state.state === 'playing', ...(title ? { title } : {}) }
}

/** Runs the flow and writes its one audit line: the host and the outcome, never the words, the title or an address (AC-7.7). */
export async function playOnYoutube(query: string, deps: PlayDeps): Promise<PlayResult> {
  const result = await flow(query, deps).catch((): PlayResult => OTHER)
  deps.audit({ action: 'youtube.play', actor: 'agent', target: YOUTUBE_HOST, outcome: result.ok ? 'ok' : result.reason === 'blocked-site' ? 'denied' : 'error' })
  return result
}

const PlayRequest = z.object({
  query: YoutubeQuerySchema,
  run: z.object({ threadId: z.string(), kind: z.literal('attended'), origin: z.enum(['desktop', 'telegram', 'whatsapp', 'voice', 'remote']), do: z.boolean().optional() }).strict()
})

/** The host side of `youtube.play`: the request is validated again, then the flow runs on the browser of that run. */
export async function playYoutubeHost(request: unknown, deps: { flow(run: BrowserRun): BrowserFlowPort; audit(event: AuditEvent): void; signal: AbortSignal }): Promise<{ ok: boolean; message: string }> {
  const parsed = PlayRequest.safeParse(request)
  // The tool is not offered to an unattended run (Q31); main refuses one all the same.
  const port = parsed.success ? deps.flow(parsed.data.run) : undefined
  const result = parsed.success && port ? await playOnYoutube(parsed.data.query, { port, audit: deps.audit, signal: deps.signal }).finally(() => port.release?.()) : OTHER
  if (!parsed.success) deps.audit({ action: 'youtube.play', actor: 'agent', target: YOUTUBE_HOST, outcome: 'denied' })
  return { ok: result.ok, message: JSON.stringify(result) }
}
