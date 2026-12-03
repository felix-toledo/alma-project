// What the browser may save from a page and send to one (spec 037 AC-5.1, AC-5.2, BR-8). Pure; reuses the rules of 030.
import { classifyFile, extensionOf } from '../attach/classify'
import { ATTACH_LIMITS } from '../attach/rules'
import { isSecretLikeName } from '../attach/secrets'

const EXECUTABLE = new Set(['.exe', '.msi', '.bat', '.cmd', '.ps1', '.com', '.scr', '.vbs', '.js', '.jse', '.wsf', '.lnk', '.dll', '.jar', '.reg', '.hta'])
const startsWith = (head: Uint8Array, text: string): boolean => [...text].every((char, i) => head[i] === char.charCodeAt(0))
// Binary formats whose bytes say what a file is, whatever its name claims.
const isBinaryFormat = (head: Uint8Array): boolean => startsWith(head, '%PDF-') || startsWith(head, 'GIF8') || startsWith(head, 'PK\x03\x04') || startsWith(head, '\x89PNG') || (head[0] === 0xff && head[1] === 0xd8)

export function decideDownload(file: { name: string; bytes: Uint8Array }): { save: true } | { save: false; why: 'type' | 'size' | 'executable' | 'secret-name' } {
  const ext = extensionOf(file.name)
  // `.js` is on the text list of 030, but a file a page hands over to run is an executable here.
  if (EXECUTABLE.has(ext)) return { save: false, why: 'executable' }
  if (isSecretLikeName(file.name)) return { save: false, why: 'secret-name' }
  const verdict = classifyFile(file.name, file.bytes.subarray(0, ATTACH_LIMITS.sniffBytes), file.bytes.length)
  if (!verdict.ok) return { save: false, why: verdict.reason === 'too-big' ? 'size' : 'type' }
  if (verdict.kind === 'text' && isBinaryFormat(file.bytes)) return { save: false, why: 'type' }
  return { save: true }
}

const segments = (path: string): string[] => {
  const out: string[] = []
  for (const part of path.split(/[\\/]/)) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part.toLowerCase())
  }
  return out
}
const absolute = (path: string): boolean => /^[a-zA-Z]:[\\/]/.test(path) || path.startsWith('\\\\')

/** `path` must already be the real path (main resolves junctions and links first); this only judges the text. */
export function decideUpload(source: { attachmentId?: string; path?: string }, ctx: { workspace: string; attachmentIds: readonly string[] }): { ok: true } | { ok: false; why: 'outside' | 'secret-name' | 'executable' | 'missing' } {
  if (source.attachmentId !== undefined) return ctx.attachmentIds.includes(source.attachmentId) ? { ok: true } : { ok: false, why: 'missing' }
  if (!source.path) return { ok: false, why: 'missing' }
  const full = absolute(source.path) ? source.path : `${ctx.workspace}\\${source.path}`
  const root = segments(ctx.workspace)
  const target = segments(full)
  const drive = (path: string): string => path.slice(0, 2).toLowerCase()
  const inside = (absolute(source.path) ? drive(source.path) === drive(ctx.workspace) : true) && target.length > root.length && root.every((part, i) => target[i] === part)
  if (!inside) return { ok: false, why: 'outside' }
  const name = full.split(/[\\/]/).pop() ?? ''
  if (isSecretLikeName(name)) return { ok: false, why: 'secret-name' }
  if (EXECUTABLE.has(extensionOf(name))) return { ok: false, why: 'executable' }
  return { ok: true }
}

/** "512 B", "2 KiB", "1.5 MiB": for a card or a window line. */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const [value, unit] = bytes < 1024 * 1024 ? [bytes / 1024, 'KiB'] : [bytes / (1024 * 1024), 'MiB']
  return `${Number.isInteger(value) ? value : value.toFixed(1)} ${unit}`
}
