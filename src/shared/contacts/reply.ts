// What goes out to a contact (spec 043 AC-5.10, AC-6.5, AC-6.8): capped, no tool-call text, no link on the first reply, the robot mark.
import { stripLinks, withMark } from './pacing'

export const REPLY_MAX = 1200

const TOOL_BLOCK = /<\s*(tool_call|tool_use|function_call|invoke|antml:[a-z_]+)\b[\s\S]*?(<\s*\/\s*\1\s*>|$)/gi
const TOOL_LINE = /^\s*(?:\{\s*"(?:name|tool|function)"\s*:.*|contact_(?:faq|leave_message|ask_owner)\s*\(.*)$/gim

export function cleanReply(raw: string): string {
  return raw.replace(TOOL_BLOCK, '').replace(TOOL_LINE, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, REPLY_MAX).trim()
}

/** The text to send, or null when nothing is left to say. */
export function composeReply(raw: string, first: boolean, disclosure: string): string | null {
  const body = cleanReply(raw)
  const text = first ? stripLinks(body) : body
  return text ? withMark(text, first, disclosure) : null
}

/** Telegram replies go out plain: capped, no tool text, no link in the first one, no mark (the bot is plainly a bot). */
export function composeTelegramReply(raw: string, first: boolean): string | null {
  const body = cleanReply(raw)
  return (first ? stripLinks(body) : body) || null
}
