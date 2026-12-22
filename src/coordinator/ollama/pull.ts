// One model download through the server's own pull call (spec 061 AC-3.2, AC-3.3). The stream is folded by the pure rules in
// `shared/ollama/progress.ts`; this file only reads the socket and reports. It never throws: every outcome is an event.
import { ollamaOrigin } from '../../shared/ollama/constants'
import { CURATED_MODELS } from '../../shared/ollama/models'
import { classifyPullError, foldPull, type PullEvent, type PullFailure, type PullState, pullDiskViolation, pullFraction, splitNdjson } from '../../shared/ollama/progress'
import { shouldEmitProgress, type ProgressMark } from '../../shared/ollama/throttle'
import { diskShortfall, modelDiskNeed } from '../../shared/ollama/requirements'

export interface PullIo {
  fetch: typeof fetch
  touch(): void
  freeBytes(): number
  now(): number
  emit(event: PullEvent | null): void
  /** The text of a failure, already translated. */
  message(failure: PullFailure, params: { need?: string; free?: string; detail?: string }): string
  controller: AbortController
  /** Why the pull was stopped from outside, if it was. */
  stopped: { reason: 'cancel' | 'died' | 'disk' | null }
}

const gb = (bytes: number): string => (bytes / 1e9).toFixed(1)

export async function runPull(io: PullIo, model: string): Promise<void> {
  let step = ''
  const fail = (failure: PullFailure, params: { need?: string; free?: string; detail?: string } = {}): void =>
    io.emit({ model, step, fraction: null, failure, message: io.message(failure, params) })
  const noDisk = (need: number, free: number): void => fail('noDisk', { need: gb(need), free: gb(free) })

  // A curated model carries its size, so its check is up front; a typed name is checked on the first layer totals (D7).
  const curated = CURATED_MODELS.find((m) => m.name === model)
  if (curated) {
    const short = diskShortfall(modelDiskNeed(curated.approxBytes), io.freeBytes())
    if (short) return noDisk(short.needBytes, short.freeBytes)
  }

  let state: PullState = { step: '', totals: {}, done: {} }
  let success = false
  try {
    io.touch()
    const response = await io.fetch(`${ollamaOrigin()}/api/pull`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true }), signal: io.controller.signal })
    if (!response.ok || !response.body) return fail('other', { detail: String(response.status) })
    const decoder = new TextDecoder()
    let rest = ''
    let lastMark: ProgressMark | null = null
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      io.touch()
      const { lines, rest: next } = splitNdjson(rest, decoder.decode(chunk, { stream: true }))
      rest = next
      for (const line of lines) {
        state = foldPull(state, line)
        step = state.step
        if (state.error) return fail(classifyPullError(state.error), { detail: state.error })
        if (state.step === 'success') success = true
        const fraction = pullFraction(state)
        const mark = { at: io.now(), value: fraction, step }
        // progress and the disk check both ride the throttle: neither needs to run per chunk
        if (!shouldEmitProgress(lastMark, mark)) continue
        lastMark = mark
        io.emit({ model, step, fraction })
        if (!curated) {
          const seen = Object.values(state.totals).reduce((a, b) => a + b, 0)
          const violation = pullDiskViolation({ totalsSeen: seen, freeBytes: io.freeBytes() })
          if (violation) {
            io.stopped.reason = 'disk'
            io.controller.abort()
            return noDisk(violation.needBytes, violation.freeBytes)
          }
        }
      }
    }
    if (success) return io.emit(null)
    fail('other', { detail: step })
  } catch (error) {
    if (io.stopped.reason === 'cancel') return fail('cancelled')
    if (io.stopped.reason === 'died') return fail('serverStopped')
    if (io.stopped.reason === 'disk') return
    // the connection ended on its own: the server went away
    fail(error instanceof TypeError ? 'serverStopped' : classifyPullError(String(error)), { detail: String(error) })
  }
}
