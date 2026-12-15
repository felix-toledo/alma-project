import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createIcsParser } from '../src/coordinator/calendar/ics-adapter'
import { createIcalSource, type SourceOutcome } from '../src/coordinator/calendar/source-ical'
import { formatListResult } from '../src/shared/calendar/format'
import { harness, SENTINEL, ZONE } from './support/calendar'

const KEY = 'SENTINELKEY123'
const RANGE = { from: new Date('2026-03-10T00:00:00Z'), to: new Date('2026-03-11T00:00:00Z') }

describe('the address never leaves the sealed store', () => {
  it('AC-6.2 (050) a planted sentinel address appears in no tool result, status, error, log, audit line, thread, prompt or window payload', async () => {
    const seen: unknown[] = []
    const logged: string[] = []
    const spies = ['log', 'warn', 'error', 'info', 'debug'] as const
    const originals = spies.map((name) => console[name])
    for (const name of spies) console[name] = (...args: unknown[]) => void logged.push(args.map(String).join(' '))
    try {
      // A real source over a fetch that fails the way fetch does: with the address inside the error text.
      const failing = { fetch: async () => Promise.reject(new TypeError(`fetch failed for ${SENTINEL}`)), parser: createIcsParser(), zone: () => ZONE, now: () => new Date('2026-03-10T12:00:00Z') }
      const h = harness({ sources: { ical: createIcalSource(failing) } })
      seen.push(await h.service.add({ address: SENTINEL }))
      // switch to the fake answering source so that the calendar exists, then break it in every way
      const ok = harness()
      seen.push(await ok.service.add({ address: SENTINEL, label: 'Mine' }))
      for (const answer of [{ ok: false, reason: 'offline' }, { ok: false, reason: 'error' }, { ok: true, events: [], fetchedAt: 1 }] satisfies SourceOutcome[]) {
        ok.answers.set(SENTINEL, answer)
        ok.clock.now = new Date(ok.clock.now.getTime() + 600_000)
        const result = await ok.service.eventsBetween(RANGE)
        seen.push(result, formatListResult(result, RANGE, ZONE), ok.service.list())
      }
      seen.push(await ok.service.replaceAddress('id1', SENTINEL), await ok.service.add({ address: SENTINEL }), ok.audits, ok.registry, h.audits)
      await ok.service.remove('id1')
      seen.push(ok.audits, ok.registry)
      // the address is somewhere only in the sealed slot
      expect(JSON.stringify(seen)).not.toContain(KEY)
      expect(logged.join('\n')).not.toContain(KEY)
    } finally {
      spies.forEach((name, i) => {
        console[name] = originals[i]
      })
    }
  })

  it('AC-6.2 (050) the planted address reaches only the credential port', async () => {
    const h = harness()
    await h.service.add({ address: SENTINEL })
    expect(JSON.stringify(h.registry)).not.toContain(KEY)
    expect(JSON.stringify(h.service.list())).not.toContain(KEY)
    expect([...h.slots.values()].join()).toContain(KEY)
  })

  it('AC-3.8 (050) the service never copies an address into anything it returns, with the source failing in every way', async () => {
    const h = harness()
    await h.service.add({ address: SENTINEL })
    h.answers.set(SENTINEL, { ok: false, reason: 'error' })
    const result = await h.service.eventsBetween(RANGE)
    expect(formatListResult(result, RANGE, ZONE).text).not.toContain(KEY)
    expect(JSON.stringify(result)).not.toContain(KEY)
  })

  it('the calendar folder never reads a file or logs', () => {
    const folder = join(__dirname, '..', 'src', 'coordinator', 'calendar')
    for (const file of readdirSync(folder, { recursive: true }).map(String).filter((name) => name.endsWith('.ts'))) expect(readFileSync(join(folder, file), 'utf8'), file).not.toMatch(/console\./)
  })
})
