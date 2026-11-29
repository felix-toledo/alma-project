import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { addSpend, spentThisMonth, type SearchSpend } from '../../../shared/search/rules'

/** What paid native search spent this month, one month at a time, in `<dataDir>/search-spend.json` (spec 044 Q5). A counter: no query, no key. */
export class SearchSpendStore {
  constructor(private readonly file: string) {}

  private load(): SearchSpend | null {
    try {
      const raw: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      const { month, usd } = (raw ?? {}) as Partial<SearchSpend>
      return typeof month === 'string' && typeof usd === 'number' && Number.isFinite(usd) && usd >= 0 ? { month, usd } : null
    } catch {
      // Missing or corrupt: nothing spent that we can prove.
      return null
    }
  }

  read(month: string): number {
    return spentThisMonth(this.load(), month)
  }

  add(month: string, usd: number): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(addSpend(this.load(), month, usd)))
    renameSync(tmp, this.file)
  }
}
