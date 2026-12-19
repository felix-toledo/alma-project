import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CompanyEngine, type EngineDeps } from '../src/coordinator/company/engine'
import { CompanyStore } from '../src/coordinator/company/store'
import { costOf, MODEL_PRICES, PRICES } from '../src/shared/company'
import { defaultSettings } from '../src/shared/defaults'
import { ECONOMY_MODELS } from '../src/shared/dream/model'
import type { Company, Settings } from '../src/shared/types'

const MILLION_IN = { inputTokens: 1_000_000, outputTokens: 0 }
const MILLION_OUT = { inputTokens: 0, outputTokens: 1_000_000 }

describe('007 AC-8.9 BR-15 spend at the price of the model that ran', () => {
  it('a model with its own list price is priced at it, not at the provider’s', () => {
    expect(costOf('anthropic', MILLION_IN, 'claude-haiku-5-5')).toBeCloseTo(0.1, 10)
    expect(costOf('anthropic', MILLION_OUT, 'claude-haiku-5-5')).toBeCloseTo(0.5, 10)
    expect(costOf('xai', MILLION_OUT, 'grok-4.3')).toBeCloseTo(2.5, 10)
  })

  it('a model without its own price, or no model, keeps the provider’s price (the dearer estimate)', () => {
    expect(costOf('anthropic', MILLION_IN, 'claude-opus-5-5')).toBeCloseTo(PRICES.anthropic.input, 10)
    expect(costOf('anthropic', MILLION_IN, '')).toBeCloseTo(PRICES.anthropic.input, 10)
    expect(costOf('anthropic', MILLION_IN, undefined)).toBeCloseTo(PRICES.anthropic.input, 10)
  })

  it('the economy models and the spend share one price table', () => {
    for (const row of ECONOMY_MODELS) expect(MODEL_PRICES[row.model]).toEqual({ input: row.input, output: row.output, cacheRead: row.cacheRead })
  })

  it('a company member on Haiku spends at Haiku prices (Taller Láser, 2026-12-18)', () => {
    const company: Company = {
      id: 'taller',
      name: 'Taller Láser',
      mission: '',
      goals: '',
      vault: join(tmpdir(), 'taller-vault'),
      color: '#000',
      budgetUsd: 5,
      members: [{ id: 'dir', title: 'Dirección general', reportsTo: null, collaborates: [], budgetUsd: 0 }],
      email: { address: '', imapHost: '', imapPort: 993, smtpHost: '', smtpPort: 465 },
      whatsapp: false,
      createdAt: 0
    }
    const settings: Settings = { ...defaultSettings(), companies: [company] }
    const store = new CompanyStore(mkdtempSync(join(tmpdir(), 'alma-prices-')))
    const deps: EngineDeps = {
      settings: () => settings,
      store,
      runMember: () => ({ threadId: 't', done: Promise.resolve('') }),
      complete: async () => ({ text: '' }),
      writeNote: async () => {},
      notify: () => {},
      emit: () => {}
    }
    const engine = new CompanyEngine(deps)
    engine.recordUsage(company, 'dir', 'anthropic', 'claude-haiku-5-5', { inputTokens: 1_000_000, outputTokens: 1_000_000 })
    expect(store.spend('taller').totalUsd).toBeCloseTo(0.6, 10)
    expect(engine.overBudget(company, 'dir')).toBeNull()
  })
})
