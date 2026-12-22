import { statfsSync } from 'node:fs'

/** Free bytes on the drive of `dir`; Infinity when it cannot be read, so a check never blocks on a reading error. */
export function freeBytes(dir: string): number {
  try {
    const stats = statfsSync(dir)
    return Number(stats.bavail) * Number(stats.bsize)
  } catch {
    return Infinity
  }
}
