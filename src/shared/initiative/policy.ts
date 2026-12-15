// The one place that decides whether a candidate may interrupt now, on which channel (spec 035 AC-3.x, BR-7). Pure: plain values in, a verdict out.
import { type Candidate, isDuplicate } from './candidate'
import { type FocusState, inQuietHours } from './quiet'
import { INITIATIVE_CHANNELS, type InitiativeChannel, type InitiativeSettings } from './settings'

export type Reason = 'off' | 'source-off' | 'channel-off' | 'silenced' | 'duplicate' | 'quiet' | 'budget' | 'busy' | 'paused' | 'expired' | 'over-allowance'
export type ChannelVerdict = 'now' | 'defer' | { skip: Reason }
export type Verdict =
  | { outcome: 'deliver'; channels: Record<InitiativeChannel, ChannelVerdict> }
  // Into the next greeting (Q3).
  | { outcome: 'fold'; reason: Reason }
  | { outcome: 'drop'; reason: Reason }

export interface PolicyInput {
  candidate: Candidate
  now: Date
  settings: InitiativeSettings
  focus: FocusState
  /** `away`: locked or idle over 10 minutes (Q10); false when unknown. */
  desktop: { busy: boolean; away: boolean }
  /** Availability of a channel, not a setting. */
  phoneAvailable: boolean
  /** WhatsApp is online (the owner's self chat is reachable). Absent reads as not available. */
  whatsappAvailable?: boolean
  telegramBound: boolean
  /** Pushes counted today; kind `initiative` only. */
  counts: Record<InitiativeChannel, number>
  /** The pool of AC-9.4. */
  allowance: { used: number; limit: number }
  sent: readonly { source: string; itemKey: string; day: string; answer?: 'useful' | 'notNow' | 'never' }[]
  silenced: ReadonlySet<string>
  pausedChannels: ReadonlySet<InitiativeChannel>
}

/** The kinds that use the day's allowance pool (AC-9.4 of 035, and 043 AC-9.4 for the contacts source). */
export const inAllowancePool = (kind: Candidate['kind']): boolean => kind === 'notable' || kind === 'contact'

const drop = (reason: Reason): Verdict => ({ outcome: 'drop', reason })

export function decideDelivery(input: PolicyInput): Verdict {
  const { candidate, now, settings } = input
  if (!settings.enabled) return drop('off')
  // The dream and follow-ups have no source switch of their own.
  if (candidate.source in settings.sources && !settings.sources[candidate.source as keyof InitiativeSettings['sources']]) return drop('source-off')
  if (candidate.expiresAt !== undefined && now.getTime() > candidate.expiresAt) return drop('expired')
  // Manual rules beat everything the model scored (AC-3.6).
  if (input.silenced.has(candidate.category)) return drop('silenced')
  if (isDuplicate(input.sent, candidate.source, candidate.itemKey, now)) return drop('duplicate')

  const available: Record<InitiativeChannel, boolean> = { desktop: true, telegram: input.telegramBound, phone: input.phoneAvailable, whatsapp: input.whatsappAvailable ?? false }
  const skip = (channel: InitiativeChannel): Reason | null => {
    if (!settings.channels[channel] || !available[channel]) return 'channel-off'
    return input.pausedChannels.has(channel) ? 'paused' : null
  }
  const live = INITIATIVE_CHANNELS.filter((channel) => skip(channel) === null)
  if (live.length === 0) return drop(INITIATIVE_CHANNELS.map(skip).find((reason) => reason === 'paused') ?? 'channel-off')

  const { kind } = candidate
  // The pool of AC-9.4, not the budget: what exceeds it is folded into the next greeting.
  if (inAllowancePool(kind) && input.allowance.used >= input.allowance.limit) return { outcome: 'fold', reason: 'over-allowance' }

  // An urgent follow-up result gets through quiet hours (AC-8.15); nothing else does.
  const urgentResult = candidate.urgent === true && (kind === 'followup-result' || kind === 'approval-expired')
  const quiet = !urgentResult && inQuietHours(now, settings.quietHours, input.focus)
  // At night only a notable message, only on Telegram, only when the person allowed it (AC-9.3).
  const nightTelegram = quiet && kind === 'notable' && settings.notableAtNight && skip('telegram') === null
  if (quiet && !nightTelegram) return { outcome: 'fold', reason: 'quiet' }

  const channels = {} as Record<InitiativeChannel, ChannelVerdict>
  for (const channel of INITIATIVE_CHANNELS) {
    const why = skip(channel)
    // Only kind `initiative` spends the per-channel budget (AC-3.3).
    const spent = kind === 'initiative' && input.counts[channel] >= settings.budgetPerChannel
    // Busy or away holds back the desktop only (AC-3.4). `desktopAlreadyNotified` is for the desktop strategy: the conversation line is still written (plan §12 O-9).
    const wait = channel === 'desktop' && (input.desktop.busy || input.desktop.away)
    channels[channel] = why ? { skip: why } : nightTelegram && channel !== 'telegram' ? { skip: 'quiet' } : spent ? { skip: 'budget' } : wait ? 'defer' : 'now'
  }
  if (!Object.values(channels).some((verdict) => typeof verdict === 'string')) return { outcome: 'fold', reason: 'budget' }
  return { outcome: 'deliver', channels }
}

/** Q10: busy = a run of the person in progress, or composer input in the last 2 minutes. */
export const TYPING_BUSY_MS = 120_000

export function isDesktopBusy(input: { runActive: boolean; lastTypingAt?: number; now: number }): boolean {
  return input.runActive || (input.lastTypingAt !== undefined && input.now - input.lastTypingAt < TYPING_BUSY_MS)
}

/** The composer tells the coordinator it is being typed in at most this often (plan §9 item 6): the 2 minutes of `TYPING_BUSY_MS` are renewed, no text is sent. */
export const TYPING_SIGNAL_MS = 15_000

export function shouldSendTyping(lastSentAt: number | undefined, now: number): boolean {
  return lastSentAt === undefined || now - lastSentAt >= TYPING_SIGNAL_MS
}
