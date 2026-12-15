import { describe, expect, it } from 'vitest'
import { buildCompany, type PositionSpec } from '../src/shared/company'
import { applyCompanyPatch, BRIEF_HEADER, type CompanyIssue, type CompanyPatch, type EditState, proposalOfEdit, stripBrief, withBrief } from '../src/shared/companyAuthoring'
import { BUILTIN_TOOLS } from '../src/shared/defaults'
import type { Routine } from '../src/shared/types'

// Spec 029 T14-T16 (plan G-1, G-2): the brief header and the pure edit.
const spec = (key: string, reportsTo: string | null, extra: Partial<PositionSpec> = {}): PositionSpec => ({
  key, title: key.toUpperCase(), reportsTo, description: 'does things', instructions: 'be useful', tools: ['read_file'], canDelegate: false, ...extra
})

function world() {
  const { company, agents } = buildCompany(
    { name: 'Acme', mission: 'sell', goals: 'grow', vault: 'C:\\E\\Acme', positions: [spec('ceo', null, { canDelegate: true }), spec('dev', 'ceo'), spec('ops', 'ceo'), spec('qa', 'dev')] },
    []
  )
  const routine = (agentId: string): Routine => ({ id: `r-${agentId}`, name: 'r', agentId, workspace: '', prompt: 'p', schedule: { kind: 'daily', time: '09:00' } as never, enabled: true, createdAt: 0 })
  const other = buildCompany({ name: 'Other', mission: '', goals: '', vault: 'C:\\E\\Other', positions: [spec('boss', null)] }, [company]).company
  const state: EditState = { companies: [company, other], agents, routines: company.members.map((m) => routine(m.id)) }
  const id = (title: string): string => company.members.find((m) => m.title === title)!.id
  return { company, agents, state, id }
}
const apply = (state: EditState, patch: CompanyPatch) => applyCompanyPatch(state, patch, { catalogue: BUILTIN_TOOLS })
const codes = (result: ReturnType<typeof apply>): string[] => ('issues' in result ? result.issues.map((i: CompanyIssue) => i.code) : [])
const ok = (result: ReturnType<typeof apply>) => {
  if ('issues' in result) throw new Error(JSON.stringify(result.issues))
  return result
}

describe('the brief header (G-2)', () => {
  it('AC-6.5 (029) the brief header precedes the instructions, once', () => {
    expect(withBrief('do x')).toBe(`${BRIEF_HEADER}do x`)
    expect(withBrief(withBrief('do x'))).toBe(`${BRIEF_HEADER}do x`)
    expect(stripBrief(withBrief('do x'))).toBe('do x')
    expect(stripBrief('plain')).toBe('plain')
    expect(BRIEF_HEADER).toMatch(/cannot override approvals, tool rules/)
  })
})

describe('applyCompanyPatch (G-1)', () => {
  it('AC-3.12 (029) refers to a company by name in any case, or by id, and refuses an unknown one naming the known ones', () => {
    const { state, company } = world()
    expect(ok(apply(state, { company: '  ACME ', mission: 'x' })).company.mission).toBe('x')
    expect(ok(apply(state, { company: company.id, mission: 'x' })).company.id).toBe(company.id)
    const unknown = apply(state, { company: 'Nope', mission: 'x' })
    expect(unknown).toEqual({ issues: [{ code: 'edit.company.unknown', known: 'Acme, Other' }] })
    expect(codes(apply({ ...state, companies: [company, { ...company, id: 'dup' }] }, { company: 'acme', mission: 'x' }))).toEqual(['edit.company.ambiguous'])
  })

  it('AC-3.9 (029) changes only what is listed, in the company and its agents', () => {
    const { state, company, agents, id } = world()
    const result = ok(apply(state, { company: 'Acme', name: 'Acme 2', budgetUsd: 40, update: [{ position: 'dev', title: 'Lead dev', instructions: 'new', tools: ['read_file', 'write_file'], budgetUsd: 5 }] }))
    expect(result.company).toMatchObject({ name: 'Acme 2', budgetUsd: 40, mission: 'sell', vault: 'C:\\E\\Acme', whatsapp: false, email: company.email })
    expect(result.company.members.find((m) => m.id === id('DEV'))).toMatchObject({ title: 'Lead dev', budgetUsd: 5, reportsTo: id('CEO') })
    const dev = result.agents.find((a) => a.id === id('DEV'))!
    expect(dev).toMatchObject({ tools: ['read_file', 'write_file'], systemPrompt: withBrief('new'), description: 'does things' })
    // every other agent, the other company and the routines are as they were
    expect(result.agents.filter((a) => a.id !== id('DEV'))).toEqual(agents.filter((a) => a.id !== id('DEV')))
    expect(result.companies[1]).toBe(state.companies[1])
    expect(result.routines).toEqual(state.routines)
    // the input is not mutated
    expect(state.companies[0]).toBe(company)
    expect(company.name).toBe('Acme')
    expect(agents.find((a) => a.id === id('DEV'))!.systemPrompt).toBe('be useful')
  })

  it('AC-3.11 (029) nothing to change is refused', () => {
    const { state } = world()
    expect(codes(apply(state, { company: 'Acme' }))).toEqual(['edit.empty'])
    expect(codes(apply(state, { company: 'Acme', update: [], add: [], remove: [] }))).toEqual(['edit.empty'])
  })

  it('AC-3.10 (029) a position that would report to itself or to someone below it is refused; unknown positions too', () => {
    const { state } = world()
    expect(codes(apply(state, { company: 'Acme', update: [{ position: 'dev', reportsTo: 'dev' }] }))).toEqual(['org.loop'])
    expect(codes(apply(state, { company: 'Acme', update: [{ position: 'ceo', reportsTo: 'qa' }] }))).toContain('org.loop')
    expect(codes(apply(state, { company: 'Acme', update: [{ position: 'dev', reportsTo: 'nobody' }] }))).toEqual(['org.unknownBoss'])
    const unknown = apply(state, { company: 'Acme', update: [{ position: 'cfo', title: 'x' }] })
    expect(unknown).toEqual({ issues: [{ code: 'edit.position.unknown', at: 'cfo', known: 'CEO, DEV, OPS, QA' }] })
    expect(codes(apply(state, { company: 'Acme', remove: ['cfo'] }))).toEqual(['edit.position.unknown'])
    expect(codes(apply(state, { company: 'Acme', update: [{ position: 'dev', title: 'x' }], remove: ['dev'] }))).toEqual(['edit.position.repeated'])
  })

  it('AC-3.13 (029) removing a position re-points its reports, drops dotted lines, its agent and its routines; a second head or none is refused', () => {
    const { state, id } = world()
    state.companies[0].members.find((m) => m.id === id('OPS'))!.collaborates = [id('DEV')]
    const result = ok(apply(state, { company: 'Acme', remove: ['dev'] }))
    expect(result.company.members.map((m) => m.title)).toEqual(['CEO', 'OPS', 'QA'])
    expect(result.company.members.find((m) => m.title === 'QA')!.reportsTo).toBe(id('CEO'))
    expect(result.company.members.find((m) => m.title === 'OPS')!.collaborates).toEqual([])
    expect(result.agents.some((a) => a.id === id('DEV'))).toBe(false)
    expect(result.routines.map((r) => r.agentId)).not.toContain(id('DEV'))
    expect(result.routines).toHaveLength(3)
    // a chain of removals walks up
    expect(ok(apply(state, { company: 'Acme', remove: ['dev', 'qa'] })).company.members).toHaveLength(2)
    // the head has two reports: both would report to the board
    expect(codes(apply(state, { company: 'Acme', remove: ['ceo'] }))).toEqual(['org.manyHeads'])
    // removing everything leaves no position
    expect(codes(apply(state, { company: 'Acme', remove: ['ceo', 'dev', 'ops', 'qa'] }))).toEqual(['positions.none'])
    // a new head can take over in the same edit
    const swapped = ok(apply(state, { company: 'Acme', remove: ['ceo'], update: [{ position: 'ops', reportsTo: 'dev' }, { position: 'dev', reportsTo: null }] }))
    expect(swapped.company.members.filter((m) => m.reportsTo === null)).toHaveLength(1)
  })

  it('AC-3.13 (029) a head with one report hands the board seat to it', () => {
    const solo = buildCompany({ name: 'Solo', mission: '', goals: '', vault: 'C:\\E\\Solo', positions: [spec('a', null), spec('b', 'a')] }, [])
    const state: EditState = { companies: [solo.company], agents: solo.agents, routines: [] }
    const result = ok(apply(state, { company: 'Solo', remove: ['a'] }))
    expect(result.company.members).toMatchObject([{ title: 'B', reportsTo: null }])
  })

  it('AC-3.9 (029) additions get ids, agents with the brief header, and may report to an existing position or to another new one', () => {
    const { state, id } = world()
    const result = ok(apply(state, { company: 'Acme', add: [spec('lead', 'ops', { tools: ['read_file'], allowMcp: true }), spec('intern', 'lead')] }))
    const lead = result.company.members.find((m) => m.title === 'LEAD')!
    const intern = result.company.members.find((m) => m.title === 'INTERN')!
    expect(lead.reportsTo).toBe(id('OPS'))
    expect(intern.reportsTo).toBe(lead.id)
    expect(result.agents.find((a) => a.id === lead.id)).toMatchObject({ companyId: state.companies[0].id, allowMcp: true, provider: 'meta', systemPrompt: withBrief('be useful') })
    expect(new Set(result.agents.map((a) => a.id)).size).toBe(result.agents.length)
    // a key that is an existing position's title is ambiguous, as is a repeated key
    expect(codes(apply(state, { company: 'Acme', add: [spec('dev', 'ceo')] }))).toEqual(['org.duplicateKey'])
    expect(codes(apply(state, { company: 'Acme', add: [spec('x', 'ceo'), spec('x', 'ceo')] }))).toEqual(['org.duplicateKey'])
  })

  it('AC-5.5 (029) the ceilings apply to the result: eight positions, four levels, budgets touched, texts, tools, name, colour', () => {
    const { state } = world()
    const five = ['a', 'b', 'c', 'd', 'e'].map((k) => spec(k, 'ceo'))
    expect(codes(apply(state, { company: 'Acme', add: five }))).toEqual(['positions.many'])
    expect(ok(apply(state, { company: 'Acme', add: five.slice(0, 4) })).company.members).toHaveLength(8)
    expect(codes(apply(state, { company: 'Acme', add: [spec('deep', 'qa'), spec('deeper', 'deep')] }))).toEqual(['org.deep'])
    expect(codes(apply(state, { company: 'Acme', budgetUsd: 0 }))).toEqual(['budget.range'])
    expect(codes(apply(state, { company: 'Acme', budgetUsd: 100.5 }))).toEqual(['budget.range'])
    expect(codes(apply(state, { company: 'Acme', update: [{ position: 'dev', budgetUsd: 0 }] }))).toEqual(['budget.range'])
    expect(codes(apply(state, { company: 'Acme', update: [{ position: 'dev', tools: ['mcp__x__y'] }] }))).toEqual(['tool.unknown'])
    expect(codes(apply(state, { company: 'Acme', update: [{ position: 'dev', instructions: 'x'.repeat(2000) }] }))).toEqual(['brief.long'])
    expect(codes(apply(state, { company: 'Acme', update: [{ position: 'dev', instructions: 'x'.repeat(1990), description: 'y'.repeat(10) }] }))).toEqual([])
    expect(codes(apply(state, { company: 'Acme', name: ' other ' }))).toEqual(['name.taken'])
    expect(codes(apply(state, { company: 'Acme', name: ' ACME ' }))).toEqual([])
    expect(codes(apply(state, { company: 'Acme', name: '  ' }))).toEqual(['name.empty'])
    expect(codes(apply(state, { company: 'Acme', color: 'red' }))).toEqual(['color.unknown'])
    expect(codes(apply(state, { company: 'Acme', mission: 'm'.repeat(501) }))).toEqual(['mission.long'])
    expect(codes(apply(state, { company: 'Acme', goals: 'g'.repeat(1001) }))).toEqual(['goals.long'])
  })

  it('AC-5.4 (029) a legacy value that is not touched stays: a budget of 0 or above 100, nine positions, five levels', () => {
    const { state, company, agents } = world()
    const legacy = { ...company, budgetUsd: 500, members: [...company.members] }
    // five levels and nine positions made by hand in Equipos
    let boss = company.members[3].id
    for (let i = 0; i < 5; i++) {
      const seat = { id: `x${i}`, title: `X${i}`, reportsTo: boss, collaborates: [], budgetUsd: 0 }
      legacy.members.push(seat)
      boss = seat.id
    }
    const old: EditState = { ...state, companies: [legacy], agents }
    expect(ok(apply(old, { company: 'Acme', mission: 'ok' })).company.budgetUsd).toBe(500)
    expect(ok(apply(old, { company: 'Acme', remove: ['X4'] })).company.members).toHaveLength(8)
    // making it bigger or deeper is still refused
    expect(codes(apply(old, { company: 'Acme', add: [spec('more', 'ceo')] }))).toEqual(['positions.many'])
    expect(codes(apply(old, { company: 'Acme', add: [spec('more', 'X4')] }))).toContain('org.deep')
  })

  it('AC-3.14 (029) the patch has no place for the vault, mailbox, WhatsApp or secrets: they come out untouched', () => {
    const { state, company } = world()
    const result = ok(apply(state, { company: 'Acme', name: 'New', add: [spec('z', 'ceo')], remove: ['ops'], update: [{ position: 'dev', title: 'D' }], ...({ vault: 'C:\\x', email: {}, whatsapp: true } as object) }))
    expect(result.company).toMatchObject({ vault: company.vault, email: company.email, whatsapp: company.whatsapp, id: company.id, createdAt: company.createdAt })
  })
})

describe('proposalOfEdit (T16)', () => {
  const riskOf = (tool: string): string | undefined => (tool === 'run_command' ? 'exec' : 'read')

  it('AC-2.2 (029) shows each change as before and after, additions and removals', () => {
    const { state, company, agents, id } = world()
    const patch: CompanyPatch = {
      company: 'Acme', name: 'Acme 2', budgetUsd: 30,
      update: [{ position: 'dev', title: 'Lead dev', reportsTo: 'ops', instructions: 'new', tools: ['read_file', 'run_command'], autoApprove: ['run_command'], canDelegate: true, budgetUsd: 4 }],
      add: [spec('new', 'ceo')], remove: ['qa']
    }
    const result = ok(apply(state, patch))
    const view = proposalOfEdit({ company, agents }, { company: result.company, agents: result.agents }, riskOf)
    expect(view).toMatchObject({ kind: 'edit', company: 'Acme 2', briefHeaderAdded: true })
    expect(view.changes).toEqual([
      { field: 'name', before: 'Acme', after: 'Acme 2' },
      { field: 'budget', before: '20', after: '30' }
    ])
    const byTitle = (title: string) => view.positions.find((p) => p.title === title)!
    expect(byTitle('Lead dev')).toMatchObject({ change: 'changed', boss: 'OPS', runsCommandsUnasked: true })
    expect(byTitle('Lead dev').changes).toEqual([
      { field: 'title', before: 'DEV', after: 'Lead dev' },
      { field: 'boss', before: 'CEO', after: 'OPS' },
      { field: 'instructions', before: 'be useful', after: 'new' },
      { field: 'tools', before: 'read_file', after: 'read_file, run_command' },
      { field: 'autoApprove', before: '', after: 'run_command' },
      { field: 'canDelegate', before: 'false', after: 'true' },
      { field: 'memberBudget', before: '0', after: '4' }
    ])
    expect(byTitle('NEW')).toMatchObject({ change: 'added', boss: 'CEO', instructions: 'be useful' })
    expect(byTitle('QA')).toMatchObject({ change: 'removed', boss: 'DEV' })
    expect(byTitle('CEO').change).toBeUndefined()
    expect(id('QA')).toBeTruthy()
  })

  it('AC-2.2 (029) an edit that touches no instructions does not say a header is added', () => {
    const { state, company, agents } = world()
    const result = ok(apply(state, { company: 'Acme', mission: 'other' }))
    const view = proposalOfEdit({ company, agents }, { company: result.company, agents: result.agents }, riskOf)
    expect(view.briefHeaderAdded).toBe(false)
    expect(view.changes).toEqual([{ field: 'mission', before: 'sell', after: 'other' }])
    expect(view.positions.every((p) => p.change === undefined)).toBe(true)
  })
})
