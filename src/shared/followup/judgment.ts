// What the judgment call may answer (spec 035 AC-8.5): four shapes, strict; anything else counts as not-yet.
import * as z from 'zod/v4'

const text = z.string().trim().min(1).max(1200)

export const JudgmentSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('done'), summary: text }),
  z.strictObject({ kind: z.literal('not-yet'), reason: text.optional() }),
  z.strictObject({ kind: z.literal('reschedule'), everyMinutes: z.number().int().positive().max(10_080) }),
  z.strictObject({ kind: z.literal('cannot'), reason: text })
])
export type Judgment = z.infer<typeof JudgmentSchema>

const json = (raw: string): unknown => {
  const trimmed = raw.trim()
  const fenced = /^```[a-z]*\r?\n([\s\S]*)\r?\n```$/i.exec(trimmed)
  try {
    return JSON.parse(fenced ? fenced[1] : trimmed)
  } catch {
    return undefined
  }
}

/** Invalid output keeps the follow-up going (AC-8.5): the person is never told on a guess. */
export function parseJudgment(raw: string): Judgment {
  const parsed = JudgmentSchema.safeParse(json(raw))
  return parsed.success ? parsed.data : { kind: 'not-yet' }
}
