import type { AuditEvent } from '../../shared/audit'
import { costAt } from '../../shared/company'
import { type EconomyRow, estimateCallUsd, wouldCross } from '../../shared/dream/model'
import type { RoutineRequest } from '../../shared/routines/equivalence'
import { type JudgeResult, judgePrompt, parseJudgeAnswer, type RoutineJudgePort } from '../../shared/routines/judge'
import type { Routine, Settings } from '../../shared/types'
import type { Provider } from '../providers/types'

/** One verdict per candidate id is a short object. */
export const JUDGE_OUTPUT_TOKENS = 1000
export const JUDGE_TIMEOUT_MS = 20_000

export interface RoutineJudgeDeps {
  /** The cheapest keyed economy row, null with no key (AC-2.2). */
  pickRow(): EconomyRow | null
  provider(row: EconomyRow): Pick<Provider, 'streamTurn'>
  settings(): Settings
  spentToday(): number
  recordSpend(usd: number): void
  random(): number
  /** Test seam; defaults to JUDGE_TIMEOUT_MS. */
  timeoutMs?: number
  now(): number
  /** Identifiers, counts and outcomes only (AC-2.8). */
  audit(event: AuditEvent): void
}

export class RoutineJudge implements RoutineJudgePort {
  constructor(private readonly deps: RoutineJudgeDeps) {}

  async judge(request: RoutineRequest, candidates: readonly Routine[], signal: AbortSignal): Promise<JudgeResult> {
    let row: EconomyRow | null = null
    let result: JudgeResult
    try {
      row = this.deps.pickRow()
      result = await this.run(row, request, candidates, signal)
    } catch {
      // A locked keychain or settings that fail to read: the judge is unavailable, never an error for the create tool.
      result = { kind: 'unavailable', reason: 'error' }
    }
    // Ids, counts and outcomes only: no name, task or text ever reaches the trail (AC-2.8).
    this.deps.audit({
      action: 'routine.judge',
      actor: 'system',
      target: 'routine-judge',
      outcome: result.kind === 'verdicts' ? 'ok' : 'error',
      detail: { candidates: candidates.length, ...(row ? { model: row.model } : {}), ...(result.kind === 'unavailable' ? { reason: result.reason } : {}) }
    })
    return result
  }

  private async run(row: EconomyRow | null, request: RoutineRequest, candidates: readonly Routine[], signal: AbortSignal): Promise<JudgeResult> {
    const { deps } = this
    if (!row) return { kind: 'unavailable', reason: 'no-key' }
    const settings = deps.settings()
    // «Solo lectura» stops the model calls the app makes by itself, as for the heartbeat.
    if (settings.approvalMode === 'blocked') return { kind: 'unavailable', reason: 'blocked' }
    const { system, prompt } = judgePrompt(request, candidates, deps.random)
    const estimate = estimateCallUsd(row, system.length + prompt.length, JUDGE_OUTPUT_TOKENS)
    // The call that would cross the shared day cap is not made (AC-2.6).
    if (wouldCross(deps.spentToday(), estimate, 0, settings.initiatives.heartbeatCapUsd)) return { kind: 'unavailable', reason: 'cap' }
    try {
      const turn = await deps.provider(row).streamTurn({
        model: row.model,
        effort: 'low',
        system,
        // The judge is offered no tool (AC-2.2).
        tools: [],
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }], ts: deps.now() }],
        maxOutputTokens: JUDGE_OUTPUT_TOKENS,
        signal: AbortSignal.any([signal, AbortSignal.timeout(deps.timeoutMs ?? JUDGE_TIMEOUT_MS)]),
        onText: () => {},
        onThinking: () => {},
        onToolStart: () => {}
      })
      deps.recordSpend(turn.usage ? costAt(row, { ...turn.usage, outputTokens: Math.min(turn.usage.outputTokens, JUDGE_OUTPUT_TOKENS) }) : estimate)
      // A refusal or a tool call is an invalid answer, whatever text came with it.
      if (turn.stopReason === 'refusal' || turn.content.some((block) => block.type === 'tool_use')) return { kind: 'unavailable', reason: 'invalid' }
      const text = turn.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('')
      const verdicts = parseJudgeAnswer(text, candidates.map((c) => c.id))
      return verdicts ? { kind: 'verdicts', verdicts } : { kind: 'unavailable', reason: 'invalid' }
    } catch (error) {
      // A network-level failure sent nothing worth billing; any other error may have been billed.
      if (error instanceof TypeError && !signal.aborted) return { kind: 'unavailable', reason: 'offline' }
      deps.recordSpend(estimate)
      return { kind: 'unavailable', reason: 'error' }
    }
  }
}
