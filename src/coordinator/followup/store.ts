// followups.json (spec 035 §4): the active follow-ups hold the person's words and an address (personal data, PRIVACY.md); the ended ones are kept 90 days as ids, kind, reason and counters, never text (AC-8.14).
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import * as z from 'zod/v4'
import { FOLLOWUP_KINDS, type FollowupRecord, FollowupRecordSchema } from '../../shared/followup/model'
import { END_REASONS } from '../../shared/followup/rules'

/** Q17, the same as the sent log. */
export const ENDED_KEEP_MS = 90 * 86_400_000

const EndedSchema = z.strictObject({ id: z.string(), kind: z.enum(FOLLOWUP_KINDS), reason: z.enum(END_REASONS), at: z.number(), checks: z.number(), judgments: z.number(), spentUsd: z.number() })
export type EndedFollowup = z.infer<typeof EndedSchema>

export interface FollowupState {
  active: FollowupRecord[]
  ended: EndedFollowup[]
  /** What judgments spent today (dayKey), shared with the heartbeat's daily cap (Q21). */
  spend?: { day: string; usd: number }
}

const empty = (): FollowupState => ({ active: [], ended: [] })

export class FollowupStore {
  private current: FollowupState

  constructor(
    private readonly file: string,
    private readonly log: (line: string) => void,
    private readonly now: () => number = Date.now
  ) {
    this.current = this.load()
  }

  get state(): FollowupState {
    return this.current
  }

  update(change: (state: FollowupState) => FollowupState): void {
    const next = change(this.current)
    this.current = { ...next, ended: next.ended.filter((entry) => this.now() - entry.at < ENDED_KEEP_MS) }
    this.save()
  }

  /** «Borrar mi historial»: the file and a leftover temp file; one that cannot go does not stop the other. */
  clear(): void {
    this.current = empty()
    for (const path of [this.file, `${this.file}.tmp`]) {
      try {
        rmSync(path, { force: true })
      } catch (error) {
        this.log(`[followup] could not erase a state file: ${(error as NodeJS.ErrnoException).code ?? 'unknown'}`)
      }
    }
  }

  private load(): FollowupState {
    if (!existsSync(this.file)) return empty()
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as { active?: unknown; ended?: unknown; spend?: unknown }
      const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
      // One bad entry costs only itself.
      const active = list(raw.active).flatMap((item) => {
        const parsed = FollowupRecordSchema.safeParse(item)
        return parsed.success ? [parsed.data] : []
      })
      const ended = list(raw.ended).flatMap((item) => {
        const parsed = EndedSchema.safeParse(item)
        return parsed.success ? [parsed.data] : []
      })
      const spend = z.strictObject({ day: z.string(), usd: z.number() }).safeParse(raw.spend)
      return { active, ended, ...(spend.success ? { spend: spend.data } : {}) }
    } catch {
      this.log('[followup] ignored an unreadable state file')
      return empty()
    }
  }

  private save(): void {
    const tmp = `${this.file}.tmp`
    try {
      writeFileSync(tmp, JSON.stringify(this.current), { encoding: 'utf8', mode: 0o600 })
      renameSync(tmp, this.file)
    } catch (error) {
      // Kept in memory; the next change tries again.
      this.log(`[followup] could not save the state: ${(error as NodeJS.ErrnoException).code ?? 'unknown'}`)
    }
  }
}
