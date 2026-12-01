// Independent verification of spec 040 (tool activity visibility): an oracle written from the ACs, run over every combination.
import { describe, expect, it } from 'vitest'
import { draftToolsView, hasPersonOutput, planToolSlots, type ToolBlockView, toolVisibility } from '../src/shared/chat/toolActivity'
import type { ToolStatus } from '../src/shared/types'

const STATUSES: (ToolStatus | undefined)[] = ['pending-approval', 'reviewing', 'running', 'done', 'denied', 'error', undefined]
const FLAGS = [false, true]

// The spec's rule, restated: with the setting off only finished calls without person output, and live ones without an approval, fold.
const oracle = (status: ToolStatus | undefined, approval: boolean, output: boolean, setting: boolean): 'show' | 'fold' => {
  if (setting || approval) return 'show'
  if (status === 'running' || status === 'reviewing') return 'fold'
  if (status === 'done' && !output) return 'fold'
  return 'show'
}

const everyBlock = STATUSES.flatMap((status) => FLAGS.flatMap((hasPendingApproval) => FLAGS.map((hasPersonOutput) => ({ status, hasPendingApproval, hasPersonOutput }))))

describe('toolVisibility over every combination (040)', () => {
  it('AC-3.1 AC-2.2 AC-2.3 AC-2.4 AC-2.6 (040) matches the spec rule for every status, approval and output flag, with the setting on and off', () => {
    for (const b of everyBlock) for (const setting of FLAGS) expect(toolVisibility(b, setting), JSON.stringify({ ...b, setting })).toBe(oracle(b.status, b.hasPendingApproval, b.hasPersonOutput, setting))
  })

  it('BR-2 BR-3 (040) approval, error and denied are never folded, whatever else is true of them', () => {
    for (const b of everyBlock) {
      if (b.hasPendingApproval || b.status === 'pending-approval' || b.status === 'error' || b.status === 'denied') expect(toolVisibility(b, false)).toBe('show')
    }
  })

  it('AC-3.1 (040) a status the code has never heard of is shown, not hidden', () => {
    expect(toolVisibility({ status: 'cancelled' as ToolStatus, hasPendingApproval: false, hasPersonOutput: false }, false)).toBe('show')
  })
})

const mk = (id: string, status: ToolStatus | undefined, hasPendingApproval = false, hasPersonOutput = false): ToolBlockView => ({ id, status, hasPendingApproval, hasPersonOutput })
const REPRESENTATIVE = [mk('r', 'running'), mk('d', 'done'), mk('o', 'done', false, true), mk('e', 'error'), mk('x', 'denied'), mk('p', 'pending-approval'), mk('a', 'done', true), mk('v', 'reviewing')]
const sequences = (len: number): ToolBlockView[][] => {
  let out: ToolBlockView[][] = [[]]
  for (let i = 0; i < len; i++) out = out.flatMap((seq) => REPRESENTATIVE.map((b, j) => [...seq, { ...b, id: `${b.id}${i}${j}` }]))
  return out
}

describe('planToolSlots invariants (040)', () => {
  const all = [...sequences(1), ...sequences(2), ...sequences(3)]

  it('AC-2.1 AC-2.5 AC-2.7 (040) over every sequence of up to 3 calls: one summary at most, on the first folded call, with the right count and live flag', () => {
    for (const blocks of all) {
      for (const expanded of FLAGS) {
        const slots = planToolSlots(blocks, false, expanded)
        expect(slots).toHaveLength(blocks.length)
        const folded = blocks.filter((b) => oracle(b.status, b.hasPendingApproval, b.hasPersonOutput, false) === 'fold')
        const summaries = slots.flatMap((s, i) => (s.summary ? [i] : []))
        const label = JSON.stringify({ blocks: blocks.map((b) => b.id), expanded })
        if (!folded.length) expect(summaries, label).toEqual([])
        else {
          expect(summaries, label).toEqual([blocks.indexOf(folded[0])])
          expect(slots[summaries[0]].summary, label).toEqual({ count: folded.length, live: folded.some((b) => b.status === 'running' || b.status === 'reviewing') })
        }
        blocks.forEach((b, i) => {
          expect(slots[i].card, `${label} #${i}`).toBe(folded.includes(b) ? expanded : true)
        })
      }
    }
  })

  it('AC-1.1 (040) with the setting on there is never a summary and every block is a card, expanded or not', () => {
    for (const blocks of all) for (const expanded of FLAGS) expect(planToolSlots(blocks, true, expanded)).toEqual(blocks.map(() => ({ card: true })))
  })

  it('AC-2.2 AC-2.3 AC-2.4 AC-2.6 (040) things that must stay in sight are never counted in the summary, a hidden error cannot hide behind a collapse', () => {
    const slots = planToolSlots([mk('a', 'done'), mk('b', 'error'), mk('c', 'denied'), mk('d', 'pending-approval'), mk('e', 'done', false, true), mk('f', 'done', true), mk('g', 'done')], false, false)
    expect(slots.map((s) => s.card)).toEqual([false, true, true, true, true, true, false])
    expect(slots[0].summary).toEqual({ count: 2, live: false })
  })

  it('AC-2.5 (040) a lone running call is a live line; once it finishes the same slot becomes a plain summary', () => {
    expect(planToolSlots([mk('a', 'running')], false, false)).toEqual([{ card: false, summary: { count: 1, live: true } }])
    expect(planToolSlots([mk('a', 'done')], false, false)).toEqual([{ card: false, summary: { count: 1, live: false } }])
  })

  it('AC-2.5 (040) the draft shows one line however many calls are being written, and nothing when there are none', () => {
    expect(draftToolsView(0, false)).toBe('none')
    expect(draftToolsView(1, false)).toBe('line')
    expect(draftToolsView(500, false)).toBe('line')
    expect(draftToolsView(500, true)).toBe('cards')
    expect(draftToolsView(0, true)).toBe('none')
  })
})

describe('hasPersonOutput edge cases (040 AC-2.6)', () => {
  const run = (name: string, content: string | undefined, is_error?: boolean, input: unknown = {}) => hasPersonOutput({ name, input }, content === undefined ? undefined : { content, is_error }, 'en')

  it('AC-2.6 (040) CRLF line endings, a path with spaces and text before the image line still count as a picture', () => {
    expect(run('generate_image', 'Done.\r\nImage saved: C:\\Users\\a b\\out\\x.png\r\n')).toBe(true)
    expect(run('compose_image', 'Image saved: out/my pic.png')).toBe(true)
  })

  it('AC-2.6 (040) an empty or blank path, a missing result and an error result are not person output', () => {
    expect(run('generate_image', 'Image saved: ')).toBe(false)
    expect(run('generate_image', 'Image saved:    ')).toBe(false)
    expect(run('generate_image', '')).toBe(false)
    expect(run('generate_image', undefined)).toBe(false)
    expect(run('generate_image', 'Image saved: out/a.png', true)).toBe(false)
    expect(run('save_knowledge', 'Saved Alma/Notes/x.md', true)).toBe(false)
    expect(run('remember', 'Remembered', true)).toBe(false)
  })

  it('AC-2.6 (040) tools that make nothing for the person never qualify, even if their text looks like it', () => {
    for (const name of ['read_note', 'read_file', 'web_search', 'delegate_task', 'list_notes', 'search_knowledge']) {
      expect(run(name, 'Image saved: out/a.png\nSaved Alma/Notes/x.md', false, { path: 'a.md' }), name).toBe(false)
    }
  })

  it('AC-2.6 (040) null or odd inputs do not throw', () => {
    expect(run('save_knowledge', 'Saved Alma/x.md', false, null)).toBe(true)
    expect(run('remember', 'ok', false, undefined)).toBe(true)
    expect(run('generate_image', 'Image saved: x.png', false, 'text')).toBe(true)
  })
})
