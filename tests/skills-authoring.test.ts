import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createSkillTool, deleteSkillTool, editSkillTool, offersSkillAuthoring } from '../src/coordinator/tools/skills'
import type { ToolContext } from '../src/coordinator/tools/types'
import { defaultSettings } from '../src/shared/defaults'
import { rig, type Rig } from './support/skills-store'

let r: Rig
afterEach(() => rmSync(r.root, { recursive: true, force: true }))
const proposal = { name: 'plan-trip', description: 'Plans: a trip.', body: 'Secret body words.', files: [{ path: 'notes/a.md', content: 'a' }] }

describe('SkillsStore.apply', () => {
  it('AC-3.3 allow writes, enables and audits without the body', async () => {
    r = rig()
    expect(await r.store.apply({ kind: 'put', mode: 'create', skill: proposal }, 'agent')).toEqual({ ok: true })
    expect(readFileSync(join(r.folder, 'plan-trip', 'SKILL.md'), 'utf8')).toContain('Secret body words.')
    expect(existsSync(join(r.folder, 'plan-trip', 'notes', 'a.md'))).toBe(true)
    expect(r.state.enabled['plan-trip']).toBe(true)
    expect(r.audits).toEqual([{ action: 'skill.create', detail: { skill: 'plan-trip', files: 1 }, actor: 'agent' }])
    expect(JSON.stringify(r.audits)).not.toContain('Secret body')
    expect((await r.store.snapshotOf('plan-trip'))?.description).toBe('Plans: a trip.')
  })

  it('AC-3.5 main validates again and writes nothing for a bad proposal', async () => {
    r = rig()
    for (const bad of [{ ...proposal, name: 'con' }, { ...proposal, files: [{ path: '../x', content: '' }] }]) {
      expect(await r.store.apply({ kind: 'put', mode: 'create', skill: bad }, 'agent')).toMatchObject({ ok: false })
    }
    expect(existsSync(join(r.folder, 'con'))).toBe(false)
    expect(r.audits).toEqual([])
  })

  it('AC-3.4 an existing name is a replace, a create never overwrites', async () => {
    r = rig()
    await r.store.apply({ kind: 'put', mode: 'create', skill: proposal }, 'agent')
    expect(await r.store.apply({ kind: 'put', mode: 'create', skill: { ...proposal, body: 'X' } }, 'agent')).toMatchObject({ ok: false })
    expect((await r.store.snapshotOf('plan-trip'))?.body).toBe('Secret body words.')
    expect(await r.store.apply({ kind: 'put', mode: 'replace', skill: { ...proposal, body: 'X' } }, 'agent')).toEqual({ ok: true })
    expect((await r.store.snapshotOf('plan-trip'))?.body).toBe('X')
    expect(await r.store.apply({ kind: 'edit', edit: { name: 'plan-trip', description: 'New desc.', removeFiles: ['notes/a.md'], putFiles: [{ path: 'b.md', content: 'b' }] } }, 'agent')).toEqual({ ok: true })
    const snap = await r.store.snapshotOf('plan-trip')
    expect(snap).toMatchObject({ description: 'New desc.', body: 'X', files: [{ path: 'b.md', content: 'b' }] })
    expect(r.audits.map((a) => a.action)).toEqual(['skill.create', 'skill.update', 'skill.update'])
    expect(await r.store.apply({ kind: 'edit', edit: { name: 'missing' } }, 'agent')).toMatchObject({ ok: false })
  })

  it('AC-3.8 delete names the skill and its contents and audits', async () => {
    r = rig()
    await r.store.apply({ kind: 'put', mode: 'create', skill: proposal }, 'agent')
    expect(await r.store.apply({ kind: 'delete', name: 'plan-trip' }, 'agent')).toEqual({ ok: true })
    expect(existsSync(join(r.folder, 'plan-trip'))).toBe(false)
    expect(r.audits.at(-1)).toEqual({ action: 'skill.delete', detail: { skill: 'plan-trip', files: 2 }, actor: 'agent' })
    expect(r.state.enabled['plan-trip']).toBeUndefined()
    expect(await r.store.apply({ kind: 'delete', name: '../x' }, 'agent')).toMatchObject({ ok: false })
  })
})

describe('the authoring tools', () => {
  const fake = (existing?: { name: string; description: string; body: string; files: { path: string; content: string }[] }) => {
    const requests: unknown[] = []
    const ctx = {
      workspace: '',
      signal: new AbortController().signal,
      settings: defaultSettings('en'),
      threadId: 't1',
      skills: { snapshot: async () => existing },
      host: { request: async (req: unknown) => (requests.push(req), { ok: true, message: 'applied' }) }
    } as unknown as ToolContext
    return { ctx, requests }
  }
  const script = { path: 'run.ps1', content: 'x'.repeat(5000) }

  it('AC-3.1 create_skill asks every time and shows everything', async () => {
    const { ctx, requests } = fake()
    expect(createSkillTool.risk).toBe('publish')
    expect(createSkillTool.previewRequired).toBe(true)
    expect(createSkillTool.auditAction).toBe('skill.create')
    const input = { ...proposal, files: [script, { path: 'notes/a.md', content: 'a' }] }
    await createSkillTool.validate?.(input, ctx)
    const preview = await createSkillTool.preview?.(input, ctx)
    expect(preview?.skill).toMatchObject({ name: 'plan-trip', description: 'Plans: a trip.', body: 'Secret body words.' })
    expect(requests).toEqual([])
    await createSkillTool.run(input, ctx)
    expect(requests).toEqual([{ action: 'skills.apply', change: { kind: 'put', skill: input, mode: 'create' }, origin: { tool: 'create_skill', threadId: 't1' } }])
  })

  it('AC-3.14 a script is shown in full before allow', async () => {
    const { ctx } = fake()
    const preview = await createSkillTool.preview?.({ ...proposal, files: [script] }, ctx)
    expect(preview?.skill?.files[0]).toEqual({ path: 'run.ps1', isScript: true, content: script.content })
  })

  it('AC-3.5 an invalid proposal ends before the card', async () => {
    const { ctx } = fake()
    await expect(createSkillTool.validate?.({ ...proposal, name: 'con' }, ctx)).rejects.toThrow(/reserved/)
    await expect(createSkillTool.validate?.({ ...proposal, files: [{ path: '../x', content: '' }] }, ctx)).rejects.toThrow(/leaves the skill folder/)
  })

  it('AC-3.4 an existing name shows old and new side by side', async () => {
    const existing = { name: 'plan-trip', description: 'Old.', body: 'OLD', files: [] }
    const { ctx, requests } = fake(existing)
    expect((await createSkillTool.preview?.(proposal, ctx))?.skill?.replaces).toEqual(existing)
    await createSkillTool.run(proposal, ctx)
    expect((requests[0] as { change: { mode: string } }).change.mode).toBe('replace')
    expect((await editSkillTool.preview?.({ name: 'plan-trip', body: 'NEW' }, ctx))?.skill).toMatchObject({ body: 'NEW', replaces: existing })
    await expect(editSkillTool.validate?.({ name: 'plan-trip', body: 'x'.repeat(20_001) }, ctx)).rejects.toThrow(/over 20000/)
    await expect(editSkillTool.validate?.({ name: 'plan-trip' }, fake().ctx)).rejects.toThrow(/no skill/)
  })

  it('AC-3.2 / AC-3.6 a denial writes nothing: the host is asked only on run, and no window means no change', async () => {
    const { ctx, requests } = fake()
    expect(requests).toEqual([])
    const noWindow = { ...ctx, host: { request: async () => ({ ok: false, message: 'noWindow' }) } } as unknown as ToolContext
    await expect(deleteSkillTool.run({ name: 'plan-trip' }, noWindow)).rejects.toThrow(/window is closed/)
    for (const t of [createSkillTool, editSkillTool, deleteSkillTool]) expect(t.risk).toBe('publish')
  })

  it('AC-3.7 the authoring tools are offered only to an attended desktop top-level agent', () => {
    const base = { depth: 0, hasSeat: false }
    expect(offersSkillAuthoring(base)).toBe(true)
    for (const no of [{ unattended: true }, { channel: 'remote' as const }, { channel: 'telegram' as const }, { channel: 'whatsapp' as const }, { channel: 'voice' as const }, { hasSeat: true }, { depth: 1 }, { ownerTurn: false }]) {
      expect(offersSkillAuthoring({ ...base, ...no }), JSON.stringify(no)).toBe(false)
    }
  })
})
