import { describe, expect, it } from 'vitest'
import {
  RECOMMENDATION_BOUNDS,
  acceptRecommendationPatch,
  canRead,
  canRun,
  defaultRecommendationSettings,
  sanitizeRecommendationSettings
} from '../src/shared/recommendation/settings'

describe('recommendation settings', () => {
  it('AC-1.4 Do caps are bounded', () => {
    const d = defaultRecommendationSettings()
    expect(d.enabled).toBe(false)
    expect(d.origins).toEqual({ heartbeat: true, dream: true })
    expect(d.sources).toEqual({ conversations: true, notes: true, mail: false })
    expect(d.doCapPerTaskUsd).toBe(0.5)
    expect(d.doCapPerDayUsd).toBe(2)
    expect(RECOMMENDATION_BOUNDS.doCapPerTaskUsd).toEqual({ min: 0.05, max: 5, default: 0.5 })
    const prev = { ...d, doCapPerTaskUsd: 1, doCapPerDayUsd: 3 }
    for (const bad of [Number.NaN, '2', 0.01, 21, null, Infinity]) {
      const next = acceptRecommendationPatch(prev, { doCapPerTaskUsd: bad, doCapPerDayUsd: bad })
      expect(next.doCapPerTaskUsd).toBe(1)
      expect(next.doCapPerDayUsd).toBe(3)
    }
    expect(acceptRecommendationPatch(prev, { doCapPerTaskUsd: 5, doCapPerDayUsd: 0.1 })).toMatchObject({ doCapPerTaskUsd: 5, doCapPerDayUsd: 0.1 })
    expect(sanitizeRecommendationSettings({ doCapPerTaskUsd: 99 }).doCapPerTaskUsd).toBe(0.5)
    expect(sanitizeRecommendationSettings(undefined)).toEqual(d)
  })
})

describe('recommendation canRun', () => {
  const on = { ...defaultRecommendationSettings(), enabled: true }
  const up = { initiativesOn: true, heartbeatSourceOn: true, dreamOn: true }
  it('AC-1.2 switches and defaults on turning on', () => {
    expect(canRun(defaultRecommendationSettings(), 'dream', up)).toBe(false)
    expect(canRun(on, 'heartbeat', up)).toBe(true)
    expect(canRun(on, 'dream', up)).toBe(true)
    expect(canRun({ ...on, origins: { heartbeat: false, dream: true } }, 'heartbeat', up)).toBe(false)
    expect(canRun({ ...on, origins: { heartbeat: true, dream: false } }, 'dream', up)).toBe(false)
    expect(canRun(on, 'heartbeat', { ...up, initiativesOn: false })).toBe(false)
    expect(canRun(on, 'heartbeat', { ...up, heartbeatSourceOn: false })).toBe(false)
    expect(canRun(on, 'dream', { ...up, dreamOn: false })).toBe(false)
    expect(canRun(on, 'dream', { ...up, initiativesOn: false })).toBe(true)
    expect(canRun(on, 'heartbeat', { ...up, dreamOn: false })).toBe(true)
    expect(on.sources.mail).toBe(false)
  })
  it('AC-1.2 a source that is off is never read', () => {
    expect(canRead({ ...on, sources: { ...on.sources, notes: false } }, 'notes')).toBe(false)
    expect(canRead(on, 'mail')).toBe(false)
    expect(canRead({ ...on, sources: { ...on.sources, mail: true } }, 'mail')).toBe(true)
    expect(canRead(defaultRecommendationSettings(), 'conversations')).toBe(false)
  })
})
