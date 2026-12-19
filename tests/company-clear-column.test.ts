import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CompanyEngine, type EngineDeps } from '../src/coordinator/company/engine'
import { CompanyStore } from '../src/coordinator/company/store'
import { defaultSettings } from '../src/shared/defaults'
import type { Company, Settings } from '../src/shared/types'

function setup() {
  const company: Company = {
    id: 'taller',
    name: 'Taller Láser',
    mission: 'Grabado láser',
    goals: 'Vender',
    vault: join(tmpdir(), 'taller-vault'),
    color: '#000',
    budgetUsd: 0,
    members: [
      { id: 'dir', title: 'Dirección general', reportsTo: null, collaborates: [], budgetUsd: 0 },
      { id: 'mkt', title: 'Marketing', reportsTo: 'dir', collaborates: [], budgetUsd: 0 }
    ],
    email: { address: '', imapHost: '', imapPort: 993, smtpHost: '', smtpPort: 465 },
    whatsapp: false,
    createdAt: 0
  }
  const settings: Settings = { ...defaultSettings(), companies: [company] }
  const deps: EngineDeps = {
    settings: () => settings,
    store: new CompanyStore(mkdtempSync(join(tmpdir(), 'alma-clear-'))),
    runMember: () => ({ threadId: 'th', done: new Promise(() => {}) }),
    complete: async () => ({ text: '' }),
    writeNote: async () => {},
    notify: () => {},
    emit: () => {}
  }
  settings.agents = [...settings.agents, ...company.members.map((m) => ({ ...settings.agents[0], id: m.id, name: m.title, companyId: company.id }))]
  const engine = new CompanyEngine(deps)
  const add = (title: string, status: 'todo' | 'blocked' | 'done'): string => {
    const task = engine.createTask(company, { title, description: '', assignee: 'user', createdBy: 'user' })
    task.status = status
    return task.id
  }
  return { company, engine, add }
}

describe('clear a board column (spec 069)', () => {
  it('AC-1.3 deletes every task of that column and only those, and says how many', () => {
    const { company, engine, add } = setup()
    add('WhatsApp', 'blocked')
    add('Instagram', 'blocked')
    const kept = [add('Plantilla', 'done'), add('Troquel', 'todo')]
    expect(engine.clearColumn(company, 'blocked')).toBe(2)
    expect(engine.snapshot(company.id).tasks.map((t) => t.id).sort()).toEqual([...kept].sort())
  })

  it('AC-1.4 an empty column changes nothing and counts 0', () => {
    const { company, engine, add } = setup()
    add('Plantilla', 'done')
    const before = engine.snapshot(company.id).activity.length
    expect(engine.clearColumn(company, 'review')).toBe(0)
    expect(engine.snapshot(company.id).tasks).toHaveLength(1)
    expect(engine.snapshot(company.id).activity).toHaveLength(before)
  })

  it('AC-1.5 one activity line by the person says how many tasks of which column were cleared', () => {
    const { company, engine, add } = setup()
    add('WhatsApp', 'blocked')
    add('Instagram', 'blocked')
    const before = engine.snapshot(company.id).activity.length
    engine.clearColumn(company, 'blocked')
    const lines = engine.snapshot(company.id).activity.slice(before)
    expect(lines).toHaveLength(1)
    expect(lines[0].actor).toBe('user')
    expect(lines[0].text).toMatch(/2/)
    expect(lines[0].text.toLowerCase()).toMatch(/trabada|blocked/)
  })
})
