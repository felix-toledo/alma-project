// Technical words the onboarding may only use on the screens that explain them (spec 042 AC-6.4). The list only grows (plan §12 R-9).
export const JARGON: readonly string[] = ['API', 'token', 'IMAP', 'SMTP', 'OAuth', 'JSON', 'MCP', 'prompt', 'vault', 'endpoint', 'webhook', 'embedding']

/** word -> key prefixes of the screens that explain it. */
export const JARGON_ALLOWED: Record<string, readonly string[]> = {
  API: ['onboarding.provider.steps.'],
  token: ['onboarding.telegram-bot.']
}

/** Every (key, word) where a jargon word shows up outside its allowed screens; matching is by whole word, case-insensitive (the words are plain letters). */
export function jargonProblems(texts: Record<string, string>): { key: string; word: string }[] {
  const found: { key: string; word: string }[] = []
  for (const [key, value] of Object.entries(texts)) {
    for (const word of JARGON) {
      if (!new RegExp(`\\b${word}\\b`, 'i').test(value)) continue
      // A word is spelled as in the list: «Token» in the middle of a sentence is still the same word.
      if (!(JARGON_ALLOWED[word] ?? []).some((prefix) => key.startsWith(prefix))) found.push({ key, word })
    }
  }
  return found
}
