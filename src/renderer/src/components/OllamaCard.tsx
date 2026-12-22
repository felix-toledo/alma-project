// «Settings → Providers → Local models»: install and run the local model server, see and download models (spec 061).
// Every decision (buttons, badges, refusals, machine notes) comes from shared/ollama; this file only draws it.
import { Loader2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { OllamaModelView } from '../../../shared/ollama/capability'
import { checkModelName } from '../../../shared/ollama/model-name'
import { CURATED_MODELS, recommendedFor } from '../../../shared/ollama/models'
import { buttonsFor, type OllamaStatus } from '../../../shared/ollama/status'
import { formatGb, machineNotes, pullRefusalKey, toolBadge, type PullRefusal } from '../../../shared/ollama/view'
import type { PublicSettings } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { onEvent, request } from '../lib/coordinator'
import { usePull } from '../lib/ollamaPull'
import { FocusScope, useBack } from '../umbra/FocusManager'
import { Icon } from '../umbra/Icon'
import '../home/home.css'

type TestAnswer = { ok: true; models: number } | { ok: false; error: string }
type PullAnswer = { ok: true } | { ok: false; reason: PullRefusal }

const STATE_TONE = { running: 'ok', error: 'danger', stopped: 'warn', 'not-installed': 'warn', installing: 'warn', starting: 'warn' } as const

export function OllamaCard({ settings }: { settings: PublicSettings }): React.JSX.Element {
  const t = useT()
  const [status, setStatus] = useState<OllamaStatus | null>(null)
  const [models, setModels] = useState<OllamaModelView[]>([])
  const [defaultModel, setDefaultModel] = useState(settings.ollama.defaultModel)
  const [note, setNote] = useState<{ ok: boolean; text: string; state: string } | null>(null)
  const [pulling, setPulling] = useState(false)
  const pull = usePull()

  useEffect(() => {
    void request<OllamaStatus>({ method: 'ollama.status' }).then(setStatus).catch(() => setStatus(null))
    return onEvent((event) => {
      if (event.type === 'ollama.status') setStatus(event.status)
    })
  }, [])

  const running = status?.state === 'running'
  const reloadModels = useCallback(() => {
    if (!running) return setModels([])
    void request<OllamaModelView[]>({ method: 'ollama.models' }).then(setModels).catch(() => setModels([]))
  }, [running])
  // A finished or cancelled pull (null) changes what is installed
  const pullIdle = pull === null
  useEffect(() => {
    if (pullIdle) reloadModels()
  }, [pullIdle, reloadModels])

  if (!status) return <div className="card" />
  const buttons = buttonsFor(status, status.machine)
  const busy = status.state === 'installing' || status.state === 'starting'
  const fail = (error: unknown): void => setNote({ ok: false, text: error instanceof Error ? error.message : String(error), state: status.state })
  const send = (method: 'ollama.install' | 'ollama.update' | 'ollama.cancel' | 'ollama.start' | 'ollama.stop'): void => {
    void request({ method }).catch(fail)
  }

  const test = (): void => {
    setNote(null)
    void request<TestAnswer>({ method: 'ollama.test' })
      .then((result) => setNote(result.ok ? { ok: true, text: t('settings.ollama.test.ok', { count: result.models }), state: status.state } : { ok: false, text: result.error, state: status.state }))
      .catch(fail)
  }
  const uninstall = (): void => {
    if (!confirm(t('settings.ollama.uninstall.confirmProgram'))) return
    const deleteModels = confirm(t('settings.ollama.uninstall.confirmModels'))
    void request({ method: 'ollama.uninstall', deleteModels }).catch(fail)
  }
  const cancelPull = (): void => {
    void request({ method: 'ollama.pullCancel' }).catch(fail)
  }
  const makeDefault = (name: string): void => {
    void request<{ ok: boolean }>({ method: 'ollama.setDefault', model: name }).then((r) => r.ok && setDefaultModel(name)).catch(fail)
  }
  const remove = (name: string): void => {
    if (confirm(t('settings.ollama.models.removeConfirm', { model: name }))) void request({ method: 'ollama.remove', model: name }).then(reloadModels).catch(fail)
  }

  return (
    <div className="card">
      <div className="row space">
        <h3>{t('settings.ollama.title')}</h3>
        <span className="row">
          <span className="badge warn">{t('settings.ollama.experimental')}</span>
          <span className={`badge ${STATE_TONE[status.state]}`}>{t(`settings.ollama.state.${status.state}`)}</span>
        </span>
      </div>
      <p className="muted small">{t('settings.ollama.about')}</p>
      {status.version && <p className="muted small">{t('settings.ollama.version', { version: status.version })}</p>}
      {machineNotes(status.machine).map((n) => (
        <p key={n.key} className={`small ${n.tone === 'warn' ? 'text-warn' : 'muted'}`}>
          {t(n.key, n.params)}
        </p>
      ))}
      {busy && status.step && (
        <p role="status">
          <Icon icon={Loader2} size={14} className="spin" /> {status.step}
        </p>
      )}
      {busy && status.progress !== undefined && <progress aria-label={t(`settings.ollama.state.${status.state}`)} value={status.progress} max={1} style={{ width: '100%' }} />}
      {status.error && <p className="small text-danger" role="alert">{status.error}</p>}

      <div className="row">
        {buttons.install && <button type="button" className="primary" onClick={() => send('ollama.install')}>{t('settings.ollama.button.install')}</button>}
        {buttons.update && <button type="button" className="primary" onClick={() => send('ollama.update')}>{t('settings.ollama.button.update')}</button>}
        {buttons.start && <button type="button" className="primary" onClick={() => send('ollama.start')}>{t('settings.ollama.button.start')}</button>}
        {buttons.retry && <button type="button" className="primary" onClick={() => send('ollama.start')}>{t('settings.ollama.button.retry')}</button>}
        {buttons.stop && <button type="button" onClick={() => send('ollama.stop')}>{t('settings.ollama.button.stop')}</button>}
        {buttons.cancel && <button type="button" onClick={() => send('ollama.cancel')}>{t('settings.ollama.button.cancel')}</button>}
        {running && <button type="button" className="ghost small" onClick={test}>{t('settings.ollama.button.test')}</button>}
        {buttons.uninstall && <button type="button" className="ghost danger-text" onClick={uninstall}>{t('settings.ollama.button.uninstall')}</button>}
        {note && note.state === status.state && <span className={`small ${note.ok ? 'text-ok' : 'text-danger'}`} role="status">{note.text}</span>}
      </div>

      {(running || models.length > 0 || pull) && (
        <>
          <div className="row space">
            <h4>{t('settings.ollama.models.title')}</h4>
            {running && <button type="button" className="ghost small" disabled={!!pull} onClick={() => setPulling(true)}>{t('settings.ollama.button.pull')}</button>}
          </div>
          {pull && (
            <>
              <p role="status">
                <Icon icon={Loader2} size={14} className="spin" /> {t('settings.ollama.pull.progress', { model: pull.model })}
              </p>
              {pull.fraction !== null && <progress aria-label={t('settings.ollama.pull.progress', { model: pull.model })} value={pull.fraction} max={1} style={{ width: '100%' }} />}
              {pull.failure && pull.message && <p className="small text-danger" role="alert">{pull.message}</p>}
              <button type="button" className="ghost small" onClick={cancelPull}>{t('settings.ollama.button.cancel')}</button>
            </>
          )}
          {running && models.length === 0 && !pull && <p className="muted small">{t('settings.ollama.models.empty')}</p>}
          {models.map((m) => {
            const badge = toolBadge(m.tools)
            return (
              <div key={m.name} className="row space">
                <span className="row">
                  <strong>{m.name}</strong>
                  <span className="muted small">{t('settings.ollama.models.size', { size: formatGb(m.sizeBytes) })}</span>
                  <span className={`badge ${badge.tone === 'muted' ? '' : badge.tone}`}>{t(badge.key)}</span>
                  {m.name === defaultModel && <span className="badge ok">{t('settings.ollama.models.default')}</span>}
                </span>
                <span className="row">
                  {m.name !== defaultModel && <button type="button" className="ghost small" onClick={() => makeDefault(m.name)}>{t('settings.ollama.button.makeDefault')}</button>}
                  <button type="button" className="ghost small danger-text" onClick={() => remove(m.name)}>{t('settings.ollama.button.remove')}</button>
                </span>
              </div>
            )
          })}
        </>
      )}
      {!running && models.length === 0 && status.state !== 'not-installed' && <p className="muted small">{t('settings.ollama.models.needsServer')}</p>}
      {pulling && <PullDialog ramBytes={status.machine.ramBytes} onClose={() => setPulling(false)} />}
    </div>
  )
}

function PullDialog({ ramBytes, onClose }: { ramBytes: number; onClose(): void }): React.JSX.Element {
  const t = useT()
  const [name, setName] = useState('')
  const [refusal, setRefusal] = useState<PullRefusal | null>(null)
  useBack(onClose)
  const recommended = recommendedFor(ramBytes)

  const start = (model: string): void => {
    const verdict = checkModelName(model, CURATED_MODELS.map((m) => m.name))
    if (!verdict.ok) {
      setRefusal(verdict.reason)
      return
    }
    const asked: Promise<PullAnswer> = request({ method: 'ollama.pull', model })
    void asked
      .then((result) => {
        if (result.ok) onClose()
        else setRefusal(result.reason)
      })
      .catch(() => setRefusal('notRunning'))
  }
  const row = (m: (typeof CURATED_MODELS)[number], primary: boolean): React.JSX.Element => (
    <div key={m.name} className="row space">
      <span>
        <strong>{m.name}</strong> <span className="muted small">{t('settings.ollama.models.size', { size: formatGb(m.approxBytes) })}</span>
      </span>
      <button type="button" className={primary ? 'primary' : 'ghost'} onClick={() => start(m.name)}>{t('settings.ollama.pull.start')}</button>
    </div>
  )

  return createPortal(
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: same reason as the next line
    // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop click is a mouse shortcut for Close; the keyboard closes with Esc (useBack) and the Close button
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <FocusScope id="ollama-pull" trap>
        <div className="modal small-modal" role="dialog" aria-modal="true" aria-label={t('settings.ollama.pull.title')}>
          <header className="modal-header">
            <h2>{t('settings.ollama.pull.title')}</h2>
          </header>
          <div className="modal-pad">
            <h4>{t('settings.ollama.pull.recommended')}</h4>
            {row(recommended, true)}
            <h4>{t('settings.ollama.pull.others')}</h4>
            {CURATED_MODELS.filter((m) => m.name !== recommended.name).map((m) => row(m, false))}
            <label className="field">
              <span>{t('settings.ollama.pull.custom')}</span>
              <div className="row">
                <input className="grow" value={name} placeholder={t('settings.ollama.pull.customHint')} onChange={(e) => { setName(e.target.value); setRefusal(null) }} onKeyDown={(e) => e.key === 'Enter' && start(name.trim())} />
                <button type="button" className="ghost" onClick={() => start(name.trim())}>{t('settings.ollama.pull.start')}</button>
              </div>
            </label>
            {refusal && <p className="small text-danger" role="alert">{t(pullRefusalKey(refusal))}</p>}
            <div className="row end">
              <button type="button" className="ghost" onClick={onClose}>{t('settings.ollama.button.close')}</button>
            </div>
          </div>
        </div>
      </FocusScope>
    </div>,
    document.body
  )
}
