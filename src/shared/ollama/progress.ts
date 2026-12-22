import { z } from 'zod'
import { diskShortfall, modelDiskNeed } from './requirements'

export const PullLine = z.object({
  status: z.string().optional(),
  digest: z.string().optional(),
  total: z.number().nonnegative().optional(),
  completed: z.number().nonnegative().optional(),
  error: z.string().optional(),
})

export interface PullState { step: string; totals: Record<string, number>; done: Record<string, number>; error?: string }

export function splitNdjson(buffer: string, chunk: string): { lines: unknown[]; rest: string } {
  const parts = (buffer + chunk).split('\n')
  const rest = parts.pop() ?? ''
  const lines: unknown[] = []
  for (const part of parts) {
    if (!part.trim()) continue
    try { lines.push(JSON.parse(part)) } catch { /* a line that is not JSON says nothing */ }
  }
  return { lines, rest }
}

export function foldPull(state: PullState, line: unknown): PullState {
  const parsed = PullLine.safeParse(line)
  if (!parsed.success) return state
  const { status, digest, total, completed, error } = parsed.data
  const next: PullState = { ...state, totals: { ...state.totals }, done: { ...state.done } }
  if (status) next.step = status
  if (error) next.error = error
  if (digest && total !== undefined) next.totals[digest] = total
  if (digest && completed !== undefined) next.done[digest] = completed
  return next
}

// null = indeterminate: no layer has announced a total yet
export function pullFraction(state: PullState): number | null {
  const total = Object.values(state.totals).reduce((a, b) => a + b, 0)
  if (total <= 0) return null
  const done = Object.values(state.done).reduce((a, b) => a + b, 0)
  return Math.min(1, done / total)
}

export type PullFailure = 'offline' | 'notFound' | 'noDisk' | 'serverStopped' | 'cancelled' | 'other'

// Texts are the program's own; anything not recognised stays 'other' and the caller shows the server's text (D7)
export function classifyPullError(message: string): PullFailure {
  if (/no such host|network is unreachable|i\/o timeout|dial tcp.*(lookup|timeout|unreachable)/i.test(message)) return 'offline'
  if (/file does not exist|not found|manifest unknown/i.test(message)) return 'notFound'
  if (/no space left|not enough space|disk is full/i.test(message)) return 'noDisk'
  if (/cancel|abort/i.test(message)) return 'cancelled'
  return 'other'
}

// D7: a typed name has no size up front; the first layer totals are what the server announces
export function pullDiskViolation(input: { totalsSeen: number; freeBytes: number }): { needBytes: number; freeBytes: number } | null {
  if (input.totalsSeen <= 0) return null
  return diskShortfall(modelDiskNeed(input.totalsSeen), input.freeBytes)
}

/** What the window learns of a pull under way; null = none. The same shape the `ollama.pull` event carries. */
export interface PullEvent {
  model: string
  step: string
  fraction: number | null
  failure?: PullFailure
  message?: string
}
