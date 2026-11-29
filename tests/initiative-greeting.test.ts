import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InitiativeService } from '../src/coordinator/initiative/service'
import { InitiativeStore } from '../src/coordinator/initiative/store'
import { defaultSettings } from '../src/shared/defaults'
import type { Candidate } from '../src/shared/initiative/candidate'
import { greetingHello } from '../src/coordinator/generated'
import { buildDayGreeting, dayGreetingTexts, type GreetingItems, MAX_FOLDED_LINES, todaysAgenda } from '../src/shared/initiative/greeting'
import type { Routine, Settings } from '../src/shared/types'

const now = new Date(2026, 10, 10, 8, 30)
const empty: GreetingItems = { reminders: [], routines: [], approvals: 0, companyTasks: [], folded: [] }
const texts = (language: 'es' | 'en') => dayGreetingTexts(language, greetingHello(language, now))

describe('the greeting built by code (spec 035 T19)', () => {
  it('AC-6.1 (035) a code-built greeting lists reminders, routines, approvals and company tasks waiting', () => {
    const text = buildDayGreeting({ ...empty, reminders: ['Llamar al banco'], routines: ['Resumen de mails'], approvals: 2, companyTasks: ['Revisar el presupuesto'] }, texts('es'), now)
    expect(text.startsWith(`${greetingHello('es', now)}.`)).toBe(true)
    for (const piece of ['Llamar al banco', 'Resumen de mails', 'Revisar el presupuesto']) expect(text).toContain(`- ${piece}`)
    expect(text).toContain('2')
    expect(text).not.toContain(texts('es').nothing)
    // The order is the spec's: reminders, routines, approvals, company tasks.
    const at = ['Llamar al banco', 'Resumen de mails', texts('es').approvals(2), 'Revisar el presupuesto'].map((p) => text.indexOf(p))
    expect(at).toEqual([...at].sort((a, b) => a - b))
    expect(at.every((i) => i > 0)).toBe(true)
  })

  it('AC-6.1 (035) the function takes no provider and no clock of its own: same input, same text', () => {
    const items = { ...empty, reminders: ['a'] }
    expect(buildDayGreeting(items, texts('en'), now)).toBe(buildDayGreeting(items, texts('en'), now))
    expect(buildDayGreeting.length).toBe(3)
    expect(buildDayGreeting(items, texts('en'), now)).not.toBeInstanceOf(Promise)
  })

  it('AC-6.1 (035) the salutation is the dream\'s', () => {
    expect(buildDayGreeting(empty, texts('es'), now).split('\n')[0]).toBe(`${greetingHello('es', now)}.`)
    expect(buildDayGreeting(empty, texts('en'), now).split('\n')[0]).toBe(`${greetingHello('en', now)}.`)
  })

  it('AC-6.1 (035) folded items come after, newest last, at most 5 lines', () => {
    const folded = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ text: `plegado ${n}`, why: 'x' }))
    const text = buildDayGreeting({ ...empty, reminders: ['uno'], folded }, texts('es'), now)
    expect(MAX_FOLDED_LINES).toBe(5)
    expect(text.indexOf('uno')).toBeLessThan(text.indexOf(texts('es').folded))
    const lines = text.split('\n').filter((l) => l.startsWith('- plegado'))
    expect(lines).toEqual(['- plegado 3', '- plegado 4', '- plegado 5', '- plegado 6', '- plegado 7'])
    // Something folded is something pending: the "nothing" line does not appear.
    expect(buildDayGreeting({ ...empty, folded: [folded[0]] }, texts('es'), now)).not.toContain(texts('es').nothing)
  })

  it('AC-6.2 (035) nothing pending is one short line', () => {
    expect(buildDayGreeting(empty, texts('es'), now)).toBe(`${greetingHello('es', now)}.\n\nHoy no tenés nada pendiente.`)
    expect(buildDayGreeting(empty, texts('en'), now)).toBe(`${greetingHello('en', now)}.\n\nNothing pending today.`)
  })

  it('AC-6.1 (035) both languages list in their own words', () => {
    const items = { ...empty, approvals: 1, reminders: ['x'] }
    expect(buildDayGreeting(items, texts('en'), now)).toMatch(/approval/i)
    expect(buildDayGreeting(items, texts('es'), now)).toMatch(/aprobaci/i)
    expect(buildDayGreeting(items, texts('en'), now)).not.toMatch(/[áéíóúñ]/)
  })
})

describe('what the day holds (spec 035 T19)', () => {
  const routine = (over: Partial<Routine>): Routine => ({ id: 'r', name: 'Resumen', agentId: 'a', workspace: '', prompt: 'p', schedule: { kind: 'daily', time: '10:00', days: [] }, enabled: true, createdAt: new Date(2026, 10, 1).getTime(), ...over })
  const at = new Date(2026, 10, 10, 8, 30)

  it('AC-6.1 (035) reminders and routines that run later today, with their time', () => {
    const agenda = todaysAgenda(
      [
        routine({ id: 'a', name: 'Resumen', schedule: { kind: 'daily', time: '10:00', days: [] } }),
        routine({ id: 'b', name: 'x', prompt: 'Llamar al banco', action: 'reminder', schedule: { kind: 'once', at: new Date(2026, 10, 10, 17, 5).getTime() } })
      ],
      {},
      at
    )
    expect(agenda).toEqual({ reminders: ['17:05 · Llamar al banco'], routines: ['10:00 · Resumen'] })
  })

  it('AC-6.1 (035) not today, disabled, interval or already run ones are left out', () => {
    const tomorrow = new Date(2026, 10, 11, 9, 0).getTime()
    const rest = [
      routine({ id: 'off', enabled: false }),
      routine({ id: 'later', schedule: { kind: 'once', at: tomorrow } }),
      routine({ id: 'interval', schedule: { kind: 'interval', minutes: 60 } }),
      routine({ id: 'other-day', schedule: { kind: 'daily', time: '10:00', days: [(at.getDay() + 1) % 7] } }),
      routine({ id: 'done', name: 'Hecho', schedule: { kind: 'daily', time: '07:00', days: [] } })
    ]
    // `done` ran this morning, so its next slot is tomorrow.
    expect(todaysAgenda(rest, { done: { lastRunAt: new Date(2026, 10, 10, 7, 0).getTime() } }, at)).toEqual({ reminders: [], routines: [] })
  })
})

function candidate(over: Partial<Candidate> = {}): Candidate {
  return { id: 'c1', source: 'routines', kind: 'initiative', itemKey: 'item-1', category: 'routine-finished', text: 'Hola', why: 'x', createdAt: 0, ...over }
}

describe('the engine as the second presence consumer (spec 035 T21)', () => {
  const defaults = defaultSettings('es').initiatives
  function consumer(options: { enabled?: boolean; language?: 'es' | 'en'; now?: Date; fallback?: boolean; items?: Omit<GreetingItems, 'folded'> } = {}) {
    const world = {
      now: options.now ?? new Date(2026, 10, 10, 8, 30),
      fallback: options.fallback ?? true,
      said: [] as { text: string; after: Promise<void> | null }[],
      logs: [] as string[]
    }
    const settings = { ...defaultSettings(options.language ?? 'es'), initiatives: { ...defaults, enabled: options.enabled ?? true } } as Settings
    const dir = mkdtempSync(join(tmpdir(), 'alma-initiative-greet-'))
    const store = new InitiativeStore(join(dir, 'initiative-state.json'), () => {}, () => world.now.getTime())
    const service = new InitiativeService({
      store,
      settings: () => settings,
      now: () => world.now,
      channels: [],
      focus: () => 'off',
      log: (line) => world.logs.push(line),
      audit: () => {},
      dream: {
        canFallback: () => world.fallback,
        fallbackWake: async (text, after) => {
          world.said.push({ text, after })
          return world.fallback
        }
      },
      greetingItems: () => options.items ?? { reminders: [], routines: [], approvals: 0, companyTasks: [] }
    })
    return { world, store, service, cleanup: () => rmSync(dir, { recursive: true, force: true }) }
  }

  it("AC-6.1 (035) the engine's consumer is used only when the dream cannot deliver one", () => {
    const on = consumer()
    expect(on.service.enabled()).toBe(true)
    expect(on.service.canUse()).toBe(true)
    // A dream greeting deliverable, or a catch-up dream running: the dream's own consumer takes the signal.
    on.world.fallback = false
    expect(on.service.canUse()).toBe(false)
    // The master switch off: not even enabled, so nothing is kept (034 BR-8).
    const off = consumer({ enabled: false })
    expect(off.service.enabled()).toBe(false)
    expect(off.service.canUse()).toBe(false)
    on.cleanup()
    off.cleanup()
  })

  it("AC-6.1 (035) a wake builds the greeting by code with the dream's salutation, in the app language", async () => {
    for (const language of ['es', 'en'] as const) {
      const { world, service, cleanup } = consumer({ language, items: { reminders: ['17:05 · Call the bank'], routines: [], approvals: 1, companyTasks: [] } })
      service.wake()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(world.said).toHaveLength(1)
      expect(world.said[0].text.startsWith(`${greetingHello(language, world.now)}.`)).toBe(true)
      expect(world.said[0].text).toContain('- 17:05 · Call the bank')
      expect(world.said[0].after).toBeNull()
      cleanup()
    }
  })

  it('AC-6.2 (035) nothing pending is the one short line', async () => {
    const { world, service, cleanup } = consumer()
    service.wake()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(world.said[0].text).toContain('Hoy no tenés nada pendiente.')
    cleanup()
  })

  it('AC-6.1 (035) with the day taken or the switch off the wake does nothing', async () => {
    const taken = consumer({ fallback: false })
    taken.service.wake()
    const off = consumer({ enabled: false })
    off.service.wake()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(taken.world.said).toHaveLength(0)
    expect(off.world.said).toHaveLength(0)
    taken.cleanup()
    off.cleanup()
  })

  it('AC-6.1 (035) the hand-over from a catch-up dream keeps the Telegram order', async () => {
    const { world, service, cleanup } = consumer()
    const after = Promise.resolve()
    service.onNoGreeting(after)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(world.said[0].after).toBe(after)
    cleanup()
  })

  it('AC-3.3 (035) folded items are consumed by the next greeting once', async () => {
    const { world, store, service, cleanup } = consumer({ now: new Date(2026, 10, 10, 23, 30) })
    // Inside quiet hours an initiative is folded.
    await service.offer(candidate({ text: 'Terminó la rutina Resumen' }))
    expect(store.state.folded.map((f) => f.text)).toEqual(['Terminó la rutina Resumen'])
    world.now = new Date(2026, 10, 11, 8, 30)
    service.wake()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(world.said[0].text).toContain('- Terminó la rutina Resumen')
    expect(store.state.folded).toEqual([])
    service.wake()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(world.said[1].text).not.toContain('Terminó la rutina Resumen')
    cleanup()
  })

  it('AC-3.3 (035) a greeting that was not delivered leaves the folded items for the next one', async () => {
    const { world, store, service, cleanup } = consumer({ now: new Date(2026, 10, 10, 23, 30) })
    await service.offer(candidate())
    world.now = new Date(2026, 10, 11, 8, 30)
    world.fallback = false
    await service.greet(null)
    expect(store.state.folded).toHaveLength(1)
    cleanup()
  })

  it("AC-3.3 (035) the extras for the dream's greeting are the folded block, taken once, expired ones dropped", async () => {
    const { world, store, service, cleanup } = consumer({ now: new Date(2026, 10, 10, 23, 30) })
    expect(service.greetingExtras()).toBeNull()
    await service.offer(candidate({ id: 'a', itemKey: 'a', text: 'Uno' }))
    await service.offer(candidate({ id: 'b', itemKey: 'b', text: 'Dos vencido', expiresAt: world.now.getTime() + 1_000 }))
    await service.offer(candidate({ id: 'c', itemKey: 'c', text: 'Tres' }))
    world.now = new Date(2026, 10, 11, 8, 30)
    const extras = service.greetingExtras()
    expect(extras).toContain('Además, quedó esto pendiente de avisarte:')
    expect(extras).toContain('- Uno')
    expect(extras).toContain('- Tres')
    expect(extras).not.toContain('vencido')
    expect(store.state.folded).toEqual([])
    expect(service.greetingExtras()).toBeNull()
    cleanup()
  })

  it('AC-1.1 (035) with the switch off there are no extras and nothing is taken', () => {
    const { service, cleanup } = consumer({ enabled: false })
    expect(service.greetingExtras()).toBeNull()
    cleanup()
  })
})
