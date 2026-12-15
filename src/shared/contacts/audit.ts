// The audit identifier of an external sender (spec 043 AC-7.1): a salted digest, never the number, the id or the name.
import { sha256Hex } from './hash'
import type { SpaceKey } from './space'

export function senderKey(salt: string, space: SpaceKey, handle: string): string {
  return sha256Hex(`${salt}|${space}|${handle}`).slice(0, 12)
}

/** What an external turn's audit entry may hold: ids and counts only. */
export interface ContactAuditDetail {
  channel: 'whatsapp' | 'telegram'
  space: SpaceKey
  tier: 'contact' | 'unknown' | 'blocked'
  sender: string
  requested?: number
  ran?: number
  outcome: string
}
