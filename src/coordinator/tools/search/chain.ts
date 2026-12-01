import { monthKey } from '../../../shared/company'
import type { Language } from '../../../shared/i18n/language'
import { capReached, KEYED_PROVIDERS, stepTimeoutMs, type FailureKind, type KeyedProvider } from '../../../shared/search/rules'
import { NATIVE_SEARCH_USD } from './native'
import type { ChainOutcome, SearchHost, Step, StepResult } from './types'

/** A short cause made of language-neutral tokens, so the list reads the same under either language (plan §3). */
function cause(failure: FailureKind, status: number | undefined): string {
  if (failure === 'blocked' || failure === 'timeout' || failure === 'offline') return failure
  if (failure === 'malformed') return 'bad response'
  return status === undefined ? failure : String(status)
}

const isKeyed = (id: Step['id']): id is KeyedProvider => (KEYED_PROVIDERS as readonly string[]).includes(id)

/** What this session owes the cap on top of the file: calls in flight (reserved) and spend the file could not record. */
const owed = new WeakMap<SearchHost, { month: string; pending: number; unsaved: number }>()

/**
 * Runs the steps in order and stops at the first answer. A failure moves on (BR-5); an empty answer ends the chain when the step says so (AC-2.3).
 * `capUsd` is the monthly cap on paid steps; without a host there is no state, no rests and no spend (tests, old callers).
 */
export async function runChain(
  steps: Step[],
  query: string,
  options: { max: number; language: Language; signal: AbortSignal; capUsd?: number },
  host: SearchHost | undefined
): Promise<ChainOutcome> {
  const tried: { brand: string; cause: string }[] = []
  const month = monthKey()
  const debt = host ? (owed.get(host) ?? { month, pending: 0, unsaved: 0 }) : undefined
  if (host && debt) {
    if (debt.month !== month) Object.assign(debt, { month, unsaved: 0 })
    owed.set(host, debt)
  }
  let emptyAnswered = false
  let capSkipped = false
  let silent = false
  for (const step of steps) {
    options.signal.throwIfAborted()
    if (step.key !== undefined && host?.state.resting(step.id, step.key)) {
      tried.push({ brand: step.brand, cause: 'resting' })
      continue
    }
    if (step.paid && host && options.capUsd !== undefined && capReached(host.spend.read(month) + (debt?.pending ?? 0) + (debt?.unsaved ?? 0), options.capUsd)) {
      capSkipped = true
      tried.push({ brand: step.brand, cause: 'cap' })
      continue
    }
    // Reserve the estimate while the call is in flight so parallel searches see it; settle with the real charge after.
    const reserved = step.paid && debt ? NATIVE_SEARCH_USD : 0
    if (debt) debt.pending += reserved
    let result: StepResult
    try {
      result = await step.run(query, { max: options.max, language: options.language, signal: options.signal, timeoutMs: stepTimeoutMs(silent) })
    } finally {
      if (debt) debt.pending -= reserved
    }
    if (result.usd && host && debt) {
      try {
        host.spend.add(month, result.usd)
      } catch {
        // The charge happened even if the file could not record it: keep it in memory so the cap holds this session.
        debt.unsaved += result.usd
      }
    }
    if (result.kind === 'results') {
      if (step.key !== undefined) host?.state.clear(step.id)
      return { kind: 'results', step, results: result.results, paidUsd: result.usd ?? 0, capSkipped }
    }
    if (result.kind === 'empty') {
      if (step.emptyEndsChain) return { kind: 'empty' }
      emptyAnswered = true
      continue
    }
    silent ||= result.failure === 'timeout' || result.failure === 'offline'
    tried.push({ brand: step.brand, cause: cause(result.failure, result.status) })
    if (step.key !== undefined && host && host.state.mark(step.id, step.key, result.failure) === 'rejected-now' && isKeyed(step.id)) host.keyRejected(step.id)
  }
  return emptyAnswered ? { kind: 'empty' } : { kind: 'allFailed', tried, keyStored: steps.some((s) => isKeyed(s.id)) }
}
