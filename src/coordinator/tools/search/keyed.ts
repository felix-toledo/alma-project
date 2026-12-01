import { failureKind } from '../../../shared/search/rules'
import type { Language } from '../../../shared/i18n/language'
import type { SearchResult, StepResult } from './types'

interface Options {
  max: number
  language: Language
  signal: AbortSignal
  timeoutMs: number
}

/**
 * One keyed request: statuses and errors become a `FailureKind`; nothing from the response body or the key reaches a failure (BR-2).
 * A cancelled run rethrows the abort so the chain stops (AC-2.6).
 */
export async function runKeyed(
  request: { url: string; init: RequestInit },
  options: Options,
  parse: (json: unknown, max: number) => SearchResult[]
): Promise<StepResult> {
  let response: Response
  try {
    response = await fetch(request.url, { ...request.init, redirect: 'error', signal: AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs)]) })
  } catch (error) {
    if (options.signal.aborted) throw error
    return { kind: 'failed', failure: failureKind({ threw: (error as Error).name === 'TimeoutError' ? 'timeout' : 'network' }) }
  }
  if (!response.ok) return { kind: 'failed', failure: failureKind({ status: response.status }), status: response.status }
  try {
    const results = parse(await response.json(), options.max)
    return results.length ? { kind: 'results', results } : { kind: 'empty' }
  } catch (error) {
    if (options.signal.aborted) throw error
    // A body that cuts off or fails to parse is as malformed as a missing array.
    return { kind: 'failed', failure: failureKind({ malformed: true }), status: response.status }
  }
}
