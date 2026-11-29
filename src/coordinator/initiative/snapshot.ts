// What the heartbeat reads (spec 035 Q8, AC-2.1) and nothing else: titles and times of recent conversations, never their messages.
import { type MailHeader, type Snapshot } from '../../shared/initiative/heartbeat'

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
}

export async function gatherSnapshot(sources: SnapshotSources): Promise<Snapshot> {
  const since = sources.now().getTime() - RECENT_THREADS_MS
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
    ...(sources.mailHeaders ? { mailHeaders: sources.mailHeaders().map(({ from, subject, date }) => ({ from, subject, date })) } : {}),
    memory: (await sources.memories()).map((line) => `- ${line}`).join('\n')
  }
}
