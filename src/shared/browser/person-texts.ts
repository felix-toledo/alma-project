// What the person themself wrote in a conversation, for the entry exception (spec 036 AC-4.9 a). Pure.
import { ATTACHMENTS_HEADING } from '../attach/compose'
import { splitMessage } from '../attachments'
import type { ChatMessage } from '../types'

/** The text blocks of the person's own messages: never a tool result, an automatic notice, an assistant line or an attachment's content. */
export function personTextsOf(messages: readonly ChatMessage[]): string[] {
  return messages
    .filter((message) => message.role === 'user' && !message.automatic)
    .flatMap((message) => message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])))
    .map((text) => {
      const typed = splitMessage(text).text
      const at = typed.indexOf(ATTACHMENTS_HEADING)
      return at === -1 ? typed : typed.slice(0, at)
    })
    .filter(Boolean)
}
