import { REST_MS, restFor, type FailureKind, type StepId } from '../../../shared/search/rules'

/**
 * Which steps are resting (spec 044 Q12, Q15). A rejected key rests until it is replaced; quota, server and block failures rest 30 minutes.
 * The rejected key string lives in memory only and is compared on each search, so replacing the key retries it at once.
 */
export class SearchState {
  private readonly rejected = new Map<StepId, string>()
  private readonly until = new Map<StepId, number>()

  constructor(private readonly now: () => number = Date.now) {}

  resting(id: StepId, key: string): boolean {
    return this.rejected.get(id) === key || (this.until.get(id) ?? 0) > this.now()
  }

  mark(id: StepId, key: string, kind: FailureKind): 'rejected-now' | 'rested' | 'none' {
    const rest = restFor(kind)
    if (rest === 'until-replaced') {
      if (this.rejected.get(id) === key) return 'none'
      this.rejected.set(id, key)
      return 'rejected-now'
    }
    if (rest === 'cooldown') {
      this.until.set(id, this.now() + REST_MS)
      return 'rested'
    }
    return 'none'
  }

  clear(id: StepId): void {
    this.rejected.delete(id)
    this.until.delete(id)
  }

  reset(): void {
    this.rejected.clear()
    this.until.clear()
  }
}
