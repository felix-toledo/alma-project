// initiative-state.json (spec 035 §4): ids, keys and counters. The sent log never holds text (AC-7.2); only an item folded into the next greeting keeps its words, until it is told or expires.
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import * as z from 'zod/v4'
import { CANDIDATE_KINDS, CandidateSchema } from '../../shared/initiative/candidate'
import { INITIATIVE_CHANNELS, INITIATIVE_SOURCES } from '../../shared/initiative/settings'

/** Q17. */
export const SENT_KEEP_MS = 90 * 86_400_000

const Channel = z.enum(INITIATIVE_CHANNELS)
const AnswerSchema = z.enum(['useful', 'notNow', 'never'])

export const SentEntrySchema = z.strictObject({
  id: z.string(),
  source: z.enum([...INITIATIVE_SOURCES, 'dream', 'followup', 'recommendation']),
  itemKey: z.string(),
  category: z.string(),
  kind: z.enum(CANDIDATE_KINDS),
  /** dayKey of the delivery. */
  day: z.string(),
  at: z.number(),
  channels: z.array(Channel),
  /** The conversation holding the line, so an answer can mark its message. */
  threadId: z.string().optional(),
  answer: AnswerSchema.optional()
})
export type SentEntry = z.infer<typeof SentEntrySchema>

export const FoldedSchema = z.strictObject({ id: z.string(), text: z.string(), why: z.string(), expiresAt: z.number().optional() })
export type FoldedItem = z.infer<typeof FoldedSchema>

/** Held back for the desktop until the person is free; kept with its words like `folded`, so a restart does not lose it. */
export const DeferredSchema = z.strictObject({ candidate: CandidateSchema, why: z.string(), /** dayKey when it was held. */ day: z.string() })
export type DeferredItem = z.infer<typeof DeferredSchema>

const StateSchema = z.object({
  sent: z.array(SentEntrySchema).default([]),
  categories: z.record(z.string(), z.object({ notNowStreak: z.number(), silenced: z.boolean() })).default({}),
  runs: z.partialRecord(Channel, z.object({ unanswered: z.number(), paused: z.boolean() })).default({}),
  /** The person's prompts per day (BR-19). */
  prompts: z.record(z.string(), z.number()).default({}),
  /** Things Alma started on its own today (AC-9.4). */
  allowance: z.object({ day: z.string(), used: z.number() }).optional(),
  folded: z.array(FoldedSchema).default([]),
  deferred: z.array(DeferredSchema).default([]),
  /** The conversation the first initiative of the day created when no greeting existed (plan §10 G5). */
  dayThread: z.object({ day: z.string(), threadId: z.string() }).optional(),
  /** The heartbeat's bookkeeping (AC-2.2): when the last pass ran and how many had nothing to say. */
  heartbeat: z.object({ lastPassAt: z.number().optional(), silentPasses: z.number() }).default({ silentPasses: 0 }),
  /** Telegram messages of unattended approvals still waiting: ids only, so a restart can edit them to expired (AC-5.4). */
  /** The mail source's bookkeeping (AC-2.7): when it last tried and when it last listed. Times only; headers are held in memory. */
  // Spec 049: each account keeps its own marker by id (times and a reason only); `lastOkAt` is the old single marker, moved to the default account on the next check.
  mail: z
    .object({
      lastCheckAt: z.number().optional(),
      lastOkAt: z.number().optional(),
      accounts: z.record(z.string(), z.object({ lastOkAt: z.number().optional(), blockedBy: z.enum(['login', 'offline']).optional() })).default({})
    })
    .default({ accounts: {} }),
  approvals: z.array(z.strictObject({ approvalId: z.string(), chatId: z.number(), messageId: z.number() })).default([])
})
export type InitiativeState = z.infer<typeof StateSchema>

const empty = (): InitiativeState => StateSchema.parse({})

export class InitiativeStore {
  private current: InitiativeState

  constructor(
    private readonly file: string,
    private readonly log: (line: string) => void,
    private readonly now: () => number = Date.now
  ) {
    this.current = this.load()
  }

  get state(): InitiativeState {
    return this.current
  }

  update(change: (state: InitiativeState) => InitiativeState): void {
    const next = change(this.current)
    this.current = { ...next, sent: next.sent.filter((entry) => this.now() - entry.at < SENT_KEEP_MS) }
    this.save()
  }

  /** «Borrar mi historial»: the file and a leftover temp file; one that cannot go does not stop the other. */
  clear(): void {
    this.current = empty()
    for (const path of [this.file, `${this.file}.tmp`, `${this.file}.bad`]) {
      try {
        rmSync(path, { force: true })
      } catch (error) {
        this.log(`[initiative] could not erase a state file: ${(error as NodeJS.ErrnoException).code ?? 'unknown'}`)
      }
    }
  }

  private load(): InitiativeState {
    if (!existsSync(this.file)) return empty()
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      this.log('[initiative] ignored an unreadable state file')
      this.backup()
      return empty()
    }
    const whole = StateSchema.safeParse(raw)
    if (whole.success) return whole.data
    // One section that does not fit costs only itself: the rest (the day's allowance, the prompts that set the limit) is kept.
    const sections = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    const bad: string[] = []
    const state = Object.fromEntries(
      Object.entries(StateSchema.shape).map(([key, schema]) => {
        const parsed = schema.safeParse(sections[key])
        if (!parsed.success) bad.push(key)
        return [key, parsed.success ? parsed.data : schema.safeParse(undefined).data]
      })
    ) as InitiativeState
    this.log(`[initiative] ignored unreadable state sections: ${bad.join(', ') || 'all'}`)
    this.backup()
    return state
  }

  /** What could not be read is kept aside before the file is rewritten; it is erased with the rest by `clear()`. */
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
      this.log(`[initiative] could not save the state: ${(error as NodeJS.ErrnoException).code ?? 'unknown'}`)
    }
  }
}
