import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CompanyEngine, type EngineDeps } from '../src/coordinator/company/engine'
import { CompanyStore } from '../src/coordinator/company/store'
import { defaultSettings } from '../src/shared/defaults'
import { ideaFromProposal, parseProposals } from '../src/shared/simulation'
import type { Company, Settings } from '../src/shared/types'

const three = JSON.stringify([
  { title: 'Mate empresarial', product: 'Mate de algarrobo con el logo grabado', price: '$18.000 por unidad', audience: 'Empresas de Corrientes' },
  { title: 'Llavero de egresados', product: 'Llaveros de MDF con nombre y año', price: '$4.500', audience: 'Colegios secundarios' },
  { title: 'Tabla para asado', product: 'Tabla grabada con frase', price: '$22.000', audience: 'Regalos del Día del Padre' }
])

function setup(answer: string, budgetUsd = 0) {
  const company: Company = {
    id: 'taller',
    name: 'Taller Láser',
    mission: 'Grabado láser en Corrientes',
    goals: 'Vender regalos personalizados',
    vault: join(tmpdir(), 'taller-vault'),
    color: '#000',
    budgetUsd,
    members: [
      { id: 'dir', title: 'Dirección general', reportsTo: null, collaborates: [], budgetUsd: 0 },
      { id: 'mkt', title: 'Marketing', reportsTo: 'dir', collaborates: [], budgetUsd: 0 }
    ],
    email: { address: '', imapHost: '', imapPort: 993, smtpHost: '', smtpPort: 465 },
    whatsapp: false,
    createdAt: 0
  }
  const settings: Settings = { ...defaultSettings(), companies: [company] }
  const runs: { member: string; prompt: string; noAsk?: boolean }[] = []
  const store = new CompanyStore(mkdtempSync(join(tmpdir(), 'alma-propose-')))
  const deps: EngineDeps = {
    settings: () => settings,
    store,
    runMember: (_c, member, _title, prompt, options) => {
      runs.push({ member, prompt, noAsk: options?.noAsk })
      return { threadId: 'th', done: Promise.resolve(answer) }
    },
    complete: async () => ({ text: '' }),
    writeNote: async () => {},
    notify: () => {},
    emit: () => {}
  }
  settings.agents = [...settings.agents, ...company.members.map((m) => ({ ...settings.agents[0], id: m.id, name: m.title, companyId: company.id }))]
  return { company, engine: new CompanyEngine(deps), runs, store }
}

describe('076 US-5 the company proposes what to simulate', () => {
  it('AC-6.1 BR-15 the head runs once, without asking, with the mission and goals, and three proposals come back', async () => {
    const { company, engine, runs } = setup(`Acá van:\n${three}`)
    const proposals = await engine.proposeIdeas(company)
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ member: 'dir', noAsk: true })
    expect(runs[0].prompt).toContain('Grabado láser en Corrientes')
    expect(runs[0].prompt).toContain('Vender regalos personalizados')
    expect(parseProposals(proposals)?.map((p) => p.title)).toEqual(['Mate empresarial', 'Llavero de egresados', 'Tabla para asado'])
  })

  it('AC-6.3 over the monthly budget nothing runs and the reason comes back', async () => {
    const { company, engine, runs, store } = setup(three, 1)
    store.addSpend(company.id, 'dir', 2)
    await expect(engine.proposeIdeas(company)).rejects.toThrow(/USD 1/)
    expect(runs).toHaveLength(0)
  })

  it('BR-17 AC-6.4 exactly three proposals, each with title, product, price and audience; anything else is unreadable', () => {
    expect(parseProposals(three)).toHaveLength(3)
    const list = JSON.parse(three) as Record<string, string>[]
    expect(parseProposals(JSON.stringify(list.slice(0, 2)))).toBeNull()
    expect(parseProposals(JSON.stringify([...list.slice(0, 2), { ...list[2], price: '' }]))).toBeNull()
    expect(parseProposals('no hay ideas')).toBeNull()
  })

  it('AC-6.2 a picked proposal becomes the idea text, whole, with its price and audience', () => {
    const [first] = parseProposals(three) ?? []
    expect(ideaFromProposal(first, 'es')).toBe('Mate empresarial: Mate de algarrobo con el logo grabado. Precio: $18.000 por unidad. Público: Empresas de Corrientes.')
  })
})
