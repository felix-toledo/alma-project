// What the desktop chat draws of the tools Alma uses (spec 040). Display only: nothing here changes what runs, is stored or reaches the model.
import { generatedImagePath, knowledgeNotePath } from '../cards'
import type { Language } from '../i18n/language'
import type { ToolStatus } from '../types'

export interface ChatSettings {
  showToolActivity: boolean
}

const field = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined)

/** Settings from disk or an older version: anything that is not a boolean is on (AC-1.1, AC-1.3). */
export function sanitizeChatSettings(stored: unknown): ChatSettings {
  const show = field(stored, 'showToolActivity')
  return { showToolActivity: typeof show === 'boolean' ? show : true }
}

/** A change from the settings screen: an invalid value keeps the previous one (AC-1.3). */
export function acceptChatPatch(previous: ChatSettings, patch: unknown): ChatSettings {
  const show = field(patch, 'showToolActivity')
  return { showToolActivity: typeof show === 'boolean' ? show : previous.showToolActivity }
}

/** Whether an approval waits on this tool call: its own, or (delegate_task) one from its subagent, whose id is the call's id (agent.ts `delegate`). Needs no state beyond the approval itself, so it holds even before the subagent run reaches the renderer. */
export function awaitsApproval(block: { id: string; name: string }, approvals: { toolUseId: string; subagentId?: string }[]): boolean {
  return approvals.some((a) => a.toolUseId === block.id || (block.name === 'delegate_task' && a.subagentId === block.id))
}

export type ToolVisibility = 'show' | 'fold'

export interface ToolBlockView {
  id: string
  status: ToolStatus | undefined
  /** Its own approval, or one of its subagent's (delegate_task). */
  hasPendingApproval: boolean
  /** A picture or a saved-note link the card carries for the person. */
  hasPersonOutput: boolean
}

/** Whether the card of a tool call is drawn or folded away. Anything the person must act on, or that went wrong, or cannot be classified, is shown (BR-2, BR-3, Q4). */
export function toolVisibility(block: Omit<ToolBlockView, 'id'>, showToolActivity: boolean): ToolVisibility {
  if (showToolActivity || block.hasPendingApproval) return 'show'
  if (block.status === 'running' || block.status === 'reviewing') return 'fold'
  if (block.status === 'done') return block.hasPersonOutput ? 'show' : 'fold'
  return 'show'
}

export interface ToolSlot {
  /** Draw the ToolCard of this block. */
  card: boolean
  /** The summary line, before the card of the first folded block of the message. */
  summary?: { count: number; live: boolean }
}

/** The blocks of one assistant message, in order, as cards plus at most one summary line (Q3). `expanded` is the person's toggle for the message (AC-2.7). */
export function planToolSlots(blocks: ToolBlockView[], showToolActivity: boolean, expanded: boolean): ToolSlot[] {
  const folded = blocks.filter((b) => toolVisibility(b, showToolActivity) === 'fold')
  const summary = { count: folded.length, live: folded.some((b) => b.status === 'running' || b.status === 'reviewing') }
  return blocks.map((b) => {
    if (toolVisibility(b, showToolActivity) === 'show') return { card: true }
    return b === folded[0] ? { card: expanded, summary } : { card: expanded }
  })
}

/** What the live draft shows for the tool calls the model is still writing: cards as today, or one line (AC-2.5). */
export function draftToolsView(uncommittedTools: number, showToolActivity: boolean): 'cards' | 'line' | 'none' {
  if (uncommittedTools === 0) return 'none'
  return showToolActivity ? 'cards' : 'line'
}

/** Whether the card carries something Alma made for the person: a picture, or the saved-note link (same conditions as ToolCard). */
export function hasPersonOutput(use: { name: string; input: unknown }, result: { content: string; is_error?: boolean } | undefined, language: Language): boolean {
  if (!result || result.is_error) return false
  if (use.name === 'generate_image' || use.name === 'compose_image') return !!generatedImagePath(result.content)
  if (use.name === 'save_knowledge' || use.name === 'remember') return !!knowledgeNotePath(use.name, use.input, result.content, language)
  return false
}
