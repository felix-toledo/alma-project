import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSkillsStore } from '../../src/main/skills-store'
import type { SkillsSettings } from '../../src/shared/types'

export interface Rig {
  root: string
  folder: string
  bundled: string
  state: SkillsSettings
  audits: { action: string; detail: unknown; actor: string }[]
  store: ReturnType<typeof createSkillsStore>
}

export function rig(): Rig {
  const root = mkdtempSync(join(tmpdir(), 'alma-store-'))
  const folder = join(root, 'skills')
  const bundled = join(root, 'bundled')
  mkdirSync(bundled)
  const r = { root, folder, bundled, state: { enabled: {}, starters: {}, seeded: false } as SkillsSettings, audits: [] as Rig['audits'] } as Rig
  r.store = createSkillsStore({
    folder,
    bundled,
    tempRoot: join(root, 'tmp'),
    state: { get: () => r.state, set: (next) => void (r.state = next) },
    audit: (action, detail, actor) => void r.audits.push({ action, detail, actor })
  })
  return r
}

export const skillText = (name: string, body = 'Steps.'): string => `---\nname: ${name}\ndescription: Does ${name}.\n---\n${body}`

/** A bundled starter: a folder in `bundled` plus the manifest. */
export function bundle(r: Rig, starters: { name: string; basic?: boolean; body?: string }[]): void {
  for (const s of starters) {
    mkdirSync(join(r.bundled, s.name), { recursive: true })
    writeFileSync(join(r.bundled, s.name, 'SKILL.md'), skillText(s.name, s.body))
  }
  writeFileSync(join(r.bundled, 'manifest.json'), JSON.stringify(starters.map((s) => ({ name: s.name, group: 'office', basic: !!s.basic, needs: [] }))))
}
