// The doors of the skills folder that open from the window and from the host (spec 056 §3.8). Everything writes through the store.
import { SkillChange as SkillChangeSchema } from '../shared/skills-schema'
import { withEnabled } from '../shared/skills'
import type { SkillsSettings } from '../shared/types'
import type { SkillsStore } from './skills-store'

export interface SkillsIpcDeps {
  store: SkillsStore
  state: { get(): SkillsSettings; set(next: SkillsSettings): void }
  /** The window shows a card for every agent call, so without one there is nobody to have approved it. */
  hasWindow(): boolean
  /** Tells the window and the coordinator that the settings moved. */
  changed(): void
  /** A native picker; undefined when cancelled. */
  pick(kind: 'folder' | 'zip'): Promise<string | undefined>
}

/** `host.request({ action: 'skills.apply' })`: main validates again and never trusts the model's patch. */
export async function applyFromAgent(deps: SkillsIpcDeps, change: unknown): Promise<{ ok: boolean; message: string }> {
  if (!deps.hasWindow()) return { ok: false, message: 'noWindow' }
  const parsed = SkillChangeSchema.safeParse(change)
  if (!parsed.success) return { ok: false, message: 'invalid:name.invalid' }
  const result = await deps.store.apply(parsed.data, 'agent')
  if (!result.ok) return { ok: false, message: `invalid:${result.problems[0]?.code ?? 'name.invalid'}` }
  deps.changed()
  return { ok: true, message: 'applied' }
}

/** The window's own requests, each argument checked. */
export function skillsHandlers(deps: SkillsIpcDeps) {
  const text = (v: unknown): string => (typeof v === 'string' ? v : '')
  return {
    setEnabled(name: unknown, on: unknown): void {
      if (typeof on !== 'boolean' || !/^[a-z0-9-]{1,64}$/.test(text(name))) return
      deps.state.set(withEnabled(deps.state.get(), text(name), on))
      deps.changed()
    },
    async review(kind: unknown) {
      if (kind !== 'folder' && kind !== 'zip') return undefined
      const path = await deps.pick(kind)
      return path ? deps.store.review({ kind, path }) : undefined
    },
    async confirmImport(id: unknown, resolution: unknown, newName: unknown) {
      if (resolution !== 'create' && resolution !== 'rename' && resolution !== 'replace') return { ok: false as const, problems: [] }
      const result = await deps.store.confirmImport(text(id), resolution, text(newName) || undefined)
      if (result.ok) deps.changed()
      return result
    },
    discardReview: (id: unknown): Promise<void> => deps.store.discardReview(text(id)),
    async restoreStarters(): Promise<void> {
      await deps.store.restoreStarters()
      deps.changed()
    },
    async restoreOriginal(name: unknown): Promise<void> {
      await deps.store.restoreOriginal(text(name))
      deps.changed()
    },
    showNewVersion: (name: unknown): Promise<string> => deps.store.showNewVersion(text(name)),
    async remove(name: unknown) {
      const result = await deps.store.apply({ kind: 'delete', name: text(name) }, 'user')
      if (result.ok) deps.changed()
      return result
    }
  }
}
