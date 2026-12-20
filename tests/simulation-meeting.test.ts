import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CompanyEngine, type EngineDeps } from '../src/coordinator/company/engine'
import { CompanyStore } from '../src/coordinator/company/store'
import { defaultSettings } from '../src/shared/defaults'
import { canTakeToMeeting, type Simulation } from '../src/shared/simulation'
import type { Company, Settings } from '../src/shared/types'

const flush = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms))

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
      { id: 'mkt', title: 'Marketing', reportsTo: 'dir', collaborates: [], budgetUsd: 0 },
      { id: 'prod', title: 'Producción', reportsTo: 'dir', collaborates: [], budgetUsd: 0 }
    ],
    email: { address: '', imapHost: '', imapPort: 993, smtpHost: '', smtpPort: 465 },
    whatsapp: false,
    createdAt: 0
  }
  const settings: Settings = { ...defaultSettings(), companies: [company] }
  const prompts: string[] = []
  const notes: Record<string, string> = {}
  const deps: EngineDeps = {
    settings: () => settings,
    store: new CompanyStore(mkdtempSync(join(tmpdir(), 'alma-simmeet-'))),
    runMember: () => ({ threadId: 'th', done: Promise.resolve('preparado') }),
    complete: async (_p, _s, prompt) => {
      prompts.push(prompt)
      return prompt.includes('Return {')
        ? { text: JSON.stringify({ summary: 'Hablamos', decisions: ['Bajar a $16.000'], actions: [], revisedIdea: 'Regalos corporativos con logo a $16.000 por unidad desde 20 unidades, con muestra gratis. Público: empresas de Corrientes.' }) }
        : { text: 'opino' }
    },
    writeNote: async (_c, path, content) => {
      notes[path] = content
    },
    notify: () => {},
    emit: () => {}
  }
  settings.agents = [...settings.agents, ...company.members.map((m) => ({ ...settings.agents[0], id: m.id, name: m.title, companyId: company.id }))]
  return { company, engine: new CompanyEngine(deps), prompts, notes }
}

const sim = (over: Partial<Simulation> = {}): Simulation => ({
  id: 's1',
  companyId: 'taller',
  idea: 'Regalos corporativos con logo a $18.000',
  notes: [],
  settings: { people: 3, rounds: 2, capUsd: 0.2, model: { provider: 'anthropic', model: 'claude-haiku-5-5' } },
  personas: [],
  posts: [],
  facts: [],
  skipped: [],
  status: 'done',
  round: 2,
  spentUsd: 0,
  startedAt: 0,
  reportPath: 'Simulaciones/2026-12-18 2104 Regalos.md',
  ...over
})

describe('076 US-6 a simulation goes to a company meeting', () => {
  it('AC-7.2 BR-18 only a finished, stopped or capped run with a report can go to a meeting', () => {
    expect(canTakeToMeeting(sim())).toBe(true)
    expect(canTakeToMeeting(sim({ status: 'capped' }))).toBe(true)
    expect(canTakeToMeeting(sim({ status: 'running' }))).toBe(false)
    expect(canTakeToMeeting(sim({ reportPath: undefined }))).toBe(false)
    expect(canTakeToMeeting(sim({ status: 'failed' }))).toBe(false)
  })

  it('AC-7.1 BR-19 the meeting has every member, the head chairs, no preparation, and the agenda points to the report', () => {
    const { company, engine } = setup()
    const meeting = engine.simulationMeeting(company, sim())
    expect(meeting.participants.sort()).toEqual(['dir', 'mkt', 'prod'])
    expect(meeting.chair).toBe('dir')
    expect(meeting.prepHours).toBe(0)
    expect(meeting.simulationId).toBe('s1')
    expect(meeting.agenda.join(' ')).toContain('Simulaciones/2026-12-18 2104 Regalos.md')
    expect(meeting.status).not.toBe('scheduled')
  })

  it('AC-7.2 a run that cannot go to a meeting is refused', () => {
    const { company, engine } = setup()
    expect(() => engine.simulationMeeting(company, sim({ status: 'running' }))).toThrow()
  })

  it('AC-7.3 BR-20 the minutes add the adjusted idea, asked from the original one', async () => {
    const { company, engine, prompts, notes } = setup()
    const meeting = engine.simulationMeeting(company, sim())
    for (let i = 0; i < 50 && meeting.status !== 'done'; i++) await flush()
    expect(meeting.status).toBe('done')
    const minutesAsk = prompts.find((p) => p.includes('Return {')) ?? ''
    expect(minutesAsk).toContain('Regalos corporativos con logo a $18.000')
    expect(minutesAsk).toContain('revisedIdea')
    expect(meeting.revisedIdea).toContain('$16.000')
    expect(notes[meeting.minutesPath as string]).toContain('$16.000 por unidad desde 20 unidades')
  })
})
