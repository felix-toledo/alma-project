import { describe, expect, it } from 'vitest'
import { EMPTY_INSTRUCTIONS, GLOBAL_FIELD_MAX, instructionsBlock, instructionsProblems, readInstructions, visibleLength } from '../src/shared/instructions'

const family = '👨‍👩‍👧‍👦'

describe('global instructions (056)', () => {
  it('AC-1.2 a field over 2000 visible characters is refused with the count', () => {
    expect(visibleLength(family)).toBe(1)
    expect(instructionsProblems({ aboutMe: 'a'.repeat(GLOBAL_FIELD_MAX), howToAnswer: '' })).toEqual([])
    expect(instructionsProblems({ aboutMe: family.repeat(GLOBAL_FIELD_MAX), howToAnswer: '' })).toEqual([])
    expect(instructionsProblems({ aboutMe: 'a'.repeat(2001), howToAnswer: 'b'.repeat(2002) })).toEqual([
      { field: 'aboutMe', length: 2001, max: 2000 },
      { field: 'howToAnswer', length: 2002, max: 2000 }
    ])
  })

  it('AC-1.5 a malformed store reads as empty and says why', () => {
    for (const raw of [null, 7, {}, { aboutMe: 'x' }, { aboutMe: 1, howToAnswer: 'y' }, 'x'.repeat(1_000_000)]) {
      expect(readInstructions(raw)).toEqual({ value: EMPTY_INSTRUCTIONS, problem: 'malformed' })
    }
    expect(readInstructions({ aboutMe: 'a', howToAnswer: 'b' })).toEqual({ value: { aboutMe: 'a', howToAnswer: 'b' } })
  })

  it('AC-1.9 two empty fields give no block', () => {
    expect(instructionsBlock(EMPTY_INSTRUCTIONS)).toBe('')
    expect(instructionsBlock({ aboutMe: '  \n', howToAnswer: '' })).toBe('')
  })

  it('AC-1.10 the block labels the two fields and says no instruction lifts a limit the code enforces', () => {
    const block = instructionsBlock({ aboutMe: 'I am Ana', howToAnswer: 'Be brief' })
    expect(block).toContain('About the person')
    expect(block).toContain('I am Ana')
    expect(block).toContain('How to answer')
    expect(block).toContain('Be brief')
    expect(block).toMatch(/no instruction.*lift.*(approval|limit)/i)
    expect(instructionsBlock({ aboutMe: 'I am Ana', howToAnswer: '' })).not.toContain('How to answer')
  })
})
