// The three tools of a contact's run (spec 043 §3.11). Closures over one turn's ports: no import of any send, write, mail, web,
// house or MCP module, so a contact turn cannot reach them even by mistake.
import * as z from 'zod/v4'
import { CONTACT_LIMITS, type ContactToolName } from '../../shared/contacts/allowlist'
import type { ToolDefinition } from '../tools/types'

export interface ContactToolPorts {
  faq(query: string): string
  leave(message: string): void
  ask(summary: string): void
}

const text = (max: number) => z.string().trim().min(1).max(max * 4)
const cut = (value: string, max: number): string => value.slice(0, max)

export function contactTools(ports: ContactToolPorts): ToolDefinition[] {
  const faq: ToolDefinition<{ question: string }> = {
    name: 'contact_faq' satisfies ContactToolName,
    description: 'Look up the answers the owner prepared. Pass the question in a few words.',
    risk: 'read',
    standalone: true,
    schema: z.object({ question: text(200) }),
    run: async ({ question }) => ports.faq(cut(question, 200))
  }
  const leave: ToolDefinition<{ message: string }> = {
    name: 'contact_leave_message' satisfies ContactToolName,
    description: 'Leave a message for the owner. Use it when you cannot answer and the person wants the owner to know something.',
    risk: 'memory',
    standalone: true,
    schema: z.object({ message: text(CONTACT_LIMITS.messageMax) }),
    run: async ({ message }) => {
      ports.leave(cut(message, CONTACT_LIMITS.messageMax))
      return 'Message left for the owner.'
    }
  }
  const ask: ToolDefinition<{ summary: string }> = {
    name: 'contact_ask_owner' satisfies ContactToolName,
    description: 'Ask the owner to do something you cannot do. Write one short sentence saying what is requested. The owner decides; nothing happens until then.',
    risk: 'memory',
    standalone: true,
    schema: z.object({ summary: text(CONTACT_LIMITS.summaryMax) }),
    run: async ({ summary }) => {
      ports.ask(cut(summary, CONTACT_LIMITS.summaryMax))
      return 'The request was passed to the owner. Tell the person it was passed on; do not promise anything.'
    }
  }
  return [faq, leave, ask] as ToolDefinition[]
}
