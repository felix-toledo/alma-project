// The native confirmation before Alma downloads and runs the local model server (spec 061 BR-2, Constitution V).
// The coordinator only says which kind, which architecture and how many bytes it read; the host, the file and the version
// are derived here from the pinned data, so a compromised coordinator cannot make the dialog name something else.
import type { AuditEvent } from '../shared/audit'
import type { Language } from '../shared/i18n/language'
import { translate } from '../shared/i18n/messages'
import { PINNED, releaseAssetUrl } from '../shared/ollama/artifact'

export interface OllamaConfirmDeps {
  showMessageBox(options: { type: 'warning'; buttons: string[]; defaultId: number; cancelId: number; title: string; message: string; detail: string }): number
  language(): Language
  audit(event: AuditEvent): void
}

export function confirmOllama(request: unknown, deps: OllamaConfirmDeps): { ok: boolean; message: string } {
  const r = (typeof request === 'object' && request !== null ? request : {}) as Record<string, unknown>
  const arch = r.arch === 'x64' || r.arch === 'arm64' ? r.arch : null
  const kind = r.kind === 'install' || r.kind === 'update' ? r.kind : null
  const bytes = r.bytes
  if (!arch || !kind || typeof bytes !== 'number' || !Number.isInteger(bytes) || bytes <= 0) {
    deps.audit({ action: 'ollama.confirm', actor: 'user', outcome: 'denied' })
    return { ok: false, message: '' }
  }
  const program = PINNED[arch]
  const language = deps.language()
  const params = { file: program.file, version: program.version, size: (bytes / 1e9).toFixed(1), host: new URL(releaseAssetUrl(program)).host }
  const answer = deps.showMessageBox({
    type: 'warning',
    buttons: [translate(language, 'main.security.allow'), translate(language, 'main.security.cancel')],
    defaultId: 1,
    cancelId: 1,
    title: translate(language, 'settings.ollama.dialog.title'),
    message: translate(language, kind === 'update' ? 'settings.ollama.dialog.update' : 'settings.ollama.dialog.install', params),
    detail: translate(language, 'settings.ollama.dialog.detail')
  })
  const ok = answer === 0
  deps.audit({ action: 'ollama.confirm', actor: 'user', target: kind, outcome: ok ? 'ok' : 'denied', detail: { arch, version: program.version } })
  return { ok, message: '' }
}
