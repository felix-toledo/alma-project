// Who may write `telegram.ownerUserId` (spec 043 AC-1.5): the coordinator at bind, never the window.
import type { TelegramSettings } from '../types'

const validId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

/** Settings from disk: anything that is not a positive integer id is no id. */
export const sanitizeOwnerUserId = (value: unknown): number | null => (validId(value) ? value : null)

/**
 * The telegram section after a patch. The window keeps what is stored (and unbinding clears it with the chat);
 * the coordinator may set a valid id.
 */
export function guardOwnerUserId(previous: TelegramSettings, next: TelegramSettings, from: 'window' | 'coordinator'): TelegramSettings {
  if (next.chatId === null) return { ...next, ownerUserId: null }
  if (from === 'coordinator' && validId(next.ownerUserId)) return next
  return { ...next, ownerUserId: sanitizeOwnerUserId(previous.ownerUserId) }
}
