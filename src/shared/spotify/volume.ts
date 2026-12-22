const clamp = (n: number): number => Math.min(100, Math.max(0, Math.round(n)))

/**
 * AC-3.5: the level to set, clamped to 0-100 with no other cap. A relative change with an unknown current level has no answer
 * (owner, 2026-12-20): `undefined`, so the caller sends nothing instead of guessing from 0.
 */
export function nextVolume(current: number | undefined, i: { level: number } | { change: number }): number | undefined {
  if ('level' in i) return clamp(i.level)
  return current === undefined ? undefined : clamp(current + i.change)
}
