import { OLLAMA_CONTEXT_NOTICE_PERCENT, OLLAMA_CONTEXT_TOKENS } from './constants'
import { tierFor } from './models'

// The tier value by memory, capped by what the model itself supports (BR-16)
export function contextTokensFor(ramBytes: number, modelMaxContext?: number): { tokens: number; tooSmall: boolean } {
  const tier = OLLAMA_CONTEXT_TOKENS[tierFor(ramBytes)]
  const tokens = modelMaxContext !== undefined && modelMaxContext > 0 ? Math.min(tier, modelMaxContext) : tier
  return { tokens, tooSmall: tokens < OLLAMA_CONTEXT_TOKENS.small }
}

export function contextNotice(inputTokens: number, contextTokens: number): boolean {
  return contextTokens > 0 && inputTokens * 100 >= contextTokens * OLLAMA_CONTEXT_NOTICE_PERCENT
}
