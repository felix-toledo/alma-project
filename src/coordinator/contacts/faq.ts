// The FAQ a contact's run may read (spec 043 AC-3.3, AC-5.8, AC-8.3): one folder, plain notes, secrets masked, nothing outside it.
import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { maskSecrets } from '../../shared/attach/secrets'
import { CONTACT_LIMITS } from '../../shared/contacts/allowlist'

const NOTE = /\.(md|txt)$/i
const MAX_FILE_BYTES = 200_000
const MAX_FILES = 200

/** The folder as a real path inside `root`, or null: no folder set, `..`, an absolute path or a junction that leaves the root. */
export function faqDirectory(root: string, folder: string): string | null {
  if (!folder.trim()) return null
  try {
    const base = realpathSync(root)
    const real = realpathSync(resolve(base, folder))
    const inside = relative(base, real)
    return inside === '' || (!isAbsolute(inside) && !inside.startsWith('..') && !inside.includes(`..${sep}`) && resolve(base, inside) === real) ? real : null
  } catch {
    return null
  }
}

function notesIn(dir: string, depth = 0): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    if (out.length >= MAX_FILES) break
    const path = join(dir, entry)
    const stat = lstatSync(path)
    // A link or junction could point anywhere: never followed.
    if (stat.isSymbolicLink()) continue
    if (stat.isDirectory() && depth < 2) out.push(...notesIn(path, depth + 1))
    else if (stat.isFile() && NOTE.test(entry) && stat.size <= MAX_FILE_BYTES) out.push(path)
  }
  return out
}

const words = (text: string): string[] => [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])]

/** Up to 3 notes that best match the question, each cut, all cut again at 6000 characters, secrets masked. */
export function readFaq(dir: string | null, query: string): string {
  if (!dir) return 'No FAQ is set up.'
  let files: string[]
  try {
    files = notesIn(dir)
  } catch {
    return 'No FAQ is set up.'
  }
  const wanted = words(query)
  const scored = files
    .map((path) => {
      let text = ''
      try {
        text = readFileSync(path, 'utf8')
      } catch {
        return null
      }
      const hay = `${path} ${text}`.toLowerCase()
      return { path, text, score: wanted.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0) }
    })
    .filter((x): x is { path: string; text: string; score: number } => x !== null && x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, CONTACT_LIMITS.faqResults)
  if (scored.length === 0) return 'Nothing in the FAQ matches.'
  const joined = scored.map((x) => `## ${relative(dir, x.path).split(sep).join('/')}\n${x.text.slice(0, CONTACT_LIMITS.faqResultChars)}`).join('\n\n')
  return maskSecrets(joined.slice(0, CONTACT_LIMITS.faqTotalChars)).text
}
