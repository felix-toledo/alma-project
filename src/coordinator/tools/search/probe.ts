import type { Language } from '../../../shared/i18n/language'
import { STEP_TIMEOUT_MS, type KeyedProvider } from '../../../shared/search/rules'
import type { SearchTestResult } from '../../../shared/types'
import * as brave from './brave'
import * as exa from './exa'
import type { SearchState } from './state'
import * as tavily from './tavily'

const STEPS = { tavily: tavily.step, exa: exa.step, brave: brave.step }

/**
 * "Probar": one query through the saved key (the renderer never sends a key here), ignoring any rest and then updating it:
 * a pass lifts a rejection, a 401 or 403 records it (spec 044 AC-3.4). The result carries a kind, never the key or a body.
 */
export async function testSearchKey(provider: KeyedProvider, key: string, state: SearchState, language: Language, signal: AbortSignal): Promise<SearchTestResult> {
  const trimmed = key.trim()
  if (!trimmed) return { ok: false }
  const step = STEPS[provider](trimmed)
  const result = await step.run('Alma', { max: 1, language, signal, timeoutMs: STEP_TIMEOUT_MS })
  if (result.kind !== 'failed') {
    state.clear(provider)
    return { ok: true }
  }
  state.mark(provider, trimmed, result.failure)
  return { ok: false, kind: result.failure }
}
