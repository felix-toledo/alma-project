// What the settings card shows about the engine (spec 035 AC-1.4): identifiers, counts and amounts, never text.
import type { EconomyProvider } from '../dream/model'
import type { InitiativeChannel } from './settings'

export interface InitiativeStatusView {
  enabled: boolean
  /** The heartbeat's model (AC-1.4); null when no key makes one available. */
  choice: { provider: EconomyProvider; model: string } | null
  heartbeat: { lastPassAt?: number; silentPasses: number; spentTodayUsd: number; blockedBy?: 'no-key' | 'offline' | 'cap' | 'quiet' | 'read-only' }
  /** The mail source's line (AC-2.7): present only while that source is on. */
  mail?: { lastCheckAt?: number; blockedBy?: 'no-account' | 'login' | 'offline' }
  /** Pushes counted today per channel (kind `initiative` only) and the budget they are held to. */
  counts: Record<InitiativeChannel, number>
  budget: number
  allowance: { used: number; limit: number }
  silenced: string[]
  pausedChannels: InitiativeChannel[]
}
