import { GIB } from './constants'
import type { OllamaModelView } from './capability'

export type Tier = 'small' | 'medium' | 'large'
export interface CuratedModel { tier: Tier; name: string; approxBytes: number; verifiedOn: string }

// Sizes are the manifest totals read from the publisher's registry on 2026-12-20. All three templates carry the tools marker;
// the rule stays the runtime /api/show check (BR-10), so a tag that does not report `tools` is shown as not able.
export const CURATED_MODELS: readonly CuratedModel[] = [
  { tier: 'small', name: 'qwen3:4b', approxBytes: 2_497_293_931, verifiedOn: '2026-12-20' },
  { tier: 'medium', name: 'qwen3:8b', approxBytes: 5_225_388_164, verifiedOn: '2026-12-20' },
  { tier: 'large', name: 'qwen3:14b', approxBytes: 9_276_198_565, verifiedOn: '2026-12-20' },
]

export function tierFor(ramBytes: number): Tier {
  if (ramBytes >= 32 * GIB) return 'large'
  return ramBytes >= 16 * GIB ? 'medium' : 'small'
}

export function recommendedFor(ramBytes: number): CuratedModel {
  const tier = tierFor(ramBytes)
  return CURATED_MODELS.find((m) => m.tier === tier) ?? CURATED_MODELS[0]
}

// AC-4.5: the chosen default if still installed, else the first model able to use tools by name
export function pickEmptyModel(input: { defaultModel: string; installed: OllamaModelView[] }): string | null {
  const { defaultModel, installed } = input
  if (defaultModel && installed.some((m) => m.name === defaultModel)) return defaultModel
  const able = installed.filter((m) => m.tools === 'able').map((m) => m.name).sort()
  return able[0] ?? null
}
