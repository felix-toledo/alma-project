import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../src/shared/defaults'
import { SECTION_STATUS } from '../src/shared/settings-registry'
import { defaultRecommendationSettings } from '../src/shared/recommendation/settings'

describe('recommendation settings wiring', () => {
  it('AC-1.1 a new install has recommendations off, and a chat can never edit them', () => {
    expect(defaultSettings('en').recommendations).toEqual(defaultRecommendationSettings())
    expect(defaultSettings('en').recommendations.enabled).toBe(false)
    expect(SECTION_STATUS.recommendations).toBe('excluded')
  })
})
