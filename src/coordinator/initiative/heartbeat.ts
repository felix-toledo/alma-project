// One heartbeat pass (spec 035 group 2): a fixed pipeline with no tools, like the dream (033 BR-15). Code reads the snapshot,
// the model answers JSON, code validates it. It returns what it found; delivering is the engine's job.
import type { AuditEvent } from '../../shared/audit'
import { costAt } from '../../shared/company'
import { type EconomyRow, estimateCallUsd, wouldCross } from '../../shared/dream/model'
import { HEARTBEAT_CATEGORIES, NOTABLE_LEVELS } from '../../shared/initiative/candidate'
import { HEARTBEAT_OUTPUT_TOKENS, type HeartbeatCandidate, parseHeartbeat, renderSnapshot, type Snapshot } from '../../shared/initiative/heartbeat'
import { dropScheduled } from '../../shared/initiative/scheduled'
import type { Settings } from '../../shared/types'
import { heartbeatPrompt, heartbeatSystem } from '../prompts/initiative'
import type { Provider } from '../providers/types'

export interface HeartbeatPassDeps {
  settings(): Settings
  now(): Date
  /** The economy model, null when no key makes one available (AC-2.6). */
  judge(): { provider: Pick<Provider, 'streamTurn'>; row: EconomyRow } | null
  online(): Promise<boolean>
  snapshot(): Promise<Snapshot>
  /** The day's spend of the heartbeat and the follow-up judgments together (Q21). */
  spentToday(): number
  recordSpend(usd: number): void
  /** Identifiers, counts and outcomes only. */
  audit(event: AuditEvent): void
  /** Spec 057 (AC-2.1): told what the pass did, after its audit entry, so a recommendation pass may follow. A failure here never reaches the pass. */
  onFinished?(outcome: PassOutcome): void
}

export type PassOutcome = { kind: 'blocked'; by: 'no-key' | 'offline' | 'read-only' | 'cap' } | { kind: 'silent' } | { kind: 'found'; candidates: HeartbeatCandidate[] }

export async function heartbeatPass(deps: HeartbeatPassDeps, signal: AbortSignal): Promise<PassOutcome> {
  const outcome = await pass(deps, signal)
  deps.audit({
    action: 'initiative.heartbeat',
    actor: 'system',
    target: 'heartbeat',
    outcome: 'ok',
    detail: { outcome: outcome.kind, ...(outcome.kind === 'blocked' ? { by: outcome.by } : {}), ...(outcome.kind === 'found' ? { candidates: outcome.candidates.length } : {}) }
  })
  try {
    deps.onFinished?.(outcome)
  } catch {
    // The hook is not the pass: a failure there changes nothing here.
  }
  return outcome
}

async function pass(deps: HeartbeatPassDeps, signal: AbortSignal): Promise<PassOutcome> {
  const settings = deps.settings()
  const judge = deps.judge()
  if (!judge) return { kind: 'blocked', by: 'no-key' }
  // «Solo lectura» stops the model calls of the engine (plan §12 O-4, default).
  if (settings.approvalMode === 'blocked') return { kind: 'blocked', by: 'read-only' }
  if (!(await deps.online())) return { kind: 'blocked', by: 'offline' }
  const now = deps.now()
  const system = heartbeatSystem(settings.language, HEARTBEAT_CATEGORIES, NOTABLE_LEVELS)
  const snapshot = await deps.snapshot()
  const prompt = heartbeatPrompt(renderSnapshot(snapshot), now)
  // The call that would cross the day's cap is not made (AC-1.3).
  if (wouldCross(deps.spentToday(), estimateCallUsd(judge.row, system.length + prompt.length, HEARTBEAT_OUTPUT_TOKENS), 0, settings.initiatives.heartbeatCapUsd)) return { kind: 'blocked', by: 'cap' }
  try {
    const turn = await judge.provider.streamTurn({
      model: judge.row.model,
      effort: 'low',
      system,
      // The pass is offered no tool (Q9, AC-2.3).
      tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }], ts: now.getTime() }],
      maxOutputTokens: HEARTBEAT_OUTPUT_TOKENS,
      signal,
      onText: () => {},
      onThinking: () => {},
      onToolStart: () => {}
    })
    // The provider cannot bill past the limit it was sent.
    deps.recordSpend(turn.usage ? costAt(judge.row, { ...turn.usage, outputTokens: Math.min(turn.usage.outputTokens, HEARTBEAT_OUTPUT_TOKENS) }) : estimateCallUsd(judge.row, system.length + prompt.length, HEARTBEAT_OUTPUT_TOKENS))
    // A refusal or a tool call is invalid output, whatever text came with it.
    if (turn.stopReason === 'refusal' || turn.content.some((block) => block.type === 'tool_use')) return { kind: 'silent' }
    const parsed = parseHeartbeat(turn.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join(''))
    // What a routine or a reminder delivers by itself is never announced, whatever the model says (AC-10.1 to AC-10.3).
    const candidates = parsed && dropScheduled(parsed, snapshot.scheduled ?? [], now)
    return candidates && candidates.length > 0 ? { kind: 'found', candidates } : { kind: 'silent' }
  } catch (error) {
    // A network-level error is offline; anything else is a silent pass (the error's text is never kept).
    return error instanceof TypeError && !signal.aborted ? { kind: 'blocked', by: 'offline' } : { kind: 'silent' }
  }
}
