import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { looksExecutable, parseSkillMd, safeBundlePath, SKILL_LIMITS, type SkillEntry, type SkillProblem, type SkillSnapshot } from '../shared/skills'
import type { SkillsSettings } from '../shared/types'
import { resolveInWorkspace } from './tools/paths'
import { ToolError } from './tools/types'

/** Read-only view of the skills folder (spec 056 P-3). Only `main` writes there; this never does. */
export interface SkillsReader {
  /** Every folder, with its problems; `enabled` comes from the settings. */
  list(): Promise<SkillEntry[]>
  /** undefined = unavailable for any reason (AC-2.3: one answer). */
  load(name: string): Promise<{ body: string; files: string[] } | undefined>
  readFile(name: string, path: string): Promise<string>
  /** The whole skill as text, for the side-by-side of a replace (spec 056 AC-3.4); undefined when it is not a valid skill. */
  snapshot(name: string): Promise<SkillSnapshot | undefined>
}

const isReparse = async (path: string): Promise<boolean> => (await lstat(path)).isSymbolicLink()

async function filesOf(root: string, dir = root): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    // A link inside a skill is never followed nor listed.
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) out.push(...(await filesOf(root, full)))
    else if (entry.isFile()) out.push(relative(root, full).split(sep).join('/'))
  }
  return out
}

export function createSkillsReader(folder: string, state: () => SkillsSettings): SkillsReader {
  async function entry(name: string): Promise<{ entry: SkillEntry; body?: string }> {
    const dir = join(folder, name)
    const base: SkillEntry = { name, description: '', origin: 'found', enabled: false, files: [], scripts: [], problems: [] }
    const settings = state()
    base.enabled = settings.enabled[name] === true
    base.origin = name in settings.starters ? 'starter' : name in settings.enabled ? (settings.imported?.includes(name) ? 'imported' : 'own') : 'found'
    const problem = (p: SkillProblem): { entry: SkillEntry } => ({ entry: { ...base, problems: [p] } })
    try {
      if (await isReparse(dir)) return problem({ code: 'path.unsafe', path: name })
      const skillFile = join(dir, 'SKILL.md')
      const info = await lstat(skillFile).catch(() => undefined)
      if (!info || info.isSymbolicLink() || !info.isFile()) return problem({ code: 'frontmatter.missing' })
      if (info.size > SKILL_LIMITS.bodyMax * 4 + SKILL_LIMITS.descriptionMax * 4 + 4096) return problem({ code: 'body.tooLong' })
      const files = (await filesOf(dir)).filter((f) => f !== 'SKILL.md')
      const parsed = parseSkillMd(await readFile(skillFile, 'utf8'), name)
      base.files = files
      base.scripts = files.filter(looksExecutable)
      if (!parsed.ok) return { entry: { ...base, problems: parsed.problems } }
      return { entry: { ...base, description: parsed.meta.description }, body: parsed.body }
    } catch {
      return problem({ code: 'frontmatter.missing' })
    }
  }

  return {
    async list() {
      const names = await readdir(folder).catch(() => [] as string[])
      const entries = await Promise.all(names.map(async (name) => ((await lstat(join(folder, name)).catch(() => undefined))?.isDirectory() || (await lstat(join(folder, name)).catch(() => undefined))?.isSymbolicLink() ? (await entry(name)).entry : undefined)))
      return entries.filter((e): e is SkillEntry => !!e).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    },
    async load(name) {
      if (!/^[a-z0-9-]{1,64}$/.test(name)) return undefined
      const found = await entry(name)
      return found.entry.problems.length || found.body === undefined ? undefined : { body: found.body, files: found.entry.files }
    },
    async snapshot(name) {
      const loaded = await this.load(name)
      if (!loaded) return undefined
      const found = await entry(name)
      const files = await Promise.all(loaded.files.map(async (path) => ({ path, content: await this.readFile(name, path).catch(() => '') })))
      return { name, description: found.entry.description, body: loaded.body, files }
    },
    async readFile(name, path) {
      const safe = safeBundlePath(path)
      if (!/^[a-z0-9-]{1,64}$/.test(name) || !safe.ok) throw new ToolError('tool.skill.badPath', { path })
      const dir = join(folder, name)
      if (await isReparse(dir).catch(() => true)) throw new ToolError('tool.skill.badPath', { path })
      const target = (() => {
        try {
          return resolveInWorkspace(dir, safe.path)
        } catch {
          throw new ToolError('tool.skill.badPath', { path })
        }
      })()
      // Every segment from the skill folder down must be a real directory or file, never a link or junction.
      const parts = relative(dir, target).split(sep)
      for (let i = 1; i <= parts.length; i++) {
        const step = await lstat(join(dir, ...parts.slice(0, i))).catch(() => undefined)
        if (!step) throw new ToolError('tool.skill.noFile', { path })
        if (step.isSymbolicLink()) throw new ToolError('tool.skill.badPath', { path })
      }
      const real = await realpath(target).catch(() => target)
      if (relative(await realpath(dir), real).startsWith('..')) throw new ToolError('tool.skill.badPath', { path })
      const info = await lstat(target).catch(() => undefined)
      if (!info?.isFile()) throw new ToolError('tool.skill.noFile', { path })
      if (info.size > SKILL_LIMITS.fileMaxBytes) throw new ToolError('tool.skill.tooBig', { path })
      return readFile(target, 'utf8')
    }
  }
}
