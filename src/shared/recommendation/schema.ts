// What the recommendation model may answer (spec 057 AC-2.3, AC-3.1). A draft is judged on its own: one bad draft costs only itself.
import * as z from 'zod/v4'
import { RECOMMENDATION_KINDS } from './model'

/** Plan-time limits of AC-3.1 (characters). */
export const DRAFT_LIMITS = { title: 120, reason: 200, task: 1500, itemKey: 120, evidence: 1500 } as const

const text = (max: number) => z.string().trim().min(1).max(max)
const kind = z.enum(RECOMMENDATION_KINDS)

export const RecommendationDraftSchema = z.strictObject({
  kind,
  title: text(DRAFT_LIMITS.title),
  reason: text(DRAFT_LIMITS.reason),
  task: text(DRAFT_LIMITS.task),
  itemKey: text(DRAFT_LIMITS.itemKey),
  sources: z.array(kind).max(RECOMMENDATION_KINDS.length),
  /** The words of the material the model drew on, quoted; the Do run gets them inside the external-data frame (AC-6.2). */
  evidence: text(DRAFT_LIMITS.evidence).optional()
})
export type RecommendationDraft = z.infer<typeof RecommendationDraftSchema>

const OutputShape = z.strictObject({
  recommendations: z.array(z.unknown()),
  // Paths of notes whose body the model wants (AC-2.10); only the first call may ask.
  readNotes: z.array(z.string()).max(10).optional()
})
export const RecommendationOutputSchema = OutputShape

const json = (raw: string): unknown => {
  const trimmed = raw.trim()
  const fenced = /^```[a-z]*\r?\n([\s\S]*)\r?\n```$/i.exec(trimmed)
  try {
    return JSON.parse(fenced ? fenced[1] : trimmed)
  } catch {
    return undefined
  }
}

/** The valid drafts and the notes asked for; null when the answer as a whole is invalid, which is an empty pass (AC-2.3). */
export function parsePass(raw: string, phase: 'first' | 'second'): { drafts: RecommendationDraft[]; readNotes: string[] } | null {
  const parsed = OutputShape.safeParse(json(raw))
  if (!parsed.success) return null
  if (phase === 'second' && parsed.data.readNotes !== undefined) return null
  const drafts = parsed.data.recommendations.flatMap((item) => {
    const draft = RecommendationDraftSchema.safeParse(item)
    return draft.success ? [draft.data] : []
  })
  return { drafts, readNotes: parsed.data.readNotes ?? [] }
}

export function parseRecommendations(raw: string, phase: 'first' | 'second'): RecommendationDraft[] | null {
  return parsePass(raw, phase)?.drafts ?? null
}
