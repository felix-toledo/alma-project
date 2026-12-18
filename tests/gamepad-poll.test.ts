import { describe, expect, it } from 'vitest'
import { gamepadPollNeeded } from '../src/shared/gamepad'

describe('gamepad polling', () => {
  it('AC-10.6 polls only while a gamepad is connected', () => {
    expect(gamepadPollNeeded([])).toBe(false)
    expect(gamepadPollNeeded([null, null])).toBe(false)
    expect(gamepadPollNeeded([null, { connected: true }])).toBe(true)
    expect(gamepadPollNeeded([{ connected: false }])).toBe(false)
  })
})
