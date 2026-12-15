// What the heartbeat reads (spec 035 Q8, AC-2.1) and nothing else: titles and times of recent conversations, never their messages.
import { type MailHeader, type Snapshot } from '../../shared/initiative/heartbeat'
import { coveredFamilies, type ScheduledItem } from '../../shared/initiative/scheduled'

/** Q8: the last 3 days of conversations. */
export const RECENT_THREADS_MS = 3 * 86_400_000

export interface SnapshotSources {
  now(): Date
  reminders(): string[]
  routines(): string[]
  /** One line per approval waiting, the tool's name only. */
  approvals(): string[]
  /** Company tasks waiting on the person. */
  companyTasks(): string[]
  /** The conversations that exist now: a deleted one is not listed. */
  threads(): { title: string; updatedAt: number }[]
  /** The lines of `Recuerdos.md`. */
  memories(): Promise<string[]>
  /** Sender, subject and date of new mail, when the mail source is on (AC-2.7); never a body. */
  mailHeaders?(): MailHeader[]
  /** Every enabled routine and reminder with its next and last run (spec 035 AC-10.4). */
  scheduled?(): ScheduledItem[]
  /** Spec 043 AC-9.5: one line per number with counts only. */
  contacts?(): string[]
  /** Spec 050 AC-5.2: given only when the calendar source is on; the events from now to the end of the next day. */
  calendarEvents?(): Promise<NonNullable<Snapshot['calendar']>>
}

export async function gatherSnapshot(sources: SnapshotSources): Promise<Snapshot> {
  const now = sources.now()
  const since = now.getTime() - RECENT_THREADS_MS
  const scheduled = sources.scheduled?.() ?? []
  // A routine about to fire reads the mail itself: the headers are not offered before it does (AC-10.3).
  const mail = sources.mailHeaders && !coveredFamilies(scheduled, now).has('mail') ? sources.mailHeaders() : undefined
  const calendar = sources.calendarEvents ? await sources.calendarEvents() : undefined
  return {
    reminders: sources.reminders(),
    routines: sources.routines(),
    approvals: sources.approvals(),
    companyTasks: sources.companyTasks(),
    recentThreads: sources
      .threads()
      .filter((thread) => thread.updatedAt >= since)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(({ title, updatedAt }) => ({ title, updatedAt })),
    ...(scheduled.length ? { scheduled } : {}),
    ...(sources.contacts ? { contacts: sources.contacts() } : {}),
    ...(calendar ? { calendar } : {}),
    ...(mail ? { mailHeaders: mail.map(({ from, subject, date, account }) => ({ from, subject, date, ...(account ? { account } : {}) })) } : {}),
    memory: (await sources.memories()).map((line) => `- ${line}`).join('\n')
  }
}
