// One-time codes (spec 043 AC-1.4, AC-2.5): random, shown once, kept hashed, 24 hours, one use, one kind each.
import { sha256Hex } from './hash'

export type CodeKind = 'invite' | 'bind'
export interface CodeRecord {
  hash: string
  kind: CodeKind
  expiresAt: number
  spent: boolean
  /** An invite carries the display name the owner gave the person (AC-2.5). */
  name?: string
}

export const CODE_LIFE_MS = 86_400_000
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function makeCode(random: () => number, now: number, kind: CodeKind, name?: string): { code: string; record: CodeRecord } {
  let code = ''
  for (let i = 0; i < 10; i++) code += ALPHABET[Math.min(ALPHABET.length - 1, Math.floor(random() * ALPHABET.length))]
  return { code, record: { hash: sha256Hex(`${kind}|${code}`), kind, expiresAt: now + CODE_LIFE_MS, spent: false, ...(name ? { name } : {}) } }
}

const sameText = (a: string, b: string): boolean => {
  let diff = a.length ^ b.length
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0)
  return diff === 0
}

/** Marks the matching code spent. Every record is compared (no early exit), so timing says nothing about which one matched. */
export function redeemCode(records: readonly CodeRecord[], presented: string, kind: CodeKind, now: number): { ok: true; records: CodeRecord[]; record: CodeRecord } | { ok: false } {
  const hash = sha256Hex(`${kind}|${presented}`)
  let found = -1
  records.forEach((r, i) => {
    if (sameText(r.hash, hash) && r.kind === kind && !r.spent && now < r.expiresAt && found < 0) found = i
  })
  if (found < 0) return { ok: false }
  return { ok: true, records: records.map((r, i) => (i === found ? { ...r, spent: true } : r)), record: records[found] }
}
