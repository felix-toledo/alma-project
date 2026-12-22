import { checkModelName } from './model-name'

/** BR-14: the minimum kept in settings.json. defaultModel '' = none chosen. Only the coordinator writes it. */
export interface OllamaSettings { installed: boolean; defaultModel: string }

export const defaultOllamaSettings = (): OllamaSettings => ({ installed: false, defaultModel: '' })

/** From disk, an older version or a patch: anything that is not the shape reads as the default (plan §3.4). */
export function sanitizeOllamaSettings(stored: unknown): OllamaSettings {
  const raw = typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? (stored as { installed?: unknown; defaultModel?: unknown }) : {}
  const model = raw.defaultModel
  const valid = typeof model === 'string' && (model === '' || checkModelName(model, []).ok)
  return { installed: raw.installed === true, defaultModel: valid ? model : '' }
}
