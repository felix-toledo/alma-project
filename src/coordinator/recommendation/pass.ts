// One recommendation pass (spec 057 group 2): a fixed pipeline with no tools, like the heartbeat and the dream. Code reads, the model answers JSON,
// code validates it. At most two calls: the second only when the model asked for note bodies (AC-2.10). It returns drafts; admitting them is the service's job.
import type { AuditEvent } from '../../shared/audit'
import { costAt } from '../../shared/company'
import { type EconomyRow, estimateCallUsd } from '../../shared/dream/model'
import { generationCallWouldCross } from '../../shared/recommendation/cost'
import { parsePass, type RecommendationDraft } from '../../shared/recommendation/schema'
import { buildRecommendationInput, chooseNotesToRead, excerptOf, NOTE_EXCERPT_CHARS, type RecommendationInput } from '../../shared/recommendation/snapshot'
import type { Settings } from '../../shared/types'
import { recommendationPrompt, recommendationSecondPrompt, recommendationSystem } from '../prompts/recommendation'
import type { Provider } from '../providers/types'

export const RECOMMENDATION_OUTPUT_TOKENS = 2000

export interface RecommendationPassDeps {
  settings(): Settings
  now(): Date
  /** The economy model, null when no key makes one available (AC-2.6). */
  judge(): { provider: Pick<Provider, 'streamTurn'>; row: EconomyRow } | null
  online(): Promise<boolean>
  /** The day's spend shared with the heartbeat and the follow-up judgments (035 Q21). */
  spentToday(): number
  recordSpend(usd: number): void
  /** The text of a note of the active vault, null when it cannot be read. Only paths code checked reach it. */
  readNote(path: string): Promise<string | null>
  /** Identifiers, counts and outcomes only. */
  audit(event: AuditEvent): void
}

export type RecommendationPassOutcome = { kind: 'blocked'; by: 'no-key' | 'offline' | 'read-only' | 'cap' } | { kind: 'done'; drafts: RecommendationDraft[]; spentUsd: number }

export async function recommendationPass(deps: RecommendationPassDeps, input: RecommendationInput, signal: AbortSignal, night?: { spent: number; cap: number }): Promise<RecommendationPassOutcome> {
  const outcome = await pass(deps, input, signal, night)
  deps.audit({
    action: 'recommendation.pass',
    actor: 'system',
    target: input.origin,
    outcome: 'ok',
    detail: { outcome: outcome.kind, ...(outcome.kind === 'blocked' ? { by: outcome.by } : { drafts: outcome.drafts.length }) }
  })
  return outcome
}

async function pass(deps: RecommendationPassDeps, input: RecommendationInput, signal: AbortSignal, night?: { spent: number; cap: number }): Promise<RecommendationPassOutcome> {
  const settings = deps.settings()
  const judge = deps.judge()
  if (!judge) return { kind: 'blocked', by: 'no-key' }
  // «Solo lectura» stops the model calls of every engine (AC-2.8).
  if (settings.approvalMode === 'blocked') return { kind: 'blocked', by: 'read-only' }
  if (!(await deps.online())) return { kind: 'blocked', by: 'offline' }
  const now = deps.now()
  const system = recommendationSystem(settings.language)
  const snapshot = buildRecommendationInput(input)
  const cap = settings.initiatives.heartbeatCapUsd
  const estimateOf = (promptChars: number): number => estimateCallUsd(judge.row, system.length + promptChars, RECOMMENDATION_OUTPUT_TOKENS)
  const crosses = (next: number): boolean => generationCallWouldCross({ spentToday: deps.spentToday(), capUsd: cap, next, night: night ? { spent: night.spent + spent, cap: night.cap } : undefined })
  let spent = 0
  // The one place a call is made: cap check before, spend recorded after (the provider cannot bill past the limit it was sent).
  const call = async (prompt: string): Promise<{ text: string; invalid: boolean } | 'cap'> => {
    const estimate = estimateOf(prompt.length)
    if (crosses(estimate)) return 'cap'
    const turn = await judge.provider.streamTurn({
      model: judge.row.model,
      effort: 'low',
      system,
      // The pass is offered no tool (AC-2.3).
      tools: [],
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }], ts: now.getTime() }],
      maxOutputTokens: RECOMMENDATION_OUTPUT_TOKENS,
      signal,
      onText: () => {},
      onThinking: () => {},
      onToolStart: () => {}
    })
    const usd = turn.usage ? costAt(judge.row, { ...turn.usage, outputTokens: Math.min(turn.usage.outputTokens, RECOMMENDATION_OUTPUT_TOKENS) }) : estimate
    deps.recordSpend(usd)
    spent += usd
    // A refusal or a tool call is invalid output, whatever text came with it.
    const invalid = turn.stopReason === 'refusal' || turn.content.some((block) => block.type === 'tool_use')
    return { text: turn.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join(''), invalid }
  }
  try {
    const first = await call(recommendationPrompt(snapshot, now))
    if (first === 'cap') return { kind: 'blocked', by: 'cap' }
    const parsed = first.invalid ? null : parsePass(first.text, 'first')
    if (!parsed) return { kind: 'done', drafts: [], spentUsd: spent }
    const paths = chooseNotesToRead(input, parsed.readNotes)
    if (paths.length === 0) return { kind: 'done', drafts: parsed.drafts, spentUsd: spent }
    // No note is read for a call that would not be made.
    if (crosses(estimateOf(snapshot.length + paths.length * (NOTE_EXCERPT_CHARS + 100) + 1500))) return { kind: 'done', drafts: parsed.drafts, spentUsd: spent }
    const excerpts: { path: string; text: string }[] = []
    for (const path of paths) {
      const text = await deps.readNote(path)
      if (text !== null) excerpts.push({ path, text: excerptOf(text) })
    }
    if (excerpts.length === 0) return { kind: 'done', drafts: parsed.drafts, spentUsd: spent }
    const second = await call(recommendationSecondPrompt(snapshot, now, excerpts))
    // The cap, or an answer that does not hold, keeps what the first call found.
    const final = second === 'cap' || second.invalid ? null : parsePass(second.text, 'second')
    return { kind: 'done', drafts: final ? final.drafts : parsed.drafts, spentUsd: spent }
  } catch (error) {
    // A network-level error is offline; anything else is an empty pass (the error's text is never kept).
    return error instanceof TypeError && !signal.aborted ? { kind: 'blocked', by: 'offline' } : { kind: 'done', drafts: [], spentUsd: spent }
  }
}
