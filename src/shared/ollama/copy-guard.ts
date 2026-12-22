// The promise is the model call only (BR-20, AC-5.7); these words say more than that
export const PROMISE_WORDS: readonly RegExp[] = [
  /\beverything\b/i,
  /\ball (stays|remains)\b/i,
  /\bnothing (leaves|goes out|is sent)\b/i,
  /\bto(do|da|dos|das)\b/i,
  /\bno sale nada\b/i,
]

export function claimsTooMuch(text: string): boolean {
  return PROMISE_WORDS.some((word) => word.test(text))
}
