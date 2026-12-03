// Pure URL and network facts for Alma's browser (spec 036). No electron, no node.
export type UrlVerdict = { ok: true; url: URL } | { ok: false; reason: 'empty' | 'malformed' | 'scheme' | 'windows-path' }

export function checkUrl(raw: string): UrlVerdict {
  const text = raw.trim()
  if (!text) return { ok: false, reason: 'empty' }
  if (/^[a-zA-Z]:[\\/]/.test(text)) return { ok: false, reason: 'windows-path' }
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return { ok: false, reason: 'malformed' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, reason: 'scheme' }
  return { ok: true, url }
}

const cleanHost = (host: string): string => host.toLowerCase().replace(/\.$/, '')

export function normalizeBlockedEntry(raw: string): { ok: true; host: string } | { ok: false; reason: 'empty' | 'wildcard' | 'spaces' | 'not-a-host' } {
  const text = raw.trim()
  if (!text) return { ok: false, reason: 'empty' }
  if (text.includes('*')) return { ok: false, reason: 'wildcard' }
  if (/\s/.test(text)) return { ok: false, reason: 'spaces' }
  let host: string
  try {
    host = cleanHost(new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`).hostname)
  } catch {
    return { ok: false, reason: 'not-a-host' }
  }
  const labels = host.split('.')
  if (labels.length < 2 || !labels.every((label) => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(label))) return { ok: false, reason: 'not-a-host' }
  return { ok: true, host }
}

/** The host and its subdomains, never the parent domain (AC-4.7). */
export function hostMatches(entry: string, host: string): boolean {
  const e = cleanHost(entry)
  const h = cleanHost(host)
  return h === e || h.endsWith(`.${e}`)
}

/** Chrome-style identification that sites expect, plus the product name «BROWSER»; the app and Electron tokens are dropped (AC-7.7). */
export function browserUserAgent(appFallback: string, version: string): string {
  const base = appFallback.replace(/\s(?:Alma|Electron)\/\S+/g, '').trim()
  return `${base} BROWSER/${version}`
}

export type LoadFailure = 'offline' | 'dns' | 'certificate' | 'timeout' | 'refused' | 'other'

/** Chromium net error codes (`ERR_*`, negative). */
export function explainLoadError(errorCode: number): LoadFailure {
  if (errorCode === -106) return 'offline'
  if (errorCode === -105 || errorCode === -137) return 'dns'
  if (errorCode <= -200 && errorCode >= -299) return 'certificate'
  if (errorCode === -7 || errorCode === -118) return 'timeout'
  if (errorCode === -102) return 'refused'
  return 'other'
}

export function classifyResponse(contentType: string | undefined, disposition: string | undefined): 'page' | 'file' {
  if (disposition && /^\s*attachment/i.test(disposition)) return 'file'
  const type = contentType?.split(';')[0]?.trim().toLowerCase()
  if (!type) return 'page'
  if (type.startsWith('text/') || type === 'application/xhtml+xml' || type === 'application/json' || type === 'application/xml' || type.endsWith('+xml') || type.endsWith('+json')) return 'page'
  return 'file'
}
