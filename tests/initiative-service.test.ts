import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { exportPersonalData } from '../src/coordinator/privacy'
import { InitiativeStore } from '../src/coordinator/initiative/store'
import { InitiativeService, type InitiativeChannelStrategy, type InitiativeServiceDeps } from '../src/coordinator/initiative/service'
import type { AuditEvent } from '../src/shared/audit'
import { defaultSettings } from '../src/shared/defaults'
import { personalView } from '../src/shared/mail/view'
import { desktopChannel, type DesktopDeps, phoneChannel, telegramChannel } from '../src/coordinator/initiative/channels'
import { greetingThreadTitle } from '../src/coordinator/generated'
import { InitiativeSources, MailSource } from '../src/coordinator/initiative/sources'
import { ToolError } from '../src/coordinator/tools/types'
import type { PassOutcome } from '../src/coordinator/initiative/heartbeat'
import { type Candidate, CandidateSchema } from '../src/shared/initiative/candidate'
import type { InitiativeChannel, InitiativeSettings } from '../src/shared/initiative/settings'
import type { ChatMessage, Settings } from '../src/shared/types'

let dirs: string[] = []
afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
  dirs = []
})
const temp = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'alma-initiative-'))
  dirs.push(dir)
  return dir
}
const DAY = 86_400_000

describe('initiative state store (spec 035 T11)', () => {
  it('AC-7.2 (035) the state file holds ids, keys and counters and no text', () => {
    const file = join(temp(), 'initiative-state.json')
    const now = 1_800_000_000_000
    const store = new InitiativeStore(file, () => {}, () => now)
    store.update((s) => ({
      ...s,
      sent: [...s.sent, { id: 'c1', source: 'routines', itemKey: 'thread-9', category: 'routine-finished', kind: 'initiative', day: '2026-11-10', at: now, channels: ['desktop'] }],
      categories: { 'routine-finished': { notNowStreak: 1, silenced: false } },
      prompts: { '2026-11-10': 3 }
    }))
    const raw = readFileSync(file, 'utf8')
    for (const marker of ['SECRET-BODY', 'SECRET-WHY']) expect(raw).not.toContain(marker)
    expect(JSON.parse(raw).sent[0]).toEqual({ id: 'c1', source: 'routines', itemKey: 'thread-9', category: 'routine-finished', kind: 'initiative', day: '2026-11-10', at: now, channels: ['desktop'] })
    // A second store reads it back.
    expect(new InitiativeStore(file, () => {}, () => now).state.prompts).toEqual({ '2026-11-10': 3 })
  })

  it('AC-7.2 (035) an entry that carries text is not accepted back', () => {
    const file = join(temp(), 'initiative-state.json')
    const logs: string[] = []
    writeFileSync(file, JSON.stringify({ sent: [{ id: 'c1', source: 'routines', itemKey: 'k', category: 'routine-finished', kind: 'initiative', day: 'd', at: 1, channels: [], text: 'SECRET-BODY' }] }))
    const store = new InitiativeStore(file, (line) => logs.push(line), () => 1)
    expect(store.state.sent).toEqual([])
    expect(logs.join('\n')).not.toContain('SECRET-BODY')
  })

  it('AC-7.2 (035) a corrupt file reads as empty and is logged without content', () => {
    const file = join(temp(), 'initiative-state.json')
    const logs: string[] = []
    writeFileSync(file, '{"sent": SECRET-BODY')
    const store = new InitiativeStore(file, (line) => logs.push(line), () => 1)
    expect(store.state.sent).toEqual([])
    expect(logs).toHaveLength(1)
    expect(logs[0]).not.toContain('SECRET-BODY')
  })

  it('AC-7.2 (035) the sent log keeps 90 days', () => {
    const file = join(temp(), 'initiative-state.json')
    let now = 1_800_000_000_000
    const store = new InitiativeStore(file, () => {}, () => now)
    const entry = (id: string, at: number) => ({ id, source: 'routines' as const, itemKey: id, category: 'routine-finished', kind: 'initiative' as const, day: 'd', at, channels: [] })
    store.update((s) => ({ ...s, sent: [entry('old', now - 91 * DAY), entry('edge', now - 89 * DAY)] }))
    expect(store.state.sent.map((e) => e.id)).toEqual(['edge'])
    now += 2 * DAY
    store.update((s) => s)
    expect(store.state.sent).toEqual([])
  })

  it('AC-7.2 (035) atomic write with mode 0o600, and clear() deletes the file and a leftover .tmp', () => {
    const file = join(temp(), 'initiative-state.json')
    const store = new InitiativeStore(file, () => {}, () => 1)
    store.update((s) => ({ ...s, prompts: { a: 1 } }))
    expect(existsSync(`${file}.tmp`)).toBe(false)
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
    writeFileSync(`${file}.tmp`, 'x')
    store.clear()
    expect(existsSync(file)).toBe(false)
    expect(existsSync(`${file}.tmp`)).toBe(false)
    expect(store.state.prompts).toEqual({})
  })
})

// The engine (T12 onwards)
const at = (h: number, m = 0, day = 10): Date => new Date(2026, 10, day, h, m, 0)

function candidate(over: Partial<Candidate> = {}): Candidate {
  return { id: 'c1', source: 'routines', kind: 'initiative', itemKey: 'item-1', category: 'routine-finished', text: 'SECRET-BODY', why: 'SECRET-WHY', createdAt: 0, ...over }
}

interface Fake extends InitiativeChannelStrategy {
  delivered: { id: string; why: string }[]
  checked: number
  fail?: boolean
}
function fakeChannel(name: InitiativeChannel, over: Partial<Fake> = {}): Fake {
  const fake: Fake = {
    name,
    delivered: [],
    checked: 0,
    available() {
      fake.checked++
      return true
    },
    async deliver(c, why) {
      if (fake.fail) throw new Error('SECRET-BODY exploded')
      fake.delivered.push({ id: c.id, why })
    },
    ...over
  }
  return fake
}

function harness(options: { initiatives?: Partial<InitiativeSettings>; now?: Date; deps?: Partial<InitiativeServiceDeps> } = {}) {
  const world = {
    now: options.now ?? at(12),
    settings: { ...defaultSettings('es'), initiatives: { ...defaultSettings('es').initiatives, enabled: true, ...options.initiatives } } as Settings,
    focus: 0,
    logs: [] as string[],
    audits: [] as AuditEvent[]
  }
  const channels = { desktop: fakeChannel('desktop'), telegram: fakeChannel('telegram'), phone: fakeChannel('phone') }
  const file = join(temp(), 'initiative-state.json')
  const store = new InitiativeStore(file, (line) => world.logs.push(line), () => world.now.getTime())
  const deps: InitiativeServiceDeps = {
    store,
    settings: () => world.settings,
    now: () => world.now,
    channels: Object.values(channels),
    focus: () => {
      world.focus++
      return 'off'
    },
    log: (line) => world.logs.push(line),
    audit: (event) => world.audits.push(event),
    ...options.deps
  }
  return { world, channels, store, file, service: new InitiativeService(deps) }
}

describe('initiative service: offer (spec 035 T12)', () => {
  it('AC-1.1 (035) with initiatives off nothing is read, called or delivered', async () => {
    const { world, channels, file, service } = harness({ initiatives: { enabled: false } })
    await service.offer(candidate())
    for (const channel of Object.values(channels)) {
      expect(channel.delivered).toHaveLength(0)
      expect(channel.checked).toBe(0)
    }
    expect(world.focus).toBe(0)
    expect(world.audits).toHaveLength(0)
    expect(existsSync(file)).toBe(false)
  })

  it('AC-1.2 (035) a channel that is off is never used', async () => {
    const { channels, service } = harness({ initiatives: { channels: { desktop: true, telegram: false, phone: false, whatsapp: false } } })
    await service.offer(candidate())
    expect(channels.desktop.delivered.map((d) => d.id)).toEqual(['c1'])
    for (const channel of [channels.telegram, channels.phone]) {
      expect(channel.delivered).toHaveLength(0)
      expect(channel.checked).toBe(0)
    }
  })

  it('AC-1.2 (035) a source that is off delivers nothing', async () => {
    const { channels, service } = harness({ initiatives: { sources: { ...defaultSettings('es').initiatives.sources, routines: false } } })
    await service.offer(candidate())
    expect(channels.desktop.delivered).toHaveLength(0)
  })

  it('AC-7.1 (035) the engine performs no outward action: only the strategies deliver, and the module imports no tool', async () => {
    const { channels, service } = harness()
    expect(Object.keys(service)).not.toContain('tools')
    expect(Object.keys(service)).not.toContain('send')
    await service.offer(candidate())
    expect(channels.desktop.delivered).toHaveLength(1)
    const source = readFileSync(join(__dirname, '..', 'src', 'coordinator', 'initiative', 'service.ts'), 'utf8')
    expect(source).not.toMatch(/from '\.\.\/tools|sendTelegram|send_whatsapp|email_send|streamTurn/)
  })

  it('AC-7.2 (035) clear() erases the state file', async () => {
    const { file, service } = harness()
    await service.offer(candidate())
    expect(existsSync(file)).toBe(true)
    service.clear()
    expect(existsSync(file)).toBe(false)
  })

  it('AC-3.5 (035) the same item the same day is delivered once', async () => {
    const { channels, service } = harness()
    await service.offer(candidate())
    await service.offer(candidate({ id: 'c2' }))
    expect(channels.desktop.delivered.map((d) => d.id)).toEqual(['c1'])
  })

  it('AC-7.2 (035) a failing channel does not stop the others and the failure is logged without text', async () => {
    const { world, channels, store, service } = harness()
    channels.telegram.fail = true
    await service.offer(candidate())
    expect(channels.desktop.delivered).toHaveLength(1)
    expect(channels.phone.delivered).toHaveLength(1)
    expect(world.logs.join('\n')).toContain('telegram')
    expect(world.logs.join('\n')).not.toContain('SECRET')
    expect(JSON.stringify(world.audits)).not.toContain('SECRET')
    expect(JSON.stringify(store.state)).not.toContain('SECRET')
    // Only what reached a channel is on the entry.
    expect(store.state.sent[0].channels.sort()).toEqual(['desktop', 'phone'])
  })

  it('AC-7.2 (035) a delivery writes the why line built from the dictionary', async () => {
    const { channels, service } = harness()
    await service.offer(candidate({ why: 'terminó una rutina' }))
    expect(channels.desktop.delivered[0].why).toBe('Te lo muestro porque terminó una rutina')
    await service.offer(candidate({ id: 'n1', itemKey: 'n', kind: 'notable', category: 'other', source: 'dream', notable: { level: 'urgent', reason: 'algo raro' }, why: 'algo raro' }))
    expect(channels.desktop.delivered[1].why).toBe('Te escribo porque encontré algo fuera de lo común: algo raro')
  })

  it('AC-3.3 (035) the 4th initiative of a channel is folded, not delivered', async () => {
    const { channels, store, service } = harness()
    for (const n of [1, 2, 3, 4]) await service.offer(candidate({ id: `c${n}`, itemKey: `k${n}` }))
    expect(channels.desktop.delivered).toHaveLength(3)
    expect(store.state.folded.map((f) => f.id)).toEqual(['c4'])
  })
})

describe('initiative service: the desktop and the day conversation (spec 035 T13)', () => {
  /** A desktop channel over fake threads; `world.threads` is what the window would show. */
  function desktop(world: { now: Date; settings: Settings }, over: Partial<DesktopDeps> = {}, store?: InitiativeStore) {
    const threads = new Map<string, { title: string; messages: ChatMessage[] }>()
    const notices: { title: string; body: string; threadId: string }[] = []
    const deps: DesktopDeps = {
      store: store as InitiativeStore,
      language: () => world.settings.language,
      now: () => world.now,
      greetingThread: () => undefined,
      createThread: (title) => {
        const id = `t${threads.size + 1}`
        threads.set(id, { title, messages: [] })
        return id
      },
      append: (id, message) => {
        const thread = threads.get(id)
        if (!thread) return false
        thread.messages.push(message)
        return true
      },
      notify: (title, body, threadId) => void notices.push({ title, body, threadId }),
      ...over
    }
    return { threads, notices, channel: desktopChannel(deps) }
  }

  function setup(over: Partial<DesktopDeps> = {}, deps: Partial<InitiativeServiceDeps> = {}) {
    const h = harness({ deps })
    const d = desktop(h.world, over, h.store)
    const service = new InitiativeService({ ...serviceDeps(h), channels: [d.channel, h.channels.telegram, h.channels.phone], ...deps })
    return { ...h, ...d, service }
  }
  const serviceDeps = (h: ReturnType<typeof harness>): InitiativeServiceDeps => ({
    store: h.store,
    settings: () => h.world.settings,
    now: () => h.world.now,
    channels: [],
    focus: () => 'off',
    log: (line) => h.world.logs.push(line),
    audit: () => {}
  })

  it('AC-3.8 (035) a delivered initiative is written into the day conversation and notifies the desktop', async () => {
    const { world, threads, notices, service } = setup()
    await service.offer(candidate({ text: 'Terminó tu rutina', why: 'terminó una rutina' }))
    // No greeting today: the first initiative creates the conversation with the greeting title.
    expect([...threads.values()].map((t) => t.title)).toEqual([greetingThreadTitle('es', world.now)])
    await service.offer(candidate({ id: 'c2', itemKey: 'k2', text: 'Segundo' }))
    expect(threads.size).toBe(1)
    const messages = [...threads.values()][0].messages
    expect(messages.map((m) => m.content)).toEqual([[{ type: 'text', text: 'Terminó tu rutina' }], [{ type: 'text', text: 'Segundo' }]])
    expect(messages[0]).toMatchObject({ role: 'assistant', automatic: true, initiative: { id: 'c1', category: 'routine-finished', why: 'terminó una rutina' } })
    expect(notices).toHaveLength(2)
    expect(notices[0]).toEqual({ title: 'Alma tiene algo para vos', body: 'Terminó tu rutina', threadId: 't1' })
  })

  it('AC-3.8 (035) with a greeting conversation today the line is appended there', async () => {
    const created: string[] = []
    const { threads, service } = setup({
      greetingThread: () => 'greeting',
      append: (id, message) => {
        created.push(id)
        return message.role === 'assistant'
      }
    })
    await service.offer(candidate())
    expect(created).toEqual(['greeting'])
    expect(threads.size).toBe(0)
  })

  it('AC-3.8 (035) the next day starts another conversation', async () => {
    const { world, threads, service } = setup()
    await service.offer(candidate())
    world.now = at(12, 0, 11)
    await service.offer(candidate({ id: 'c2' }))
    expect(threads.size).toBe(2)
  })

  it('AC-3.8 (035) a routine or house notice that already notified the desktop is only written down', async () => {
    const { threads, notices, service } = setup()
    await service.offer(candidate({ desktopAlreadyNotified: true }))
    expect(notices).toHaveLength(0)
    expect([...threads.values()][0].messages).toHaveLength(1)
  })

  it('AC-3.4 (035) a deferred candidate delivers when the person is free', async () => {
    let running = true
    const { world, threads, channels, service } = setup({}, { runActive: () => running })
    await service.offer(candidate())
    // The run holds the desktop back; Telegram and the phone are not affected.
    expect(threads.size).toBe(0)
    expect(channels.telegram.delivered).toHaveLength(1)
    await service.tick()
    expect(threads.size).toBe(0)
    running = false
    // Typing 119 s ago still defers, 121 s delivers.
    service.typing()
    world.now = new Date(world.now.getTime() + 119_000)
    await service.tick()
    expect(threads.size).toBe(0)
    world.now = new Date(world.now.getTime() + 2_000)
    await service.tick()
    expect([...threads.values()][0].messages).toHaveLength(1)
    // Delivered once.
    await service.tick()
    expect([...threads.values()][0].messages).toHaveLength(1)
  })

  it('AC-3.4 (035) a deferred candidate past its expiry is dropped, and so is one from yesterday', async () => {
    let running = true
    const { world, threads, service } = setup({}, { runActive: () => running })
    await service.offer(candidate({ id: 'a', itemKey: 'a', expiresAt: world.now.getTime() + 60_000 }))
    await service.offer(candidate({ id: 'b', itemKey: 'b' }))
    world.now = new Date(world.now.getTime() + 120_000)
    running = false
    await service.tick()
    // `a` expired; `b` has no expiry and is still today's, so it goes.
    expect([...threads.values()][0].messages.map((m) => m.initiative?.id)).toEqual(['b'])
    running = true
    await service.offer(candidate({ id: 'c', itemKey: 'c' }))
    // `c` has no expiry either: it dies at the day edge (BR-8).
    world.now = at(12, 0, 11)
    running = false
    await service.tick()
    expect([...threads.values()].flatMap((t) => t.messages).map((m) => m.initiative?.id)).toEqual(['b'])
  })
})

describe('initiative event sources (spec 035 T14)', () => {
  function sources(initiatives: Partial<InitiativeSettings> = {}) {
    const h = harness({ initiatives })
    const offered: Candidate[] = []
    let n = 0
    const events = new InitiativeSources({
      offer: async (c) => {
        offered.push(c)
      },
      settings: () => h.world.settings,
      now: () => h.world.now,
      id: () => `id${++n}`
    })
    return { ...h, offered, events }
  }

  it('AC-2.4 (035) an event becomes a candidate at once', () => {
    const { world, offered, events } = sources()
    events.routineFinished({ routineId: 'r1', name: 'Resumen', threadId: 'th1', body: 'Hecho: 3 mails' })
    events.houseNotice({ title: 'Puerta', body: 'Abierta' })
    expect(offered).toHaveLength(2)
    expect(offered[0]).toMatchObject({ source: 'routines', kind: 'initiative', category: 'routine-finished', itemKey: 'th1', text: 'Hecho: 3 mails', desktopAlreadyNotified: true, createdAt: world.now.getTime() })
    expect(offered[0].why).toBe('terminó la rutina Resumen')
    expect(offered[1]).toMatchObject({ source: 'house', category: 'house-notice', desktopAlreadyNotified: true })
    expect(offered[1].text).toBe('Puerta\nAbierta')
    // The item key is not the notice text.
    expect(offered[1].itemKey).not.toContain('Puerta')
    expect(() => CandidateSchema.parse(offered[0])).not.toThrow()
    expect(() => CandidateSchema.parse(offered[1])).not.toThrow()
  })

  it('AC-2.4 (035) each source is rate limited on its own', () => {
    const { world, offered, events } = sources()
    events.routineFinished({ routineId: 'r1', name: 'A', threadId: 't1', body: 'x' })
    world.now = new Date(world.now.getTime() + 10_000)
    events.routineFinished({ routineId: 'r1', name: 'A', threadId: 't2', body: 'x' })
    // The house is another source: not held back by the routine.
    events.houseNotice({ title: 'T', body: 'b' })
    expect(offered.map((c) => c.source)).toEqual(['routines', 'house'])
    world.now = new Date(world.now.getTime() + 25_000)
    events.routineFinished({ routineId: 'r1', name: 'A', threadId: 't3', body: 'x' })
    expect(offered).toHaveLength(3)
  })

  it('AC-2.4 (035) a source that is off, or initiatives off, produces nothing and uses none of its quota', () => {
    const off = sources({ sources: { ...defaultSettings('es').initiatives.sources, routines: false, house: true } })
    off.events.routineFinished({ routineId: 'r1', name: 'A', threadId: 't1', body: 'x' })
    expect(off.offered).toHaveLength(0)
    const master = sources({ enabled: false })
    master.events.houseNotice({ title: 'T', body: 'b' })
    expect(master.offered).toHaveLength(0)
  })
})

describe('initiative service: feedback and prompt counting (spec 035 T15)', () => {
  const unique = (n: number): Candidate => candidate({ id: `c${n}`, itemKey: `k${n}` })

  it('AC-4.3 (035) the service silences a category after two not-now and drops it afterwards', async () => {
    const { channels, store, service } = harness()
    await service.offer(unique(1))
    service.feedback('c1', 'notNow')
    // One not-now drops that item for the day, nothing more.
    await service.offer(candidate({ id: 'again', itemKey: 'k1' }))
    expect(channels.desktop.delivered.map((d) => d.id)).toEqual(['c1'])
    await service.offer(unique(2))
    service.feedback('c2', 'notNow')
    expect(service.status().silenced).toEqual(['routine-finished'])
    await service.offer(unique(3))
    expect(channels.desktop.delivered.map((d) => d.id)).toEqual(['c1', 'c2'])
    expect(store.state.sent.find((e) => e.id === 'c1')?.answer).toBe('notNow')
  })

  it('AC-4.2 (035) useful is recorded and breaks the streak', async () => {
    const { store, service } = harness()
    for (const [n, answer] of [[1, 'notNow'], [2, 'useful'], [3, 'notNow']] as const) {
      await service.offer(unique(n))
      service.feedback(`c${n}`, answer)
    }
    expect(service.status().silenced).toEqual([])
    expect(store.state.categories['routine-finished']).toEqual({ notNowStreak: 1, silenced: false })
  })

  it('AC-4.4 (035) never silences at once, and re-enabling delivers again with the streak at zero', async () => {
    const { channels, store, service } = harness()
    await service.offer(unique(1))
    service.feedback('c1', 'never')
    expect(service.status().silenced).toEqual(['routine-finished'])
    await service.offer(unique(2))
    expect(channels.desktop.delivered).toHaveLength(1)
    service.reenable('routine-finished')
    expect(service.status().silenced).toEqual([])
    expect(store.state.categories['routine-finished']).toEqual({ notNowStreak: 0, silenced: false })
    await service.offer(unique(3))
    expect(channels.desktop.delivered.map((d) => d.id)).toEqual(['c1', 'c3'])
  })

  it('AC-4.2 (035) an answer marks its message, and a second answer to the same one changes nothing', async () => {
    const answered: unknown[] = []
    const { store, service } = harness({ deps: { answered: (...args) => void answered.push(args) } })
    await service.offer(unique(1))
    service.feedback('c1', 'useful')
    service.feedback('c1', 'never')
    expect(answered).toEqual([[undefined, 'c1', 'useful']])
    expect(store.state.categories['routine-finished']).toEqual({ notNowStreak: 0, silenced: false })
    service.feedback('nope', 'never')
    expect(service.status().silenced).toEqual([])
  })

  it('AC-4.6 (035) a channel pauses after five unanswered and resumes when the person writes', async () => {
    const { world, channels, service } = harness({ initiatives: { channels: { desktop: true, telegram: false, phone: false, whatsapp: false } } })
    for (const [n, day] of [[1, 10], [2, 10], [3, 10], [4, 11], [5, 11]] as const) {
      world.now = at(12, 0, day)
      await service.offer(unique(n))
    }
    expect(channels.desktop.delivered).toHaveLength(5)
    expect(service.status().pausedChannels).toEqual(['desktop'])
    world.now = at(12, 0, 12)
    await service.offer(unique(6))
    expect(channels.desktop.delivered).toHaveLength(5)
    // The person writes: it resumes.
    service.personPrompt()
    expect(service.status().pausedChannels).toEqual([])
    await service.offer(unique(7))
    expect(channels.desktop.delivered).toHaveLength(6)
  })

  it('AC-4.6 (035) opening or answering an initiative resumes the channel too', async () => {
    const { world, store, service } = harness({ initiatives: { channels: { desktop: true, telegram: false, phone: false, whatsapp: false } } })
    for (const [n, day] of [[1, 10], [2, 10], [3, 10], [4, 11], [5, 11]] as const) {
      world.now = at(12, 0, day)
      await service.offer(unique(n))
    }
    expect(service.status().pausedChannels).toEqual(['desktop'])
    service.feedback('c5', 'useful')
    expect(service.status().pausedChannels).toEqual([])
    expect(store.state.runs.desktop).toEqual({ unanswered: 0, paused: false })
  })

  it('AC-9.4 (035) a prompt counts when sent; with initiatives off nothing is kept', async () => {
    const { world, store, service } = harness()
    service.personPrompt()
    service.personPrompt()
    expect(store.state.prompts).toEqual({ '2026-11-10': 2 })
    // The 02:00 edge: 01:59 still belongs to the day before.
    world.now = at(1, 59, 11)
    service.personPrompt()
    expect(store.state.prompts).toEqual({ '2026-11-10': 3 })
    const off = harness({ initiatives: { enabled: false } })
    off.service.personPrompt()
    expect(off.store.state.prompts).toEqual({})
    expect(existsSync(off.file)).toBe(false)
  })

  it('AC-1.4 (035) the status view holds counts and the allowance, no text', async () => {
    const { world, service } = harness()
    await service.offer(unique(1))
    const status = service.status()
    expect(status).toMatchObject({ enabled: true, counts: { desktop: 1, telegram: 1, phone: 1, whatsapp: 0 }, budget: 3, allowance: { used: 0, limit: 5 }, silenced: [], pausedChannels: [] })
    expect(JSON.stringify(status)).not.toContain('SECRET')
    expect(world.logs.join('')).not.toContain('SECRET')
  })

  it('AC-4.2 (035) the status is broadcast after a change', async () => {
    const seen: unknown[] = []
    const { service } = harness({ deps: { broadcast: (status) => void seen.push(status) } })
    await service.offer(unique(1))
    service.feedback('c1', 'never')
    expect(seen.length).toBeGreaterThan(0)
    expect((seen.at(-1) as { silenced: string[] }).silenced).toEqual(['routine-finished'])
  })
})

describe('initiative state and the data export (spec 035 T18, plan §10 G7)', () => {
  it('AC-7.2 (035) the state file travels with «Exportar mis datos» and holds no text', () => {
    const data = temp()
    const target = temp()
    const store = new InitiativeStore(join(data, 'initiative-state.json'), () => {})
    store.update((s) => ({ ...s, prompts: { '2026-11-10': 2 } }))
    const out = exportPersonalData(data, target, new Date(2026, 10, 10))
    expect(JSON.parse(readFileSync(join(out, 'initiative-state.json'), 'utf8')).prompts).toEqual({ '2026-11-10': 2 })
  })
})

describe('initiative service: the heartbeat tick (spec 035 T26)', () => {
  const found = { kind: 'found' as const, candidates: [{ itemKey: 'reminder:dentist', category: 'reminder', text: 'The dentist is tomorrow.', why: 'a reminder for tomorrow' }] }
  function beat(outcomes: PassOutcome[], spent = 0, options: Parameters<typeof harness>[0] = {}) {
    const calls = { n: 0 }
    const heartbeat = {
      run: async () => outcomes[Math.min(calls.n++, outcomes.length - 1)],
      spentToday: () => spent
    }
    const h = harness({ ...options, deps: { heartbeat, runActive: () => runActive.value, choice: () => ({ provider: 'meta', model: 'eco' }), ...options.deps } })
    return { ...h, calls }
  }
  const runActive = { value: false }
  const advance = (world: { now: Date }, ms: number): void => {
    world.now = new Date(world.now.getTime() + ms)
  }

  it('AC-2.1 (035) a pass runs inside active hours, not while a run of the person is in progress', async () => {
    runActive.value = true
    const { world, service, calls } = beat([{ kind: 'silent' }])
    await service.tick()
    expect(calls.n).toBe(0)
    runActive.value = false
    await service.tick()
    expect(calls.n).toBe(1)
    // The interval is 90 minutes from the pass.
    advance(world, 89 * 60_000)
    await service.tick()
    expect(calls.n).toBe(1)
    advance(world, 60_000)
    await service.tick()
    expect(calls.n).toBe(2)
    // Quiet hours: nothing.
    world.now = at(23, 30)
    advance(world, 0)
    await service.tick()
    expect(calls.n).toBe(2)
    // Initiatives off, or the heartbeat source off: nothing.
    const off = beat([{ kind: 'silent' }], 0, { initiatives: { enabled: false } })
    await off.service.tick()
    const noSource = beat([{ kind: 'silent' }], 0, { initiatives: { sources: { heartbeat: false, routines: true, approvals: true, house: true, mail: false, contacts: true } } })
    await noSource.service.tick()
    expect(off.calls.n + noSource.calls.n).toBe(0)
  })

  it('AC-2.1 (035) heartbeat candidates go through offer and follow the policy', async () => {
    const { world, channels, service, store } = beat([found])
    await service.tick()
    expect(channels.desktop.delivered).toHaveLength(1)
    expect(channels.desktop.delivered[0].why).toContain('a reminder for tomorrow')
    expect(store.state.sent[0]).toMatchObject({ source: 'heartbeat', kind: 'initiative', category: 'reminder', itemKey: 'reminder:dentist' })
    // Not stored as text.
    expect(JSON.stringify(store.state.sent)).not.toContain('The dentist')
    // A day's second pass finding the same item is a duplicate: delivered once.
    advance(world, 90 * 60_000)
    await service.tick()
    expect(channels.desktop.delivered).toHaveLength(1)
  })

  it('AC-2.2 (035) a silent pass keeps only the counter; a blocked pass is not a pass', async () => {
    const { world, service, store } = beat([{ kind: 'silent' }, { kind: 'blocked', by: 'offline' }, { kind: 'silent' }])
    await service.tick()
    expect(store.state.heartbeat).toEqual({ lastPassAt: world.now.getTime(), silentPasses: 1 })
    const first = world.now.getTime()
    advance(world, 90 * 60_000)
    await service.tick()
    // Offline: no pass counted, the last pass stays, the status says why, and the next tick tries again.
    expect(store.state.heartbeat).toEqual({ lastPassAt: first, silentPasses: 1 })
    expect(service.status().heartbeat.blockedBy).toBe('offline')
    advance(world, 30_000)
    await service.tick()
    expect(store.state.heartbeat.silentPasses).toBe(2)
    expect(service.status().heartbeat.blockedBy).toBeUndefined()
  })

  it('AC-2.6 (035) the status view carries the model, the last pass, the silent count, the spend and the reason', async () => {
    const { world, service } = beat([{ kind: 'silent' }], 0.04)
    await service.tick()
    expect(service.status().heartbeat).toEqual({ lastPassAt: world.now.getTime(), silentPasses: 1, spentTodayUsd: 0.04 })
    expect(service.status().choice).toEqual({ provider: 'meta', model: 'eco' })
    // The cap spent, a missing key, the read-only mode and the quiet hours are named.
    expect(beat([found], 0.1).service.status().heartbeat.blockedBy).toBe('cap')
    expect(beat([found], 0, { deps: { choice: () => null } }).service.status().heartbeat.blockedBy).toBe('no-key')
    const readOnly = beat([found])
    readOnly.world.settings = { ...readOnly.world.settings, approvalMode: 'blocked' }
    expect(readOnly.service.status().heartbeat.blockedBy).toBe('read-only')
    expect(beat([found], 0, { now: at(23, 30) }).service.status().heartbeat.blockedBy).toBe('quiet')
    // A heartbeat that was never wired (a test, or off) shows no reason.
    expect(harness().service.status().heartbeat).toEqual({ silentPasses: 0, spentTodayUsd: 0 })
  })
})

describe('initiative service: the Telegram strategy (spec 035 T46)', () => {
  function telegramWorld(over: { bound?: boolean; fail?: boolean } = {}) {
    const state = { bound: over.bound ?? true, fail: over.fail ?? false }
    const notified: { id: string; text: string; why: string; buttons?: boolean }[] = []
    const lines: string[] = []
    const strategy = telegramChannel({
      available: () => state.bound,
      notify: async (initiative) => {
        if (state.fail) throw new Error('SECRET-BODY exploded')
        notified.push(initiative)
        return true
      },
      appendLine: (text) => void lines.push(text)
    })
    const desktop = fakeChannel('desktop')
    const h = harness({ deps: { channels: [desktop, strategy] } })
    return { ...h, state, notified, lines, desktop }
  }

  it('AC-3.8 (035) the Telegram strategy delivers when bound and connected and is skipped otherwise', async () => {
    const t = telegramWorld()
    await t.service.offer(candidate({ id: 'c1', text: 'The dentist is tomorrow.', why: 'es mañana' }))
    expect(t.notified).toHaveLength(1)
    expect(t.notified[0]).toMatchObject({ id: 'c1', text: 'The dentist is tomorrow.', buttons: true })
    expect(t.notified[0].why).toContain('es mañana')
    // The line is appended to the Telegram conversation like the greeting's, so a reply has its context.
    expect(t.lines).toHaveLength(1)
    expect(t.lines[0]).toContain('The dentist is tomorrow.')
    expect(t.store.state.sent[0].channels).toEqual(['desktop', 'telegram'])
    // Not bound: skipped, the desktop still delivers.
    const unbound = telegramWorld({ bound: false })
    await unbound.service.offer(candidate())
    expect(unbound.notified).toEqual([])
    expect(unbound.desktop.delivered).toHaveLength(1)
    // Off in the settings: never used, not even asked.
    const off = telegramWorld()
    off.world.settings = { ...off.world.settings, initiatives: { ...off.world.settings.initiatives, channels: { desktop: true, telegram: false, phone: true, whatsapp: false } } }
    await off.service.offer(candidate())
    expect(off.notified).toEqual([])
  })

  it('AC-3.8 (035) a throwing Telegram does not stop the others and is logged without text', async () => {
    const t = telegramWorld({ fail: true })
    await t.service.offer(candidate())
    expect(t.desktop.delivered).toHaveLength(1)
    expect(t.lines).toEqual([])
    expect(t.store.state.sent[0].channels).toEqual(['desktop'])
    expect(t.world.logs.join('\n')).toContain('telegram')
    expect(t.world.logs.join('\n')).not.toContain('SECRET-BODY')
  })

  it('AC-8.15 (035) the result of an asked-for follow-up is a reply: no buttons', async () => {
    const t = telegramWorld()
    await t.service.offer(candidate({ id: 'r1', source: 'followup', kind: 'followup-result', category: 'followup', asked: true }))
    expect(t.notified[0].buttons).toBe(false)
    await t.service.offer(candidate({ id: 'r2', itemKey: 'other', source: 'followup', kind: 'followup-result', category: 'followup', asked: false }))
    expect(t.notified[1].buttons).toBe(true)
  })

  it('AC-4.6 (035) the stop-on-silence counter is per channel: five unanswered on Telegram pause only Telegram', async () => {
    const t = telegramWorld()
    t.world.settings = { ...t.world.settings, initiatives: { ...t.world.settings.initiatives, budgetPerChannel: 10 } }
    for (let n = 1; n <= 5; n++) await t.service.offer(candidate({ id: `c${n}`, itemKey: `k${n}` }))
    expect(t.service.status().pausedChannels).toEqual(['desktop', 'telegram', 'phone'].filter((c) => c !== 'phone'))
    // The person answers on the desktop: only the desktop (and the phone) resume; Telegram stays paused.
    t.service.feedback('c1', 'useful', 'desktop')
    await t.service.offer(candidate({ id: 'c6', itemKey: 'k6' }))
    expect(t.desktop.delivered.map((d) => d.id)).toContain('c6')
    expect(t.notified.map((n) => n.id)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5'])
    // Answering on Telegram resumes it.
    t.service.feedback('c2', 'useful', 'telegram')
    await t.service.offer(candidate({ id: 'c7', itemKey: 'k7' }))
    expect(t.notified.map((n) => n.id)).toContain('c7')
  })
})

describe('initiative service: feedback result (spec 035 T45)', () => {
  it('AC-4.1 (035) feedback says whether the answer was recorded, so a surface can tell a stale button', async () => {
    const { service } = harness()
    await service.offer(candidate())
    expect(service.feedback('nope', 'useful')).toBe(false)
    expect(service.feedback('c1', 'useful')).toBe(true)
    expect(service.feedback('c1', 'never')).toBe(false)
  })
})

describe('initiative service: notable delivery (spec 035 T49)', () => {
  function notableWorld(options: Parameters<typeof harness>[0] = {}) {
    const notified: { id: string; text: string; why: string; buttons?: boolean }[] = []
    const strategy = telegramChannel({ available: () => true, notify: async (i) => (notified.push(i), true), appendLine: () => {} })
    const desktop = fakeChannel('desktop')
    const h = harness({ ...options, deps: { channels: [desktop, strategy], ...options.deps } })
    return { ...h, notified, desktop }
  }
  const notable = (n: number, over: Partial<Candidate> = {}): Candidate =>
    candidate({ id: `n${n}`, itemKey: `nk${n}`, source: 'dream', kind: 'notable', category: 'conversation', text: `Found ${n}`, why: 'it changes where they live', notable: { level: 'urgent', reason: 'it changes where they live' }, ...over })

  it('AC-9.2 (035) a notable item goes to Telegram with reason and buttons as soon as it is found', async () => {
    const t = notableWorld()
    await t.service.offer(notable(1))
    expect(t.notified).toHaveLength(1)
    expect(t.notified[0]).toMatchObject({ id: 'n1', text: 'Found 1', buttons: true })
    expect(t.notified[0].why).toContain('it changes where they live')
    expect(t.notified[0].why).toContain('fuera de lo común')
    // It counts toward the allowance, not the per-channel budget.
    expect(t.service.allowance().used).toBe(1)
    expect(t.service.status().counts).toEqual({ desktop: 0, telegram: 0, phone: 0, whatsapp: 0 })
  })

  it('AC-9.2 (035) the heartbeat\'s notable candidates take the same path', async () => {
    const heartbeat = {
      run: async (): Promise<PassOutcome> => ({ kind: 'found', candidates: [{ itemKey: 'k', category: 'reminder', text: 'Odd thing', why: 'ordinary', notable: { level: 'urgent', reason: 'really odd' } }] }),
      spentToday: () => 0
    }
    const t = notableWorld({ deps: { heartbeat } })
    await t.service.tick()
    expect(t.notified).toHaveLength(1)
    expect(t.notified[0].why).toContain('really odd')
    expect(t.service.allowance().used).toBe(1)
  })

  it('AC-9.3 (035) at night only when the person allowed it, and only on Telegram', async () => {
    const closed = notableWorld({ now: at(23, 30) })
    await closed.service.offer(notable(1))
    expect(closed.notified).toEqual([])
    expect(closed.desktop.delivered).toEqual([])
    expect(closed.store.state.folded.map((f) => f.id)).toEqual(['n1'])
    // Folded for the morning: it does not use the allowance.
    expect(closed.service.allowance().used).toBe(0)
    const open = notableWorld({ now: at(23, 30), initiatives: { notableAtNight: true } })
    await open.service.offer(notable(1))
    expect(open.notified).toHaveLength(1)
    expect(open.desktop.delivered).toEqual([])
    expect(open.service.allowance().used).toBe(1)
  })

  it('AC-9.4 (035) over the allowance a notable item is folded into the next greeting', async () => {
    const t = notableWorld()
    const { limit } = t.service.allowance()
    for (let n = 1; n <= limit; n++) {
      await t.service.offer(notable(n))
      // Answered, so "stop on silence" does not pause the channel before the allowance is reached.
      t.service.feedback(`n${n}`, 'useful', 'telegram')
    }
    expect(t.notified).toHaveLength(limit)
    await t.service.offer(notable(limit + 1))
    expect(t.notified).toHaveLength(limit)
    expect(t.store.state.folded.map((f) => f.id)).toEqual([`n${limit + 1}`])
    expect(t.service.greetingExtras()).toContain(`Found ${limit + 1}`)
    // A duplicate or a silenced category is dropped as usual, with no allowance spent.
    const dup = notableWorld()
    await dup.service.offer(notable(1))
    await dup.service.offer(notable(1, { id: 'again' }))
    expect(dup.notified).toHaveLength(1)
    expect(dup.service.allowance().used).toBe(1)
  })
})

describe('initiative event sources: the dream (spec 035 T49)', () => {
  const item = (level: string, text = 'The flat is sold') => ({ text, why: 'it changes where they live', level, sources: [{ thread: 't1', ts: 1 }] })

  it('AC-9.2 (035) the dream\'s notable items become candidates above the threshold only, keyed by a digest', async () => {
    const offered: Candidate[] = []
    const settings = { ...defaultSettings('es'), initiatives: { ...defaultSettings('es').initiatives, enabled: true } } as Settings
    const sources = new InitiativeSources({ offer: async (c) => void offered.push(c), settings: () => settings, now: () => at(3), id: () => 'id1' })
    sources.dreamNotable([item('urgent'), item('notable', 'A small thing')])
    expect(offered).toHaveLength(1)
    expect(CandidateSchema.safeParse(offered[0]).success).toBe(true)
    expect(offered[0]).toMatchObject({ source: 'dream', kind: 'notable', text: 'The flat is sold', why: 'it changes where they live', notable: { level: 'urgent' } })
    // The key is a digest: the sent log never holds the words (AC-7.2).
    expect(offered[0].itemKey).not.toContain('flat')
    // Initiatives off: nothing is produced.
    offered.length = 0
    settings.initiatives.enabled = false
    sources.dreamNotable([item('urgent')])
    expect(offered).toEqual([])
  })
})

describe('initiative mail source (spec 035 T61)', () => {
  function mailRig(over: { enabled?: boolean; mail?: boolean; configured?: boolean; online?: boolean; fail?: Error; now?: Date } = {}) {
    const clock = { now: over.now ?? at(12) }
    const logs: string[] = []
    const listed: number[] = []
    let headers = [{ from: 'ana@example.com', subject: 'SECRET-SUBJECT', date: clock.now.getTime() - 60_000 }]
    const store = new InitiativeStore(join(temp(), 'initiative-state.json'), (line) => logs.push(line))
    const initiatives = { ...defaultSettings().initiatives, enabled: over.enabled ?? true, sources: { ...defaultSettings().initiatives.sources, mail: over.mail ?? true } }
    const source = new MailSource({
      settings: () => ({ ...defaultSettings(), initiatives }),
      now: () => clock.now,
      focus: () => 'unknown',
      view: () => personalView({ mailAccounts: over.configured === false ? [] : [{ id: 'a', label: 'Work', address: 'w@example.com', imapHost: 'i', imapPort: 993, smtpHost: 's', smtpPort: 465 }], mailDefaultId: 'a', mailSecrets: { a: 'pw' } }),
      online: async () => over.online ?? true,
      list: async (_account, since) => {
        listed.push(since)
        if (over.fail) throw over.fail
        return headers
      },
      store,
      log: (line) => logs.push(line)
    })
    return { source, listed, logs, clock, store, setHeaders: (next: typeof headers) => (headers = next) }
  }

  it('AC-2.7 (035) lists headers since the last check and hands them over until a pass has read them', async () => {
    const r = mailRig()
    await r.source.tick()
    expect(r.listed).toHaveLength(1)
    expect(r.source.headers()).toHaveLength(1)
    expect(r.source.status()).toEqual({ lastCheckAt: r.clock.now.getTime() })
    // Not due again for 3 hours; then it lists from the last success.
    r.clock.now = new Date(r.clock.now.getTime() + 2 * 3_600_000)
    await r.source.tick()
    expect(r.listed).toHaveLength(1)
    const firstAt = r.store.state.mail.lastOkAt as number
    r.clock.now = new Date(firstAt + 3 * 3_600_000)
    await r.source.tick()
    expect(r.listed).toEqual([firstAt - 3 * 3_600_000, firstAt])
    expect(r.source.headers()).toHaveLength(2)
    r.source.consumed()
    expect(r.source.headers()).toEqual([])
    // The state file holds times only, never a sender or a subject.
    expect(JSON.stringify(r.store.state)).not.toContain('SECRET-SUBJECT')
  })

  it('AC-2.7 (035) a source that is off is never read; no account, no network and a failed login run nothing and say why', async () => {
    for (const over of [{ mail: false, contacts: true }, { enabled: false }]) {
      const r = mailRig(over)
      await r.source.tick()
      expect(r.listed).toEqual([])
      expect(r.source.status()).toEqual({})
    }
    const noAccount = mailRig({ configured: false })
    await noAccount.source.tick()
    expect(noAccount.listed).toEqual([])
    expect(noAccount.source.status()).toEqual({ blockedBy: 'no-account' })
    const offline = mailRig({ online: false })
    await offline.source.tick()
    expect(offline.listed).toEqual([])
    expect(offline.source.status()).toEqual({ blockedBy: 'offline' })
    // A failed login is one attempt, not one a tick; the reason shows and no text of the error is logged.
    const login = mailRig({ fail: new ToolError('tool.email.authRejected', { error: 'SECRET-PASSWORD-HINT' }) })
    await login.source.tick()
    await login.source.tick()
    expect(login.listed).toHaveLength(1)
    expect(login.source.status()).toMatchObject({ blockedBy: 'login' })
    expect(login.logs.join('\n')).not.toContain('SECRET')
    // Quiet hours: nothing runs.
    const night = mailRig({ now: at(23, 30) })
    await night.source.tick()
    expect(night.listed).toEqual([])
  })
})

describe('initiative service: the mail source in the tick (spec 035 T61, T62)', () => {
  const stubMail = () => {
    const mail = { ticks: 0, consumed: 0, tick: async () => void mail.ticks++, consumedNow: () => void mail.consumed++ }
    return { mail, deps: { tick: mail.tick, consumed: mail.consumedNow, status: () => ({ lastCheckAt: 5 }) } }
  }
  const found = { kind: 'found' as const, candidates: [{ itemKey: 'mail:1', category: 'mail', text: 'A mail from your boss.', why: 'it looks urgent' }] }

  it('AC-2.7 (035) the tick runs the mail check, a pass that ran consumes the headers, a blocked one keeps them, the status carries the line', async () => {
    const ran = stubMail()
    const run = async (): Promise<PassOutcome> => ({ kind: 'silent' })
    const sources = { ...defaultSettings('es').initiatives.sources, mail: true }
    const { service } = harness({ initiatives: { sources }, deps: { mail: ran.deps, heartbeat: { run, spentToday: () => 0 }, choice: () => ({ provider: 'meta', model: 'eco' }) } })
    await service.tick()
    expect(ran.mail.ticks).toBe(1)
    expect(ran.mail.consumed).toBe(1)
    expect(service.status().mail).toEqual({ lastCheckAt: 5 })
    const blocked = stubMail()
    const b = harness({ initiatives: { sources }, deps: { mail: blocked.deps, heartbeat: { run: async () => ({ kind: 'blocked', by: 'offline' }), spentToday: () => 0 }, choice: () => ({ provider: 'meta', model: 'eco' }) } })
    await b.service.tick()
    expect(blocked.mail.consumed).toBe(0)
    // A found candidate is delivered like any other and the headers are used up.
    const f = stubMail()
    const delivered = harness({ initiatives: { sources }, deps: { mail: f.deps, heartbeat: { run: async () => found, spentToday: () => 0 }, choice: () => ({ provider: 'meta', model: 'eco' }) } })
    await delivered.service.tick()
    expect(delivered.channels.desktop.delivered).toHaveLength(1)
    expect(f.mail.consumed).toBe(1)
    // The source off: no line in the status.
    const off = harness({ deps: { mail: stubMail().deps } })
    expect(off.service.status().mail).toBeUndefined()
  })
})

describe('initiative service: the phone strategy (spec 035 T57)', () => {
  it('AC-3.8 (035) the phone strategy sends the content-free push when available and is skipped otherwise; a result uses it too', async () => {
    const pushes: number[] = []
    let ready = true
    const strategy = phoneChannel({ available: () => ready, notify: async () => void pushes.push(1) })
    const desktop = fakeChannel('desktop')
    const h = harness({ deps: { channels: [desktop, strategy] } })
    await h.service.offer(candidate({ id: 'c1' }))
    expect(pushes).toHaveLength(1)
    expect(h.store.state.sent[0].channels).toEqual(['desktop', 'phone'])
    // The push carries no text of the candidate: the strategy is given none.
    expect(strategy.deliver.length).toBeLessThanOrEqual(2)
    // A follow-up result goes to the phone as well (AC-8.15).
    await h.service.offer(candidate({ id: 'c2', itemKey: 'f:1', kind: 'followup-result', source: 'followup', category: 'followup', asked: true }))
    expect(pushes).toHaveLength(2)
    // Not available (History off, remote off, no phone): skipped, the desktop still delivers.
    ready = false
    await h.service.offer(candidate({ id: 'c3', itemKey: 'item-3' }))
    expect(pushes).toHaveLength(2)
    expect(desktop.delivered.map((d) => d.id)).toEqual(['c1', 'c2', 'c3'])
  })
})

describe('initiative service: quality review of the engine (spec 035 plan §12)', () => {
  function held(deps: Partial<InitiativeServiceDeps> = {}, over: Parameters<typeof harness>[0] = {}) {
    const flag = { running: true }
    const h = harness({ ...over, deps: { runActive: () => flag.running, ...deps } })
    return { ...h, flag }
  }

  it('AC-3.4 (035) a deferred item is decided again when it is delivered: quiet hours fold it into the greeting', async () => {
    const t = held()
    await t.service.offer(candidate())
    expect(t.channels.desktop.delivered).toHaveLength(0)
    t.flag.running = false
    t.world.now = at(23, 30)
    await t.service.tick()
    expect(t.channels.desktop.delivered).toHaveLength(0)
    expect(t.store.state.folded.map((f) => f.id)).toEqual(['c1'])
    expect(t.store.state.deferred).toEqual([])
  })

  it('AC-3.4 (035) a deferred item whose category was silenced meanwhile is dropped at delivery', async () => {
    const t = held()
    await t.service.offer(candidate({ id: 'c0', itemKey: 'other' }))
    t.service.feedback('c0', 'never', 'telegram')
    await t.service.offer(candidate({ id: 'c1', itemKey: 'k1', category: 'mail', source: 'mail' }))
    t.service.feedback('c1', 'never', 'telegram')
    t.flag.running = false
    await t.service.tick()
    expect(t.channels.desktop.delivered).toHaveLength(0)
    expect(t.store.state.folded).toEqual([])
  })

  it('AC-3.4 (035) a deferred item survives a restart and is delivered by the next process', async () => {
    const t = held()
    await t.service.offer(candidate())
    const store = new InitiativeStore(t.file, () => {}, () => t.world.now.getTime())
    const desktop = fakeChannel('desktop')
    const again = new InitiativeService({ store, settings: () => t.world.settings, now: () => t.world.now, channels: [desktop], focus: () => 'off', log: () => {}, audit: () => {} })
    await again.tick()
    expect(desktop.delivered.map((d) => d.id)).toEqual(['c1'])
  })

  it('AC-3.5 (035) nothing delivered: no dedupe entry, so the item can be offered again', async () => {
    const t = harness()
    for (const channel of Object.values(t.channels)) channel.fail = true
    await t.service.offer(candidate())
    expect(t.store.state.sent).toEqual([])
    for (const channel of Object.values(t.channels)) channel.fail = false
    await t.service.offer(candidate({ id: 'c2' }))
    expect(t.channels.desktop.delivered.map((d) => d.id)).toEqual(['c2'])
  })

  it('AC-8.15 (035) a follow-up result that no channel delivered is kept for the greeting, not lost', async () => {
    const t = harness()
    for (const channel of Object.values(t.channels)) channel.fail = true
    await t.service.offer(candidate({ id: 'f', source: 'followup', kind: 'followup-result', category: 'followup', itemKey: 'f1:found', text: 'FOUND-IT' }))
    expect(t.store.state.folded.map((f) => f.text)).toEqual(['FOUND-IT'])
  })

  it('AC-3.3 (035) items waiting for the desktop count against the budget at decision time', async () => {
    const t = held()
    for (const n of [1, 2, 3, 4]) await t.service.offer(candidate({ id: `c${n}`, itemKey: `k${n}` }))
    // Telegram and the phone are open too: three go, the fourth is over the budget on every channel.
    expect(t.channels.telegram.delivered).toHaveLength(3)
    expect(t.store.state.folded.map((f) => f.id)).toEqual(['c4'])
  })

  it('AC-3.3 (035) two offers at once cannot both take the last place of the budget', async () => {
    const t = harness({ initiatives: { budgetPerChannel: 1 } })
    await Promise.all([t.service.offer(candidate({ id: 'a', itemKey: 'a' })), t.service.offer(candidate({ id: 'b', itemKey: 'b' }))])
    expect(t.channels.telegram.delivered).toHaveLength(1)
  })

  it('AC-3.5 (035) the same item offered twice at once is delivered once', async () => {
    const t = harness()
    await Promise.all([t.service.offer(candidate()), t.service.offer(candidate({ id: 'c2' }))])
    expect(t.channels.desktop.delivered).toHaveLength(1)
  })

  it('plan §10 G4 (035) the folded list keeps the 20 newest and a heartbeat item expires after the next day', async () => {
    const t = harness({ now: at(23, 30) })
    for (let n = 1; n <= 25; n++) await t.service.offer(candidate({ id: `n${n}`, itemKey: `k${n}`, source: 'heartbeat', category: 'reminder' }))
    expect(t.store.state.folded).toHaveLength(20)
    expect(t.store.state.folded[0].id).toBe('n6')
    expect(t.store.state.folded[0].expiresAt).toBeGreaterThan(at(23, 30).getTime())
    expect(t.store.state.folded[0].expiresAt).toBeLessThanOrEqual(at(23, 30).getTime() + 2 * DAY)
  })

  it('AC-7.2 (035) «Borrar mi historial» keeps the day\'s allowance', async () => {
    const t = harness()
    t.service.useAllowance()
    t.service.clear()
    expect(t.service.allowance().used).toBe(1)
  })
})

describe('initiative service: the heartbeat pass can be stopped (spec 035 plan §12)', () => {
  function pending(over: Parameters<typeof harness>[0] = {}) {
    const seen: AbortSignal[] = []
    const heartbeat = { run: (signal: AbortSignal) => (seen.push(signal), new Promise<PassOutcome>(() => {})), spentToday: () => 0 }
    const h = harness({ ...over, deps: { heartbeat, choice: () => ({ provider: 'meta', model: 'eco' }), ...over.deps } })
    return { ...h, seen }
  }

  it('AC-1.1 (035) «Borrar mi historial» aborts the pass in the air', async () => {
    const t = pending()
    void t.service.tick()
    await Promise.resolve()
    await Promise.resolve()
    expect(t.seen).toHaveLength(1)
    expect(t.seen[0].aborted).toBe(false)
    t.service.clear()
    expect(t.seen[0].aborted).toBe(true)
  })

  it('AC-1.1 (035) turning initiatives off or going read-only aborts the pass at the next tick', async () => {
    for (const stop of [(s: Settings) => void (s.initiatives.enabled = false), (s: Settings) => void (s.approvalMode = 'blocked')]) {
      const t = pending()
      void t.service.tick()
      await Promise.resolve()
      await Promise.resolve()
      stop(t.world.settings)
      await t.service.tick()
      expect(t.seen[0].aborted).toBe(true)
    }
  })
})

describe('initiative state store: a bad section costs only itself (spec 035 plan §12)', () => {
  it('AC-7.2 (035) one invalid section is reset, the others are kept, and the file is backed up before it is rewritten', () => {
    const file = join(temp(), 'initiative-state.json')
    const logs: string[] = []
    writeFileSync(file, JSON.stringify({ sent: 'SECRET-BODY', prompts: { '2026-11-10': 3 }, allowance: { day: '2026-11-10', used: 2 } }))
    const store = new InitiativeStore(file, (line) => logs.push(line), () => 1)
    expect(store.state.sent).toEqual([])
    expect(store.state.prompts).toEqual({ '2026-11-10': 3 })
    expect(store.state.allowance).toEqual({ day: '2026-11-10', used: 2 })
    expect(existsSync(`${file}.bad`)).toBe(true)
    expect(logs.join('\n')).not.toContain('SECRET')
    // The backup is personal data too: erasing the history erases it.
    store.clear()
    expect(existsSync(`${file}.bad`)).toBe(false)
  })

  it('AC-7.2 (035) an unreadable file is backed up before the state starts empty', () => {
    const file = join(temp(), 'initiative-state.json')
    writeFileSync(file, '{"sent": SECRET-BODY')
    new InitiativeStore(file, () => {}, () => 1)
    expect(readFileSync(`${file}.bad`, 'utf8')).toContain('SECRET-BODY')
  })
})

describe('the contacts source on the engine (spec 043)', () => {
  const inbox = (id: string, over: Partial<Candidate> = {}): Candidate => candidate({ id, source: 'contacts', kind: 'contact', category: 'contact-inbox', itemKey: `inbox:${id}`, text: 'Messages are waiting', why: 'w', ...over })

  it('AC-9.6 (043) feedback on a contacts candidate silences its category: never, and two not-now', async () => {
    const never = harness()
    await never.service.offer(inbox('k1'))
    expect(never.channels.desktop.delivered).toHaveLength(1)
    never.service.feedback('k1', 'never')
    await never.service.offer(inbox('k2'))
    expect(never.channels.desktop.delivered).toHaveLength(1)
    expect(never.service.status().silenced).toContain('contact-inbox')

    const twice = harness()
    for (const id of ['n1', 'n2']) {
      await twice.service.offer(inbox(id))
      twice.service.feedback(id, 'notNow')
    }
    await twice.service.offer(inbox('n3'))
    expect(twice.channels.desktop.delivered.map((d) => d.id)).toEqual(['n1', 'n2'])
  })

  it('AC-9.4 (043) a contacts candidate uses the allowance pool and not the channel budget', async () => {
    const t = harness()
    for (let i = 0; i < 5; i++) await t.service.offer(inbox(`p${i}`))
    expect(t.service.status().counts.desktop).toBe(0)
    expect(t.service.allowance().used).toBeGreaterThan(0)
  })
})

describe('initiative service: Focus and away readers (spec 035 T58, T59; plan §12 O-2, O-3)', () => {
  it('AC-3.2 (035) a reader that answers on makes the engine quiet, and one that fails means the clock decides', async () => {
    const on = harness({ deps: { focus: () => 'on' } })
    await on.service.offer(candidate())
    expect(on.channels.desktop.delivered).toHaveLength(0)
    expect(on.store.state.folded.map((f) => f.id)).toEqual(['c1'])
    const broken = harness({
      deps: {
        focus: () => {
          throw new Error('no reader')
        }
      }
    })
    await broken.service.offer(candidate())
    expect(broken.channels.desktop.delivered.map((d) => d.id)).toEqual(['c1'])
    // Nothing of the failure but a name reaches the log.
    expect(broken.world.logs.join('\n')).not.toContain('no reader')
  })

  it('AC-3.4 (035) a locked or idle desktop is away: only the desktop waits, and it delivers when the person is back', async () => {
    const reading: { locked: boolean; idleSec: number; at: number } | undefined = { locked: true, idleSec: 0, at: 0 }
    const t = harness({ deps: { activity: () => ({ ...reading, at: t.world.now.getTime() }) } })
    await t.service.offer(candidate())
    expect(t.channels.desktop.delivered).toHaveLength(0)
    expect(t.channels.telegram.delivered).toHaveLength(1)
    reading.locked = false
    await t.service.tick()
    expect(t.channels.desktop.delivered.map((d) => d.id)).toEqual(['c1'])
    // Without a reading (switch off, no news from main) the desktop is treated as present.
    const unknown = harness({ deps: { activity: () => undefined } })
    await unknown.service.offer(candidate())
    expect(unknown.channels.desktop.delivered).toHaveLength(1)
  })
})
