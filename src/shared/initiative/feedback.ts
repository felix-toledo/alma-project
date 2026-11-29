// What the person's answers do (spec 035 AC-4.2 to AC-4.6): category silencing and "stop on silence".

export type Answer = 'useful' | 'notNow' | 'never'
export interface CategoryRecord {
  notNowStreak: number
  silenced: boolean
}
/** Per channel (AC-4.6). */
export interface ChannelRun {
  unanswered: number
  paused: boolean
}

/** Owner, K=2 (BR-1). */
export const NOT_NOW_STREAK = 2
/** Q14. */
export const UNANSWERED_PAUSE = 5

export function applyAnswer(record: CategoryRecord, answer: Answer): CategoryRecord {
  // Only re-enabling lifts a silence: no answer does.
  if (answer === 'never') return { ...record, silenced: true }
  // "Useful" is recorded and only breaks a streak of "not now" (AC-4.2, AC-4.3).
  if (answer === 'useful') return { ...record, notNowStreak: 0 }
  const notNowStreak = record.notNowStreak + 1
  return { notNowStreak, silenced: record.silenced || notNowStreak >= NOT_NOW_STREAK }
}

export function reenable(_record: CategoryRecord): CategoryRecord {
  return { notNowStreak: 0, silenced: false }
}

export function noteDelivered(run: ChannelRun): ChannelRun {
  const unanswered = run.unanswered + 1
  return { unanswered, paused: run.paused || unanswered >= UNANSWERED_PAUSE }
}

/** An answer, an opening, or the person writing to Alma (plan §10 G6). */
export function noteEngaged(_run: ChannelRun): ChannelRun {
  return { unanswered: 0, paused: false }
}
