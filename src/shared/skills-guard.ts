// What a shell command may say about the skills folder (spec 056 P-4, AC-2.14, AC-3.13). A check on text, never a guarantee:
// a shell can build a path at run time. The residual risk is stated in docs/security/RISKS.md and covered by 004 (every exec asks).
import { looksExecutable } from './skills'

const norm = (text: string): string => text.toLowerCase().replaceAll('/', '\\').replace(/\\{2,}/g, '\\')

/** The ways the folder can be written: the literal path and, under %APPDATA%, the two environment spellings. */
export function skillFolderForms(folder: string, appData: string): string[] {
  const dir = norm(folder).replace(/\\$/, '')
  const base = norm(appData).replace(/\\$/, '')
  const rest = base && dir.startsWith(`${base}\\`) ? dir.slice(base.length) : ''
  return [dir, ...(rest ? [`%appdata%${rest}`, `$env:appdata${rest}`, `\${env:appdata}${rest}`] : [])]
}

export interface CommandVerdict {
  /** The text names the folder in a way no command may (the folder itself, another file, a way out). */
  refused: boolean
  /** The text runs a script that lives in this skill: ordinary command, ordinary card, never "Always allow". */
  fromSkill?: string
}

export function judgeCommand(command: string, folder: string, appData: string): CommandVerdict {
  const text = norm(command)
  let fromSkill: string | undefined
  for (const form of skillFolderForms(folder, appData)) {
    let at = text.indexOf(form)
    while (at >= 0) {
      const tail = /^[^\s'"`;|&)]*/.exec(text.slice(at + form.length))?.[0] ?? ''
      const m = /^\\([a-z0-9-]+)\\((?:[^\\]+\\)*[^\\]+)$/.exec(tail)
      // Only a file that looks like a script, inside a skill, with no way out of it, counts as "running a skill's script".
      if (!m || m[2].split('\\').includes('..') || !looksExecutable(m[2]) || (fromSkill && fromSkill !== m[1])) return { refused: true }
      fromSkill = m[1]
      at = text.indexOf(form, at + form.length)
    }
  }
  return fromSkill ? { refused: false, fromSkill } : { refused: false }
}
