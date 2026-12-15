// Locked or idle over 10 minutes (spec 035 AC-3.4, Q10; owner confirmed plan §12 O-3 on 2026-12-14).

/** What main last saw (idle seconds, lock state) and when it saw it. Held in memory only, never stored. */
export interface DesktopActivity {
  locked: boolean
  idleSec: number
  at: number
}

export const AWAY_IDLE_SEC = 600
/** Main reports every minute; a reading older than three minutes says nothing about now. */
export const STALE_ACTIVITY_MS = 180_000

/** Locked, or idle more than 10 minutes. Unknown, stale or from the future means present (the desktop is not held back for a guess). */
export function awayFromDesktop(activity: DesktopActivity | undefined, now: number): boolean {
  if (!activity || activity.at > now || now - activity.at > STALE_ACTIVITY_MS) return false
  return activity.locked || activity.idleSec > AWAY_IDLE_SEC
}
