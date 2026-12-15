// recommendations.json (spec 057 §4): the cards and their 90-day history. It holds the words of cards drawn from mail, notes and conversations (personal data, PRIVACY.md); nothing else of the person's text, and no session data.
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import * as z from 'zod/v4'
import { RECOMMENDATION_KINDS, type RecommendationStoreState } from '../../shared/recommendation/model'
import { pruneHistory } from '../../shared/recommendation/state'

const Kind = z.enum(RECOMMENDATION_KINDS)
const CardSchema = z.strictObject({
  id: z.string(),
  itemKey: z.string(),
  kind: Kind,
  title: z.string(),
  reason: z.string(),
  task: z.string(),
  origin: z.enum(['heartbeat', 'dream']),
  sources: z.array(Kind),
  evidence: z.string().optional(),
  state: z.enum(['recommended', 'running', 'ready', 'done', 'failed', 'stopped', 'capped', 'interrupted', 'dismissed', 'expired']),
  createdAt: z.number(),
  threadId: z.string().optional(),
  resultLine: z.string().optional(),
  waitingApproval: z.boolean().optional(),
  decidedAt: z.number().optional(),
  answeredAs: z.enum(['dismiss', 'notNow', 'never']).optional()
})

const StateSchema = z.object({
  cards: z.array(CardSchema).default([]),
  history: z.array(CardSchema).default([]),
  spend: z.object({ day: z.string(), generationUsd: z.number(), doUsd: z.number() }).nullable().default(null),
  lastSkip: z.enum(['none', 'off', 'no-key', 'offline', 'read-only', 'cap', 'panel-full']).optional()
})

const empty = (): RecommendationStoreState => StateSchema.parse({})

export class RecommendationStore {
  private current: RecommendationStoreState

  constructor(
    private readonly file: string,
    private readonly log: (line: string) => void,
    private readonly now: () => number = Date.now
  ) {
    this.current = this.load()
  }

  get state(): RecommendationStoreState {
    return this.current
  }

  update(change: (state: RecommendationStoreState) => RecommendationStoreState): void {
    const next = change(this.current)
    this.current = { ...next, history: pruneHistory(next.history, this.now()) }
    this.save()
  }

  /** «Borrar mi historial»: the file and a leftover temp or backup file; one that cannot go does not stop the other. */
  clear(): void {
    this.current = empty()
    for (const path of [this.file, `${this.file}.tmp`, `${this.file}.bad`]) {
      try {
        rmSync(path, { force: true })
      } catch (error) {
        this.log(`[recommendation] could not erase a state file: ${(error as NodeJS.ErrnoException).code ?? 'unknown'}`)
      }
    }
  }

  private load(): RecommendationStoreState {
    if (!existsSync(this.file)) return empty()
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      this.log('[recommendation] ignored an unreadable state file')
      this.backup()
      return empty()
    }
    const whole = StateSchema.safeParse(raw)
    if (whole.success) return whole.data
    // One section that does not fit costs only itself.
    const sections = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    const bad: string[] = []
    const state = Object.fromEntries(
      Object.entries(StateSchema.shape).map(([key, schema]) => {
        const parsed = schema.safeParse(sections[key])
        if (!parsed.success) bad.push(key)
        return [key, parsed.success ? parsed.data : schema.safeParse(undefined).data]
      })
    ) as unknown as RecommendationStoreState
    this.log(`[recommendation] ignored unreadable state sections: ${bad.join(', ') || 'all'}`)
    this.backup()
    return state
  }

  private backup(): void {
    try {
      copyFileSync(this.file, `${this.file}.bad`)
    } catch {
      // No backup is better than no start.
    }
  }

  private save(): void {
    const tmp = `${this.file}.tmp`
    try {
      writeFileSync(tmp, JSON.stringify(this.current), { encoding: 'utf8', mode: 0o600 })
      renameSync(tmp, this.file)
    } catch (error) {
      // Kept in memory; the next change tries again.
      this.log(`[recommendation] could not save the state: ${(error as NodeJS.ErrnoException).code ?? 'unknown'}`)
    }
  }
}
