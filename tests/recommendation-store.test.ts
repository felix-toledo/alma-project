import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exportPersonalData } from '../src/coordinator/privacy'
import { SentEntrySchema } from '../src/coordinator/initiative/store'
import { RecommendationStore } from '../src/coordinator/recommendation/store'
import { isDuplicate } from '../src/shared/initiative/candidate'
import type { Card } from '../src/shared/recommendation/model'
import { sentEntryOf } from '../src/shared/recommendation/admit'

const DAY = 86_400_000
const NOW = new Date(2026, 11, 15, 12, 0).getTime()
const card = (id: string, over: Partial<Card> = {}): Card => ({ id, itemKey: `k-${id}`, kind: 'mail', title: `TITLE ${id}`, reason: 'why', task: 'do it', origin: 'dream', sources: ['mail'], state: 'recommended', createdAt: NOW, ...over })

let dir: string
const logs: string[] = []
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alma-rec-'))
  logs.length = 0
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))
const open = (now = NOW) => new RecommendationStore(join(dir, 'recommendations.json'), (line) => logs.push(line), () => now)

describe('recommendation store', () => {
  it('AC-3.8 an admitted card is in the sent log as recommendation, not as a push', () => {
    const entry = sentEntryOf(card('c1', { itemKey: 'mail:ana' }), NOW)
    expect(entry).toMatchObject({ source: 'recommendation', kind: 'recommendation', itemKey: 'mail:ana', category: 'mail', channels: [], at: NOW })
    expect(SentEntrySchema.safeParse(entry).success).toBe(true)
    // so the day's duplicate rule and the 90-day retention apply, with no channel count touched
    expect(isDuplicate([entry], 'recommendation', 'mail:ana', new Date(NOW))).toBe(true)
    expect(isDuplicate([entry], 'recommendation', 'mail:other', new Date(NOW))).toBe(false)
    // the sent log never holds the card's words
    expect(JSON.stringify(entry)).not.toMatch(/TITLE|why|do it/)
  })
  it('AC-7.3 export, erase and retention', () => {
    const store = open()
    store.update((s) => ({
      ...s,
      cards: [card('live', { createdAt: NOW - 30 * DAY }), card('run', { state: 'running' })],
      history: [card('old', { state: 'done', decidedAt: NOW - 91 * DAY }), card('kept', { state: 'dismissed', decidedAt: NOW - 89 * DAY })]
    }))
    // retention: 90 days for the history; live cards stay until the person acts or they expire
    expect(store.state.history.map((c) => c.id)).toEqual(['kept'])
    expect(store.state.cards.map((c) => c.id)).toEqual(['live', 'run'])
    // atomic write: the file is whole and no temp file is left
    expect(readdirSync(dir)).toEqual(['recommendations.json'])
    expect(JSON.parse(readFileSync(join(dir, 'recommendations.json'), 'utf8')).cards).toHaveLength(2)
    // a second store reads it back
    expect(open().state.cards.map((c) => c.id)).toEqual(['live', 'run'])
    // the export includes the file
    const out = exportPersonalData(dir, join(dir, 'export'), new Date(NOW))
    expect(existsSync(join(out, 'recommendations.json'))).toBe(true)
    // «Borrar mi historial» deletes it
    store.clear()
    expect(existsSync(join(dir, 'recommendations.json'))).toBe(false)
    expect(store.state).toEqual({ cards: [], history: [], spend: null })
  })
  it('AC-7.3 an unreadable file costs only itself', () => {
    writeFileSync(join(dir, 'recommendations.json'), '{not json')
    const store = open()
    expect(store.state.cards).toEqual([])
    expect(logs.join('\n')).toContain('unreadable')
    // one bad section keeps the others
    writeFileSync(join(dir, 'recommendations.json'), JSON.stringify({ cards: 'bad', history: [card('h', { state: 'done', decidedAt: NOW })], spend: { day: '2026-12-15', generationUsd: 0.01, doUsd: 0 } }))
    const partial = open()
    expect(partial.state.cards).toEqual([])
    expect(partial.state.history.map((c) => c.id)).toEqual(['h'])
    expect(partial.state.spend?.generationUsd).toBe(0.01)
    // what the log says holds no card text
    expect(logs.join('\n')).not.toMatch(/TITLE/)
  })
})

describe('recommendation store: the evidence (spec 057 AC-6.2)', () => {
  it('AC-6.2 AC-7.3 a card keeps its evidence across a restart, ages out with the history, and a store written before it loads', () => {
    const first = open()
    first.update((s) => ({ ...s, cards: [card('a', { evidence: 'Ana wrote: send it' })], history: [card('old', { state: 'done', decidedAt: NOW - 91 * DAY, evidence: 'EVIDENCE-WORDS' })] }))
    const again = open()
    expect(again.state.cards[0].evidence).toBe('Ana wrote: send it')
    // the 90-day rule drops the history card and its evidence with it
    expect(JSON.stringify(again.state)).not.toContain('EVIDENCE-WORDS')
    // a file written before the field existed is still read
    writeFileSync(join(dir, 'recommendations.json'), JSON.stringify({ cards: [card('b')], history: [], spend: null }))
    expect(open().state.cards.map((c) => c.id)).toEqual(['b'])
  })
})
