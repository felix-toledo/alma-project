// The only writer of the skills folder (spec 056 P-3, ADR 0028). Every door into the folder is here: an agent's three tools
// after their card, the window's import after its review, and the starter copy. Pure rules live in `shared/skills`.
import { createHash, randomUUID } from 'node:crypto'
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import {
  applyEdit,
  looksExecutable,
  parseSkillMd,
  proposalProblems,
  safeBundlePath,
  serializeSkillMd,
  SKILL_LIMITS,
  type SkillChange,
  type SkillProblem,
  type SkillReview,
  type SkillProposalInput,
  type SkillSnapshot,
  skillView,
  starterAction,
  type StarterManifestEntry,
  withEnabled,
  zipProblems,
  type ZipEntryFacts,
  zipRoot,
  type ZipProblem
} from '../shared/skills'
import type { SkillsSettings } from '../shared/types'

export interface SkillsStoreDeps {
  /** `<userData>\skills`, created on first use. */
  folder: string
  /** `resources/skills` of the app: the manifest and one folder per starter. */
  bundled: string
  /** Where a review and a write are staged, on the same drive as `folder` so the last step is a rename. */
  tempRoot: string
  state: { get(): SkillsSettings; set(next: SkillsSettings): void }
  /** Name and counts only, never the body (spec 056 §7). */
  audit(action: 'skill.create' | 'skill.update' | 'skill.delete' | 'skill.import', detail: { skill: string; files?: number; deleted?: boolean }, actor: 'agent' | 'user'): void
}

export type ApplyResult = { ok: true } | { ok: false; problems: SkillProblem[] }
export type ReviewResult = SkillReview | { ok: false; problems: ZipProblem[] }

/** An archive or folder that cannot be a skill: carries why, never reaches the person as text. */
class Refusal extends Error {
  constructor(readonly problems: ZipProblem[]) {
    super()
  }
}

const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false)

async function walk(root: string, dir = root): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) out.push(...(await walk(root, full)))
    else if (entry.isFile()) out.push(full.slice(root.length + 1).replaceAll('\\', '/'))
  }
  return out
}

export function createSkillsStore(deps: SkillsStoreDeps) {
  const reviews = new Map<string, { dir: string; name: string }>()
  const dirOf = (name: string): string => join(deps.folder, name)
  const patchState = (fn: (s: SkillsSettings) => SkillsSettings): void => deps.state.set(fn(deps.state.get()))

  async function snapshotOf(name: string): Promise<SkillSnapshot | undefined> {
    const dir = dirOf(name)
    if (!(await exists(join(dir, 'SKILL.md')))) return undefined
    const parsed = parseSkillMd(await readFile(join(dir, 'SKILL.md'), 'utf8'), name)
    if (!parsed.ok) return undefined
    const files = await Promise.all((await walk(dir)).filter((f) => f !== 'SKILL.md').map(async (path) => ({ path, content: await readFile(join(dir, path), 'utf8').catch(() => '') })))
    return { name, description: parsed.meta.description, body: parsed.body, files }
  }

  /** Stages the skill in a temp folder, then swaps it in: a crash leaves the old skill or none, never half of one. */
  async function write(skill: SkillProposalInput): Promise<void> {
    const staged = join(deps.tempRoot, `write-${randomUUID()}`)
    await mkdir(staged, { recursive: true })
    try {
      await writeFile(join(staged, 'SKILL.md'), serializeSkillMd(skill))
      for (const f of skill.files ?? []) {
        const target = join(staged, safeBundlePath(f.path).ok ? f.path : '')
        await mkdir(dirname(target), { recursive: true })
        await writeFile(target, f.content)
      }
      await mkdir(deps.folder, { recursive: true })
      const final = dirOf(skill.name)
      const old = join(deps.tempRoot, `old-${randomUUID()}`)
      const hadOld = await exists(final)
      if (hadOld) await rename(final, old)
      try {
        await rename(staged, final)
      } catch (error) {
        if (hadOld) await rename(old, final)
        throw error
      }
      if (hadOld) await rm(old, { recursive: true, force: true })
    } finally {
      await rm(staged, { recursive: true, force: true })
    }
  }

  async function apply(change: SkillChange, actor: 'agent' | 'user'): Promise<ApplyResult> {
    if (change.kind === 'delete') {
      if (!/^[a-z0-9-]{1,64}$/.test(change.name) || !(await exists(dirOf(change.name)))) return { ok: false, problems: [{ code: 'name.invalid' }] }
      const count = (await walk(dirOf(change.name))).length
      await rm(dirOf(change.name), { recursive: true, force: true })
      patchState((s) => {
        const { [change.name]: _gone, ...enabled } = s.enabled
        // A starter that is deleted stays deleted until "Restore starter skills" (BR-20).
        return { ...s, enabled, starters: change.name in s.starters ? { ...s.starters, [change.name]: { deleted: true } } : s.starters }
      })
      deps.audit('skill.delete', { skill: change.name, files: count }, actor)
      return { ok: true }
    }
    const existing = change.kind === 'edit' ? await snapshotOf(change.edit.name) : change.skill.name ? await snapshotOf(change.skill.name) : undefined
    if (change.kind === 'edit' && !existing) return { ok: false, problems: [{ code: 'name.invalid' }] }
    const next = change.kind === 'edit' ? applyEdit(existing as SkillSnapshot, change.edit) : change.skill
    const problems = proposalProblems(next, existing)
    // `create` never overwrites: the card said "new", so a name taken in the meantime is refused (AC-3.4).
    if (change.kind === 'put' && change.mode === 'create' && existing) problems.push({ code: 'name.invalid' })
    if (problems.length) return { ok: false, problems }
    await write(next)
    patchState((s) => withEnabled(s, next.name, true))
    deps.audit(existing ? 'skill.update' : 'skill.create', { skill: next.name, files: (next.files ?? []).length }, actor)
    return { ok: true }
  }

  // ---- starters ----

  const manifest = async (): Promise<StarterManifestEntry[]> => JSON.parse(await readFile(join(deps.bundled, 'manifest.json'), 'utf8')) as StarterManifestEntry[]
  const bundledText = (name: string): Promise<string> => readFile(join(deps.bundled, name, 'SKILL.md'), 'utf8')

  async function syncStarters(): Promise<void> {
    await mkdir(deps.folder, { recursive: true })
    for (const entry of await manifest()) {
      const state = deps.state.get()
      const recorded = state.starters[entry.name]
      const bundledHash = sha(await bundledText(entry.name))
      const installed = (await exists(join(dirOf(entry.name), 'SKILL.md'))) ? sha(await readFile(join(dirOf(entry.name), 'SKILL.md'), 'utf8')) : null
      const recordedHash = recorded && 'installedHash' in recorded ? recorded.installedHash : null
      const decision = starterAction({ bundledHash, installedHash: installed, recordedHash, deleted: !!recorded && 'deleted' in recorded, edited: installed !== null && recordedHash !== null && installed !== recordedHash }, entry.basic)
      if (decision.action === 'install' || decision.action === 'replace') {
        await rm(dirOf(entry.name), { recursive: true, force: true })
        await cp(join(deps.bundled, entry.name), dirOf(entry.name), { recursive: true })
        patchState((s) => ({ ...s, starters: { ...s.starters, [entry.name]: { installedHash: bundledHash } }, enabled: decision.action === 'install' ? { ...s.enabled, [entry.name]: decision.enable } : s.enabled }))
      }
    }
    patchState((s) => ({ ...s, seeded: true }))
  }

  async function restoreStarters(): Promise<void> {
    patchState((s) => ({ ...s, starters: Object.fromEntries(Object.entries(s.starters).filter(([, v]) => !('deleted' in v))) }))
    await syncStarters()
  }

  async function restoreOriginal(name: string): Promise<void> {
    if (!(await manifest()).some((e) => e.name === name)) return
    await rm(dirOf(name), { recursive: true, force: true })
    await cp(join(deps.bundled, name), dirOf(name), { recursive: true })
    const installedHash = sha(await bundledText(name))
    patchState((s) => ({ ...s, starters: { ...s.starters, [name]: { installedHash } } }))
  }

  async function showNewVersion(name: string): Promise<string> {
    return (await manifest()).some((e) => e.name === name) ? bundledText(name) : ''
  }

  // ---- import ----

  async function stage(dir: string, name: string, via: string): Promise<ReviewResult> {
    const parsed = parseSkillMd(await readFile(join(dir, 'SKILL.md'), 'utf8'), name)
    if (!parsed.ok) {
      await rm(dir, { recursive: true, force: true })
      return { ok: false, problems: parsed.problems }
    }
    const files = await Promise.all((await walk(dir)).filter((f) => f !== 'SKILL.md').map(async (path) => ({ path, content: await readFile(join(dir, path), 'utf8').catch(() => '') })))
    const proposal: SkillProposalInput = { name, description: parsed.meta.description, body: parsed.body, files }
    const problems = proposalProblems(proposal)
    if (problems.length) {
      await rm(dir, { recursive: true, force: true })
      return { ok: false, problems }
    }
    const conflict = await snapshotOf(name)
    const reviewId = randomUUID()
    reviews.set(reviewId, { dir, name })
    void via
    return { reviewId, view: skillView(proposal, conflict), scripts: files.map((f) => f.path).filter(looksExecutable), ...(conflict ? { conflict } : {}) }
  }

  /** Reads a folder or a zip into a temp folder and shows it; nothing reaches the skills folder (AC-3.9). */
  async function review(source: { kind: 'folder' | 'zip'; path: string }, folderName?: string): Promise<ReviewResult> {
    const dir = join(deps.tempRoot, `review-${randomUUID()}`)
    await mkdir(dir, { recursive: true })
    try {
      if (source.kind === 'folder') {
        const files = await walk(source.path)
        const facts: ZipEntryFacts[] = await Promise.all(files.map(async (path) => ({ path, size: (await stat(join(source.path, path))).size, isDirectory: false, isSymlink: false })))
        const problems = zipProblems(facts, 0)
        if (problems.length) throw new Refusal(problems)
        for (const path of files) {
          await mkdir(dirname(join(dir, path)), { recursive: true })
          await cp(join(source.path, path), join(dir, path))
        }
        const name = folderName ?? source.path.replaceAll('\\', '/').split('/').pop() ?? ''
        return await stage(dir, name, 'folder')
      }
      const archive = await readFile(source.path)
      const facts: ZipEntryFacts[] = []
      // The central directory is read without inflating anything: names and sizes are judged first.
      unzipSync(new Uint8Array(archive), { filter: (f) => (facts.push({ path: f.name, size: f.originalSize, isDirectory: f.name.endsWith('/'), isSymlink: false }), false) })
      const problems = zipProblems(facts, archive.length)
      if (problems.length) throw new Refusal(problems)
      const root = zipRoot(facts)
      let inflated = 0
      const out = unzipSync(new Uint8Array(archive), { filter: (f) => !f.name.endsWith('/') })
      for (const [path, data] of Object.entries(out)) {
        // A header that lies about its size cannot get past the limit: what really came out is counted.
        inflated += data.length
        if (data.length > SKILL_LIMITS.fileMaxBytes || inflated > SKILL_LIMITS.totalMaxBytes) throw new Refusal([{ code: 'zip.tooBig' }])
        const inside = root ? path.slice(root.length) : path
        const safe = safeBundlePath(inside)
        if (!safe.ok) throw new Refusal([{ code: 'zip.escape' }])
        await mkdir(dirname(join(dir, safe.path)), { recursive: true })
        await writeFile(join(dir, safe.path), data)
      }
      const name = folderName ?? (root ? root.replace(/\/$/, '') : (source.path.split(/[\\/]/).pop() ?? '').replace(/\.zip$/i, ''))
      return await stage(dir, name, 'zip')
    } catch (error) {
      await rm(dir, { recursive: true, force: true })
      if (error instanceof Refusal) return { ok: false, problems: error.problems }
      return { ok: false, problems: [{ code: 'zip.noSkillMd' }] }
    }
  }

  async function discardReview(reviewId: string): Promise<void> {
    const held = reviews.get(reviewId)
    reviews.delete(reviewId)
    if (held) await rm(held.dir, { recursive: true, force: true })
  }

  /** Saved off, always (AC-3.10). `rename` picks a new name; `replace` shows its side-by-side first in the review. */
  async function confirmImport(reviewId: string, resolution: 'create' | 'rename' | 'replace', newName?: string): Promise<ApplyResult> {
    const held = reviews.get(reviewId)
    if (!held) return { ok: false, problems: [{ code: 'name.invalid' }] }
    const name = resolution === 'rename' ? (newName ?? '') : held.name
    const parsed = parseSkillMd(await readFile(join(held.dir, 'SKILL.md'), 'utf8'), held.name)
    if (!parsed.ok) return { ok: false, problems: parsed.problems }
    const files = await Promise.all((await walk(held.dir)).filter((f) => f !== 'SKILL.md').map(async (path) => ({ path, content: await readFile(join(held.dir, path), 'utf8').catch(() => '') })))
    const proposal: SkillProposalInput = { name, description: parsed.meta.description, body: parsed.body, files }
    const problems = proposalProblems(proposal)
    if (resolution !== 'replace' && (await exists(dirOf(name)))) problems.push({ code: 'name.invalid' })
    if (problems.length) return { ok: false, problems }
    await write(proposal)
    patchState((s) => ({ ...withEnabled(s, name, false), imported: [...new Set([...(s.imported ?? []), name])] }))
    deps.audit('skill.import', { skill: name, files: files.length }, 'user')
    await discardReview(reviewId)
    return { ok: true }
  }

  /** Stale reviews of an earlier run are removed at start. */
  const sweep = (): Promise<void> => rm(deps.tempRoot, { recursive: true, force: true })

  return { folder: deps.folder, snapshotOf, apply, syncStarters, restoreStarters, restoreOriginal, showNewVersion, review, discardReview, confirmImport, sweep }
}

export type SkillsStore = ReturnType<typeof createSkillsStore>
