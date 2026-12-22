export interface ProgressMark { at: number; value: number | null; step: string }

const MIN_MS = 250
const MIN_DELTA = 0.01

// A download reports every chunk; the window needs a few updates a second at most
export function shouldEmitProgress(previous: ProgressMark | null, next: ProgressMark): boolean {
  if (!previous || previous.step !== next.step || previous.value === null || next.value === null) return true
  return next.at - previous.at >= MIN_MS || Math.abs(next.value - previous.value) >= MIN_DELTA
}
