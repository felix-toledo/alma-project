// Who a sender is (spec 043 AC-1.1 to AC-1.3, BR-2). Never from a name: only the account's own JID or LID, or Telegram's numeric ids.
import { channelOf, type SpaceContacts, type SpaceKey } from './space'

export type Tier = 'owner' | 'contact' | 'unknown' | 'blocked' | 'group' | 'ignored'

/** Messages older than this are history being synced, not something to answer (011 BR-3). */
export const STALE_MS = 120_000

export type Inbound =
  | { channel: 'whatsapp'; space: SpaceKey; jid: string; participant?: string; isGroup: boolean; fromSelfAccount: boolean; ageMs: number; markedByAlma: boolean }
  | { channel: 'telegram'; chatType: string; chatId: number; fromId: number }

export interface TierContext {
  settings: SpaceContacts
  ownerChatId: number | null
  ownerUserId: number | null
}

/** The handle a list holds for this sender: digits of the JID on WhatsApp, the numeric id on Telegram. */
export function handleOf(inbound: Inbound): string {
  if (inbound.channel === 'telegram') return String(inbound.fromId)
  return (inbound.participant ?? inbound.jid).split('@')[0].split(':')[0].replace(/\D/g, '')
}

export function classifySender(inbound: Inbound, ctx: TierContext): Tier {
  if (inbound.channel === 'whatsapp') {
    if (inbound.isGroup || inbound.jid.endsWith('@g.us')) return 'group'
    if (inbound.markedByAlma || inbound.ageMs > STALE_MS) return 'ignored'
    if (inbound.fromSelfAccount) return 'owner'
  } else {
    if (inbound.chatType !== 'private') return 'group'
    // An old bind has no user id yet: the chat id alone still holds until it is filled in (AC-1.5).
    if (ctx.ownerChatId !== null && inbound.chatId === ctx.ownerChatId && ((ctx.ownerUserId ?? null) === null || inbound.fromId === ctx.ownerUserId)) return 'owner'
  }
  const handle = handleOf(inbound)
  if (ctx.settings.blocked.includes(handle)) return 'blocked'
  return ctx.settings.contacts.some((c) => c.handle === handle) ? 'contact' : 'unknown'
}

export { channelOf }
