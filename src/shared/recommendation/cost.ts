// The money checks of spec 057, always before a model call. Same nano-dollar compare as the dream, so an exact landing is allowed.
import { wouldCross } from '../dream/model'

/** AC-6.7: which Do cap the next call would cross (the task's is named first), or null. */
export function doCallWouldCross(task: { spent: number; next: number; cap: number }, day: { spent: number; next: number; cap: number }): 'task' | 'day' | null {
  // An estimate that is not a number is not a reason to spend (fail closed).
  if (![task.spent, task.next, task.cap].every(Number.isFinite)) return 'task'
  if (![day.spent, day.next, day.cap].every(Number.isFinite)) return 'day'
  if (wouldCross(task.spent, task.next, 0, task.cap)) return 'task'
  if (wouldCross(day.spent, day.next, 0, day.cap)) return 'day'
  return null
}

/** AC-2.6: the shared day cap, and after a dream the night's cap too. */
export function generationCallWouldCross(input: { spentToday: number; capUsd: number; next: number; night?: { spent: number; cap: number } }): boolean {
  if (![input.spentToday, input.capUsd, input.next, input.night?.spent ?? 0, input.night?.cap ?? 0].every(Number.isFinite)) return true
  return wouldCross(input.spentToday, input.next, 0, input.capUsd) || (input.night !== undefined && wouldCross(input.night.spent, input.next, 0, input.night.cap))
}
