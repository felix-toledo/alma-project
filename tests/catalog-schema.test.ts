import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CatalogSchema, catalogIssues, type CatalogEntry } from '../src/shared/mcp-catalog'

const bundled = CatalogSchema.parse(JSON.parse(readFileSync(join(__dirname, '../resources/mcp-catalog.json'), 'utf8')))
const base: CatalogEntry = { id: 'x', title: 'X', group: 'data', tier: 'ready', summary: 's', transport: { type: 'stdio', command: 'npx', args: ['-y', 'pkg@1.2.3'] }, source: 'https://example.com', verifiedOn: '2026-12-10' }
const issues = (over: Partial<CatalogEntry>): string[] => catalogIssues({ entries: [{ ...base, ...over }] })

describe('the bundled catalog', () => {
  it('a logo is a bundled svg file name, and every bundled entry logo exists on disk', () => {
    expect(CatalogSchema.safeParse({ entries: [{ ...base, logo: 'x.svg' }] }).success).toBe(true)
    for (const bad of ['https://x.com/a.svg', '../a.svg', 'a.png']) expect(CatalogSchema.safeParse({ entries: [{ ...base, logo: bad }] }).success, bad).toBe(false)
    for (const e of bundled.entries) if (e.logo) expect(existsSync(join(__dirname, '../src/renderer/src/assets/catalog-logos', e.logo)), e.id).toBe(true)
  })

  it('AC-5.6 every bundled entry passes the catalog lint', () => {
    expect(catalogIssues(bundled)).toEqual([])
    expect(bundled.entries).toHaveLength(13)
    expect(bundled.entries.filter((e) => e.group === 'productivity')).toHaveLength(5)
    expect(new Set(bundled.entries.map((e) => e.tier))).toEqual(new Set(['ready', 'login', 'token', 'own-app']))
    for (const e of bundled.entries) expect(e.id, e.id).not.toMatch(/postgres|onedrive|sharepoint/)
  })

  it('AC-5.6 the lint itself rejects what it should', () => {
    expect(issues({})).toEqual([])
    for (const bad of ['latest', '^1.2.3', '1.x', '1.2', '~1.2.3']) expect(issues({ transport: { type: 'stdio', command: 'npx', args: ['-y', `pkg@${bad}`] } }), bad).not.toEqual([])
    expect(issues({ transport: { type: 'stdio', command: 'npx', args: ['-y', 'pkg'] } })).not.toEqual([])
    expect(issues({ transport: { type: 'http', url: 'http://insecure.example/mcp' } })).not.toEqual([])
    expect(issues({ verifiedOn: '' })).not.toEqual([])
    expect(issues({ source: 'ftp://x' })).not.toEqual([])
    for (const id of ['postgres', 'onedrive-files', 'sharepoint']) expect(issues({ id }), id).not.toEqual([])
    expect(issues({ tier: 'token' })).not.toEqual([])
    expect(issues({ tier: 'own-app' })).not.toEqual([])
    expect(issues({ exclusiveWith: ['nope'] })).not.toEqual([])
    expect(catalogIssues({ entries: [base, base] })).toContain('x: duplicate id')
  })
})
