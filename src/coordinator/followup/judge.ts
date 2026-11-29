// The one model call of a check (spec 035 AC-8.5): no tools, bounded in input and output, answered in JSON that is validated afterwards.
import { costAt } from '../../shared/company'
import { type EconomyRow, estimateCallUsd } from '../../shared/dream/model'
import { type Judgment, parseJudgment } from '../../shared/followup/judgment'
import type { FollowupKind } from '../../shared/followup/model'
import { FOLLOWUP_JUDGE_SYSTEM, followupJudgePrompt } from '../prompts/initiative'
import type { Provider } from '../providers/types'

/** Plan §9 item 8: the judgment's input is cut here and its output limited here. */
export const JUDGMENT_INPUT_CHARS = 6000
export const JUDGMENT_OUTPUT_TOKENS = 400

export interface Judge {
  provider: Pick<Provider, 'streamTurn'>
  row: EconomyRow
}

export interface JudgeInput {
  kind: FollowupKind
  request: string
  doneWhen: string
  content: string
}

const promptOf = (input: JudgeInput): string => followupJudgePrompt({ ...input, content: input.content.slice(0, JUDGMENT_INPUT_CHARS) })

/** What the call would cost at most, estimated before it is made (AC-8.10). */
export const estimateJudgment = (row: EconomyRow, input: JudgeInput): number => estimateCallUsd(row, FOLLOWUP_JUDGE_SYSTEM.length + promptOf(input).length, JUDGMENT_OUTPUT_TOKENS)

export async function judgeChange(judge: Judge, input: JudgeInput, signal: AbortSignal, now: number): Promise<{ judgment: Judgment; usd: number }> {
  const prompt = promptOf(input)
  const turn = await judge.provider.streamTurn({
    model: judge.row.model,
    effort: 'low',
    system: FOLLOWUP_JUDGE_SYSTEM,
    // A judgment is offered no tool (BR-13, AC-8.12).
    tools: [],
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }], ts: now }],
    maxOutputTokens: JUDGMENT_OUTPUT_TOKENS,
    signal,
    onText: () => {},
    onThinking: () => {},
    onToolStart: () => {}
  })
  // The provider cannot bill past the limit it was sent.
  const usd = turn.usage ? costAt(judge.row, { ...turn.usage, outputTokens: Math.min(turn.usage.outputTokens, JUDGMENT_OUTPUT_TOKENS) }) : estimateJudgment(judge.row, input)
  // A refusal or a tool call is invalid output: not-yet, whatever text came with it.
  if (turn.stopReason === 'refusal' || turn.content.some((block) => block.type === 'tool_use')) return { judgment: { kind: 'not-yet' }, usd }
  return { judgment: parseJudgment(turn.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('')), usd }
}
