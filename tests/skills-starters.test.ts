import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { bundle, rig, type Rig, skillText } from './support/skills-store'

let r: Rig
afterEach(() => rmSync(r.root, { recursive: true, force: true }))

describe('starter skills', () => {
  it('AC-4.1 first run copies every starter, basic on and the rest off', async () => {
    r = rig()
    bundle(r, [{ name: 'write-email', basic: true }, { name: 'meeting-minutes' }, { name: 'using-alma', basic: true }])
    await r.store.syncStarters()
    for (const n of ['write-email', 'meeting-minutes', 'using-alma']) expect(existsSync(join(r.folder, n, 'SKILL.md'))).toBe(true)
    expect(r.state.enabled).toEqual({ 'write-email': true, 'meeting-minutes': false, 'using-alma': true })
    expect(r.state.seeded).toBe(true)
  })

  it('AC-4.2 an upgrade replaces an unedited starter and never an edited one', async () => {
    r = rig()
    bundle(r, [{ name: 'a-one' }, { name: 'b-two' }])
    await r.store.syncStarters()
    writeFileSync(join(r.folder, 'b-two', 'SKILL.md'), skillText('b-two', 'MY EDIT'))
    // the app ships new versions and a new starter
    bundle(r, [{ name: 'a-one', body: 'NEW A' }, { name: 'b-two', body: 'NEW B' }, { name: 'c-three', basic: true }])
    await r.store.syncStarters()
    expect(readFileSync(join(r.folder, 'a-one', 'SKILL.md'), 'utf8')).toContain('NEW A')
    expect(readFileSync(join(r.folder, 'b-two', 'SKILL.md'), 'utf8')).toContain('MY EDIT')
    expect(r.state.enabled['c-three']).toBe(true)
    expect(await r.store.showNewVersion('b-two')).toContain('NEW B')
    await r.store.restoreOriginal('b-two')
    expect(readFileSync(join(r.folder, 'b-two', 'SKILL.md'), 'utf8')).toContain('NEW B')
    // after restoring, an unedited one follows upgrades again
    bundle(r, [{ name: 'a-one' }, { name: 'b-two', body: 'NEWER B' }, { name: 'c-three' }])
    await r.store.syncStarters()
    expect(readFileSync(join(r.folder, 'b-two', 'SKILL.md'), 'utf8')).toContain('NEWER B')
  })

  it('AC-4.3 a deleted starter stays deleted until restore', async () => {
    r = rig()
    bundle(r, [{ name: 'a-one', basic: true }])
    await r.store.syncStarters()
    expect(await r.store.apply({ kind: 'delete', name: 'a-one' }, 'user')).toEqual({ ok: true })
    expect(r.state.starters['a-one']).toEqual({ deleted: true })
    await r.store.syncStarters()
    expect(existsSync(join(r.folder, 'a-one'))).toBe(false)
    await r.store.restoreStarters()
    expect(existsSync(join(r.folder, 'a-one', 'SKILL.md'))).toBe(true)
    expect(r.state.enabled['a-one']).toBe(true)
  })

  it('AC-2.8 on and off live in settings, not in SKILL.md', async () => {
    r = rig()
    bundle(r, [{ name: 'a-one' }])
    await r.store.syncStarters()
    const before = readFileSync(join(r.folder, 'a-one', 'SKILL.md'), 'utf8')
    const { withEnabled } = await import('../src/shared/skills')
    r.state = withEnabled(r.state, 'a-one', true)
    expect(readFileSync(join(r.folder, 'a-one', 'SKILL.md'), 'utf8')).toBe(before)
    expect(r.state.enabled['a-one']).toBe(true)
    expect(r.state.enabled['never-heard-of']).toBeUndefined()
  })
})
