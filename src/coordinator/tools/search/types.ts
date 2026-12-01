import type { FailureKind, KeyedProvider, StepId } from '../../../shared/search/rules'
import type { SearchState } from './state'
import type { Language } from '../../../shared/i18n/language'

export interface SearchResult {
  title: string
  url: string
  snippet: string
}

export type StepResult =
  /** `usd` is what a paid step charged (native search); keyed and keyless steps leave it out. */
  | { kind: 'results'; results: SearchResult[]; usd?: number }
  /** An honest empty answer; `usd` is what a billed paid step charged anyway. */
  | { kind: 'empty'; usd?: number }
  | { kind: 'failed'; failure: FailureKind; status?: number; usd?: number }

export interface Step {
  id: StepId
  /** The key this step was built with, kept in memory so the chain can tell a replaced key from a rejected one. Keyless steps have none. */
  key?: string
  /** 'Tavily', 'DuckDuckGo'...: shown in the provider line and in failure causes. */
  brand: string
  /** True only for the native steps (the monthly cap and spend apply). */
  paid: boolean
  /** True for keyed and native steps (AC-2.3); false for the keyless engines, whose own loop lets the next one try (AC-2.8). */
  emptyEndsChain: boolean
  run(query: string, options: { max: number; language: Language; signal: AbortSignal; timeoutMs: number }): Promise<StepResult>
}

/** `ToolContext.search`: optional, so tests and old callers pass none and the chain just runs every step (AC-2.8). */
export interface SearchHost {
  state: SearchState
  spend: { read(month: string): number; add(month: string, usd: number): void }
  /** The desktop notice, once per transition to rejected (AC-2.5). */
  keyRejected(provider: KeyedProvider): void
}

export type ChainOutcome =
  | { kind: 'results'; step: Step; results: SearchResult[]; paidUsd: number; capSkipped: boolean }
  | { kind: 'empty' }
  | { kind: 'allFailed'; tried: { brand: string; cause: string }[]; keyStored: boolean }
