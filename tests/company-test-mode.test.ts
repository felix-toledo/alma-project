import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { authorize, type AuthorizationRequest } from '../src/coordinator/approval'
import { CompanyEngine, type EngineDeps } from '../src/coordinator/company/engine'
import { CompanyStore } from '../src/coordinator/company/store'
import { meetingPrepPrompt, reviewPrompt, taskPrompt } from '../src/coordinator/prompts/company'
import { isTestMode, TEST_FOLDER, TEST_TAG } from '../src/shared/company-test'
import { defaultSettings } from '../src/shared/defaults'
import type { Company, Settings } from '../src/shared/types'

const company = (testMode?: boolean): Company => ({
  id: 'taller',
  name: 'Taller Láser',
  mission: '',
  goals: '',
  vault: join(tmpdir(), 'taller-vault'),
  color: '#000',
  budgetUsd: 0,
  members: [
    { id: 'dir', title: 'Dirección general', reportsTo: null, collaborates: [], budgetUsd: 0 },
    { id: 'mkt', title: 'Marketing', reportsTo: 'dir', collaborates: [], budgetUsd: 0 }
  ],
  email: { address: '', imapHost: '', imapPort: 993, smtpHost: '', smtpPort: 465 },
  whatsapp: false,
  createdAt: 0,
  ...(testMode === undefined ? {} : { testMode })
})

const task = { company: 'Taller', id: 't1', title: 'Revisar WhatsApp', askedBy: 'Sofía', comments: [] }
const review = { id: 't1', title: 'Revisar WhatsApp', assignee: 'Lucía', result: '[PRUEBA] dos consultas de ejemplo', comments: [] }
const prep = { when: 'today', company: 'Taller', topic: 'Piloto', agenda: ['Canal'], participants: ['Sofía'] }

describe('test mode: what members are told (spec 079)', () => {
  it('BR-1 is off unless it was turned on', () => {
    expect(isTestMode(company())).toBe(false)
    expect(isTestMode(company(false))).toBe(false)
    expect(isTestMode(company(true))).toBe(true)
    expect(TEST_TAG).toBe('[PRUEBA]')
    expect(TEST_FOLDER).toBe('Pruebas')
  })

  it('AC-1.2 with test mode on, a task and a meeting preparation add the test rules; off, they are exactly as before', () => {
    for (const [off, on] of [
      [taskPrompt(task), taskPrompt({ ...task, testMode: true })],
      [meetingPrepPrompt(prep), meetingPrepPrompt({ ...prep, testMode: true })]
    ]) {
      expect(on.startsWith(off)).toBe(true)
      const rules = on.slice(off.length)
      expect(rules).toContain('[PRUEBA]')
      expect(rules).toContain('Pruebas/')
      expect(rules).toMatch(/do not block/i)
      expect(rules).toMatch(/example data/i)
      expect(off).not.toContain('[PRUEBA]')
    }
    expect(taskPrompt({ ...task, testMode: false })).toBe(taskPrompt(task))
  })

  it('AC-1.3 with test mode on, a reviewer accepts marked example data and still rejects unmarked made-up data', () => {
    const on = reviewPrompt({ ...review, testMode: true })
    expect(on).toContain('[PRUEBA]')
    expect(on).toMatch(/accept/i)
    expect(on).toMatch(/not marked/i)
    expect(reviewPrompt({ ...review, testMode: false })).toBe(reviewPrompt(review))
    expect(reviewPrompt(review)).not.toMatch(/test mode/i)
  })
})

describe('test mode: tasks and what leaves Alma (spec 079)', () => {
  function engineFor(c: Company) {
    const settings: Settings = { ...defaultSettings(), companies: [c] }
    const prompts: string[] = []
    const deps: EngineDeps = {
      settings: () => settings,
      store: new CompanyStore(mkdtempSync(join(tmpdir(), 'alma-testmode-'))),
      runMember: (_c, _m, _t, prompt) => {
        prompts.push(prompt)
        return { threadId: 'th', done: new Promise(() => {}) }
      },
      complete: async () => ({ text: '' }),
      writeNote: async () => {},
      notify: () => {},
      emit: () => {}
    }
    settings.agents = [...settings.agents, ...c.members.map((m) => ({ ...settings.agents[0], id: m.id, name: m.title, companyId: c.id }))]
    return { engine: new CompanyEngine(deps), prompts }
  }

  it('AC-2.3 a task created while test mode is on is marked as a test task, and its member gets the test rules', async () => {
    const on = company(true)
    const { engine, prompts } = engineFor(on)
    expect(engine.createTask(on, { title: 'Revisar WhatsApp', description: '', assignee: 'mkt', createdBy: 'user' }).test).toBe(true)
    await new Promise((r) => setTimeout(r, 30))
    expect(prompts.some((p) => p.includes('[PRUEBA]'))).toBe(true)
    const off = company()
    const plain = engineFor(off)
    expect(plain.engine.createTask(off, { title: 'Revisar WhatsApp', description: '', assignee: 'mkt', createdBy: 'user' }).test).toBeUndefined()
    await new Promise((r) => setTimeout(r, 30))
    expect(plain.prompts.some((p) => p.includes('[PRUEBA]'))).toBe(false)
  })

  const request = (over: Partial<AuthorizationRequest>): AuthorizationRequest => {
    const never = (): never => {
      throw new Error('nobody may be asked')
    }
    return {
      settings: { ...defaultSettings(), approvalMode: 'needs-approval' },
      language: 'es',
      threadId: 'th',
      toolUseId: 'u1',
      toolName: 'send_email',
      risk: 'publish',
      input: {},
      workspace: tmpdir(),
      taskContext: '',
      autoApprove: [],
      signal: new AbortController().signal,
      broker: { request: never } as unknown as AuthorizationRequest['broker'],
      setState: never,
      rememberAlwaysAllow: never,
      ...over
    }
  }

  it('AC-2.1 with test mode on, a tool that acts outward is refused before any reviewer or card', async () => {
    const result = await authorize(request({ testMode: true, boss: { name: 'Sofía', profile: defaultSettings().agents[0] } }))
    expect(result.allowed).toBe(false)
    if (!result.allowed) expect(result.denial.key).toBe('tool.denied.testMode')
    const standing = await authorize(request({ testMode: true, standing: true }))
    expect(standing.allowed).toBe(false)
  })

  it('AC-2.2 with test mode on, reading still works; off, publishing is authorized as before', async () => {
    expect((await authorize(request({ testMode: true, risk: 'read' }))).allowed).toBe(true)
    expect((await authorize(request({ testMode: false, standing: true }))).allowed).toBe(true)
    expect((await authorize(request({ standing: true }))).allowed).toBe(true)
  })
})
