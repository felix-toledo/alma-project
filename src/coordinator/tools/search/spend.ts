import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { addSpend, spentThisMonth, type SearchSpend } from '../../../shared/search/rules'

const CORRUPT = { month: '', usd: Infinity } as const

/** What paid native search spent this month, one month at a time, in `<dataDir>/search-spend.json` (spec 044 Q5). A counter: no query, no key. */
export class SearchSpendStore {
  constructor(private readonly file: string) {}

  private load(): SearchSpend | null {
    let text: string
    try {
      text = readFileSync(this.file, 'utf8')
    } catch {
      return null
    }
    try {
      const { month, usd } = (JSON.parse(text) ?? {}) as Partial<SearchSpend>
      return typeof month === 'string' && typeof usd === 'number' && Number.isFinite(usd) && usd >= 0 ? { month, usd } : CORRUPT
    } catch {
      return CORRUPT
    }
  }

  /** A missing file is nothing spent; one that exists but cannot be read fails closed (the cap counts as reached) until it is fixed or deleted. */
  read(month: string): number {
    const state = this.load()
    return state === CORRUPT ? Infinity : spentThisMonth(state, month)
  }

  add(month: string, usd: number): void {
    const state = this.load()
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(addSpend(state === CORRUPT ? null : state, month, usd)))
    renameSync(tmp, this.file)
  }
}
