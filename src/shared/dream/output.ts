// What the dream's model must answer (spec 033 BR-15, AC-4.4, AC-6.9). Anything else is invalid output: nothing is applied.
import * as z from 'zod/v4'
import { NOTABLE_LEVELS } from '../initiative/candidate'

export const SourceSchema = z.strictObject({ thread: z.string().min(1), ts: z.number().int().min(0) })
export type Source = z.infer<typeof SourceSchema>

const sources = z.array(SourceSchema).min(1)
// The bounds remember enforces, then one line as remember writes it.
const memoryLine = z
  .string()
  .min(3)
  .max(300)
  .transform((text) => text.replace(/\s+/g, ' ').trim())
  .refine((text) => text.length > 0)
const why = z.string().min(1)

/** Something the person would be upset to miss (spec 035 AC-9.2): sent as a message, written nowhere. */
export const NotableItemSchema = z.strictObject({
  text: z.string().trim().min(1).max(500),
  why: z.string().trim().min(1).max(300),
  level: z.string().refine((level) => NOTABLE_LEVELS.includes(level)),
  sources
})
export type NotableItem = z.infer<typeof NotableItemSchema>

export const BatchOutputSchema = z.strictObject({
  add: z.array(z.strictObject({ text: memoryLine, why, sources })),
  replace: z.array(z.strictObject({ old: z.string().min(1), text: memoryLine, why, sources })),
  remove: z.array(z.strictObject({ old: z.string().min(1), why, sources })),
  speculative: z.array(z.strictObject({ text: z.string().min(1), sources })),
  // Judged item by item in parseBatch: a bad notable item never makes the dream's own output invalid (spec 035 AC-9.1).
  notable: z.unknown().optional()
})
export type BatchOutput = Omit<z.infer<typeof BatchOutputSchema>, 'notable'> & { notable?: NotableItem[] }

export const GreetingOutputSchema = z.strictObject({ greeting: z.string().min(1).max(1200) })

/** The JSON of an answer, bare or in one code fence; undefined when it is not JSON. */
function json(text: string): unknown {
  const trimmed = text.trim()
  const fenced = /^```[a-z]*\r?\n([\s\S]*)\r?\n```$/i.exec(trimmed)
  try {
    return JSON.parse(fenced ? fenced[1] : trimmed)
  } catch {
    return undefined
  }
}

/** A batch answer, or null when it is invalid or cites a source it was not given (plan §10 G4). */
export function parseBatch(text: string, refs: ReadonlySet<string>): BatchOutput | null {
  const parsed = BatchOutputSchema.safeParse(json(text))
  if (!parsed.success) return null
  const { add, replace, remove, speculative, notable, ...rest } = parsed.data
  const cited = [...add, ...replace, ...remove, ...speculative].flatMap((item) => item.sources)
  if (!cited.every((s) => refs.has(`${s.thread}@${s.ts}`))) return null
  const items = (Array.isArray(notable) ? notable : []).flatMap((item) => {
    const valid = NotableItemSchema.safeParse(item)
    return valid.success && valid.data.sources.every((s) => refs.has(`${s.thread}@${s.ts}`)) ? [valid.data] : []
  })
  return { ...rest, add, replace, remove, speculative, ...(items.length ? { notable: items } : {}) }
}

/** The greeting answer's text, or null when it is invalid. */
export function parseGreeting(text: string): string | null {
  const parsed = GreetingOutputSchema.safeParse(json(text))
  return parsed.success ? parsed.data.greeting : null
}

/** Why an answer is invalid, as a code with no text of the answer in it (audit detail: a silent night can be told apart). */
export function whyInvalid(kind: 'batch' | 'greeting', text: string | null, refs: ReadonlySet<string> = new Set()): string {
  if (text === null) return 'refusal-or-tool'
  const value = json(text)
  if (value === undefined) return `not-json(${text.length} chars)`
  const parsed = (kind === 'batch' ? BatchOutputSchema : GreetingOutputSchema).safeParse(value)
  if (!parsed.success) return `schema(${[...new Set(parsed.error.issues.map((i) => `${i.path.join('.')}:${i.code}`))].slice(0, 5).join(',')})`
  if (kind === 'batch' && parseBatch(text, refs) === null) {
    // Counts only: how many cited refs are unknown, and whether their thread id is one we gave (a wrong ts) or not (a made-up id).
    const cited = parsed.data as unknown as BatchOutput
    const all = [...cited.add, ...cited.replace, ...cited.remove, ...cited.speculative].flatMap((item) => item.sources)
    const threads = new Set([...refs].map((ref) => ref.slice(0, ref.lastIndexOf('@'))))
    const unknown = all.filter((s) => !refs.has(`${s.thread}@${s.ts}`))
    // Numbers only: the digits of each unknown ts and its distance to the nearest ts given for that thread.
    const near = unknown.map((s) => {
      const given = [...refs].filter((ref) => ref.startsWith(`${s.thread}@`)).map((ref) => Number(ref.slice(ref.lastIndexOf('@') + 1)))
      return `${String(s.ts).length}d/${given.length ? Math.min(...given.map((g) => Math.abs(g - s.ts))) : 'n/a'}`
    })
    return `cites-unknown-source(${unknown.length}/${all.length}, unknown thread ${unknown.filter((s) => !threads.has(s.thread)).length}, refs given ${refs.size}, digits/nearest-delta ${near.slice(0, 5).join(' ')})`
  }
  return 'invalid'
}
