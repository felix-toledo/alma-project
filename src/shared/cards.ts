// Small rules about what a tool card shows, kept pure so they are tested (spec 025 AC-4.4).
import type { Language } from './i18n/language'
import { namesOf } from './i18n/names'

/** The workspace path a generate_image result points to, if it succeeded (results saved before spec 025 say it in Spanish). */
export function generatedImagePath(result: string | undefined): string | undefined {
  return result ? /^(?:Image saved|Imagen guardada): (.+)$/m.exec(result)?.[1]?.trim() : undefined
}

/** The reason on an approval card: the reviewer's English first, and its translation once it has arrived. */
export function reviewerReasonShown(approval: { reason?: string; reasonShown?: string }): string | undefined {
  return approval.reasonShown ?? approval.reason
}

/** The vault note a knowledge tool call is about, so the chat can link to it. */
export function knowledgeNotePath(name: string, input: unknown, result: string | undefined, language: Language = 'es'): string | undefined {
  const data = (input ?? {}) as Record<string, unknown>
  if (name === 'read_note' && typeof data.path === 'string') return data.path
  // `remember` says which file it wrote; otherwise the memory file under the app language's name.
  if (name === 'remember' || name === 'forget') return result ? (/\bin (Alma\/[^\s)]+\.md)\)\.?$/.exec(result)?.[1] ?? `Alma/${namesOf('names.memoryFile')[language]}`) : undefined
  if (name === 'save_knowledge') return result ? /(\S+\.md)\b/.exec(result)?.[1] : undefined
  return undefined
}
