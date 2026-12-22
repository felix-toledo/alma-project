/** A model that runs on the publisher's servers, not on this PC (BR-15). */
export const isCloudModel = (name: string): boolean => /[:-]cloud$/i.test(name.trim())

export type NameVerdict = { ok: true } | { ok: false; reason: 'empty' | 'otherRegistry' | 'path' | 'cloud' | 'malformed' }

const MAX_LENGTH = 200
// the publisher's own registry: [namespace/]name[:tag], ASCII only
const OWN_REGISTRY = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)?(:[A-Za-z0-9._-]+)?$/

export function checkModelName(name: string, curated: readonly string[]): NameVerdict {
  const value = name.trim()
  if (!value) return { ok: false, reason: 'empty' }
  if (value.includes('\\') || value.includes('..') || value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value)) return { ok: false, reason: 'path' }
  // a cloud model would send the prompt out while the card says local (BR-15)
  if (isCloudModel(value)) return { ok: false, reason: 'cloud' }
  if (value.length > MAX_LENGTH) return { ok: false, reason: 'malformed' }
  if (curated.includes(value)) return { ok: true }
  const segments = value.split(':')[0].split('/')
  if (segments.length > 2 || (segments.length === 2 && segments[0].includes('.')) || /^[^/]+:\d+\//.test(value)) return { ok: false, reason: 'otherRegistry' }
  return OWN_REGISTRY.test(value) ? { ok: true } : { ok: false, reason: 'malformed' }
}
