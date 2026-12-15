import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { rig, type Rig, skillText } from './support/skills-store'

let r: Rig
afterEach(() => rmSync(r.root, { recursive: true, force: true }))
const enc = (s: string): Uint8Array => new TextEncoder().encode(s)
const zip = (files: Record<string, string>): string => {
  const path = join(r.root, `in-${Math.random().toString(36).slice(2)}.zip`)
  writeFileSync(path, zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, enc(v)]))))
  return path
}
const tempLeft = (): string[] => (existsSync(join(r.root, 'tmp')) ? readdirSync(join(r.root, 'tmp')) : [])

describe('import', () => {
  it('AC-3.9 nothing is copied before the review', async () => {
    r = rig()
    const review = await r.store.review({ kind: 'zip', path: zip({ 'my-skill/SKILL.md': skillText('my-skill'), 'my-skill/run.ps1': 'Write-Host hi' }) })
    if ('ok' in review) throw new Error('refused')
    expect(review.scripts).toEqual(['run.ps1'])
    expect(review.view.files.find((f) => f.path === 'run.ps1')).toMatchObject({ isScript: true, content: 'Write-Host hi' })
    expect(existsSync(r.folder) ? readdirSync(r.folder) : []).toEqual([])
    // a folder import is the same
    const src = join(r.root, 'src-skill')
    mkdirSync(src)
    writeFileSync(join(src, 'SKILL.md'), skillText('src-skill'))
    const second = await r.store.review({ kind: 'folder', path: src })
    expect('reviewId' in second).toBe(true)
    expect(existsSync(r.folder) ? readdirSync(r.folder) : []).toEqual([])
  })

  it('AC-3.10 confirm saves the skill off and audits skill.import', async () => {
    r = rig()
    const review = await r.store.review({ kind: 'zip', path: zip({ 'SKILL.md': skillText('top-level'), 'notes/a.md': 'a' }) }, 'top-level')
    if ('ok' in review) throw new Error('refused')
    expect(await r.store.confirmImport(review.reviewId, 'create')).toEqual({ ok: true })
    expect(existsSync(join(r.folder, 'top-level', 'notes', 'a.md'))).toBe(true)
    expect(r.state.enabled['top-level']).toBe(false)
    expect(r.state.imported).toEqual(['top-level'])
    expect(r.audits).toEqual([{ action: 'skill.import', detail: { skill: 'top-level', files: 1 }, actor: 'user' }])
    expect(tempLeft()).toEqual([])
  })

  it('AC-3.12 a name that exists asks rename or replace and never overwrites silently', async () => {
    r = rig()
    await r.store.apply({ kind: 'put', mode: 'create', skill: { name: 'my-skill', description: 'Old.', body: 'OLD' } }, 'user')
    const make = async (): Promise<string> => {
      const review = await r.store.review({ kind: 'zip', path: zip({ 'my-skill/SKILL.md': skillText('my-skill', 'NEW') }) })
      if ('ok' in review) throw new Error('refused')
      expect(review.conflict?.body).toBe('OLD')
      expect(review.view.replaces?.body).toBe('OLD')
      return review.reviewId
    }
    const id = await make()
    expect(await r.store.confirmImport(id, 'create')).toMatchObject({ ok: false })
    expect(await r.store.confirmImport(id, 'rename', 'my-skill-2')).toEqual({ ok: true })
    expect((await r.store.snapshotOf('my-skill'))?.body).toBe('OLD')
    expect((await r.store.snapshotOf('my-skill-2'))?.body).toBe('NEW')
    expect(await r.store.confirmImport(await make(), 'replace')).toEqual({ ok: true })
    expect((await r.store.snapshotOf('my-skill'))?.body).toBe('NEW')
  })

  it('AC-3.11 the temp folder is removed', async () => {
    r = rig()
    const hostile: Record<string, string>[] = [
      { 'SKILL.md': skillText('x'), '../evil.txt': 'x' },
      { 'SKILL.md': skillText('x'), '/abs.txt': 'x' },
      { 'SKILL.md': skillText('x'), 'C:\\drive.txt': 'x' },
      { 'notes.md': 'no skill file' },
      { 'SKILL.md': skillText('x'), 'a.md': 'x', 'A.md': 'y' },
      { 'SKILL.md': skillText('x'), ...Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`f${i}.md`, 'x'])) }
    ]
    for (const files of hostile) {
      const result = await r.store.review({ kind: 'zip', path: zip(files) })
      expect('ok' in result && result.ok === false, JSON.stringify(Object.keys(files).slice(0, 3))).toBe(true)
    }
    const bomb = zip({ 'SKILL.md': skillText('x'), 'big.txt': 'a'.repeat(300_000) })
    expect(await r.store.review({ kind: 'zip', path: bomb })).toMatchObject({ ok: false })
    expect(tempLeft()).toEqual([])
    expect(existsSync(r.folder) ? readdirSync(r.folder) : []).toEqual([])
    // discarding a good review removes its folder too
    const good = await r.store.review({ kind: 'zip', path: zip({ 'a-skill/SKILL.md': skillText('a-skill') }) })
    expect(tempLeft()).toHaveLength(1)
    if (!('ok' in good)) await r.store.discardReview(good.reviewId)
    expect(tempLeft()).toEqual([])
  })
})
