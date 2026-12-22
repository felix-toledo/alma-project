import { OLLAMA_IDLE_STOP_MINUTES } from './constants'

export function isIdle(input: { nowMs: number; lastActivityMs: number; runs: number; pulls: number }): boolean {
  if (input.runs > 0 || input.pulls > 0) return false
  return input.nowMs - input.lastActivityMs >= OLLAMA_IDLE_STOP_MINUTES * 60_000
}
