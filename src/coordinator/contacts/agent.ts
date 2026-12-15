// A trusted contact's turn (spec 043 §3.11): the allow-listed toolset, a fixed system text, the contact's words framed as data.
// The run itself (provider, usage) is injected; this file decides what the run may see and do, and collects what it left.
import { CONTACT_TOOLS } from '../../shared/contacts/allowlist'
import { spotlight } from '../../shared/contacts/spotlight'
import { contactSystemPrompt } from '../prompts/contacts'
import { contactTools } from './tools'
import { readFaq } from './faq'
import type { ToolDefinition } from '../tools/types'
import type { ChatMessage } from '../../shared/types'

export { CONTACT_TOOLS }

export interface ContactTurnInput {
  channel: 'whatsapp' | 'telegram'
  handle: string
  text: string
  ownerName: string
  faqDir: string | null
}

export interface ContactTurnDeps {
  /** One model run with exactly this toolset over `messages` (appended in place); returns the final text. */
  run(args: { messages: ChatMessage[]; toolset: { tools: ToolDefinition[]; system: string } }): Promise<string>
  random(): number
  now(): number
}

export interface ContactTurnResult {
  text: string
  left: string[]
  asked: string[]
}

/** The toolset and system text of one turn, built from nothing but the owner's display name and the FAQ folder. */
export function contactToolset(input: Pick<ContactTurnInput, 'ownerName' | 'faqDir'>, out: { left: string[]; asked: string[] }): { tools: ToolDefinition[]; system: string } {
  return {
    system: contactSystemPrompt(input.ownerName),
    tools: contactTools({ faq: (query) => readFaq(input.faqDir, query), leave: (message) => void out.left.push(message), ask: (summary) => void out.asked.push(summary) })
  }
}

/** `messages` is the contact's own thread, kept across turns. */
export async function runContactTurn(deps: ContactTurnDeps, messages: ChatMessage[], input: ContactTurnInput): Promise<ContactTurnResult> {
  const out = { left: [] as string[], asked: [] as string[] }
  const { block } = spotlight(input.text, deps.random, { who: input.handle, channel: input.channel })
  messages.push({ role: 'user', content: [{ type: 'text', text: block }], ts: deps.now() })
  const text = await deps.run({ messages, toolset: contactToolset(input, out) })
  return { text, ...out }
}
