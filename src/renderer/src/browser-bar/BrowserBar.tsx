import { Globe, Hand, Square } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { BrowserBarApi, BrowserBarState } from '../../../shared/browser/bar'
import { isMessageKey, type MessageKey, translate } from '../../../shared/i18n/messages'
import type { Language } from '../../../shared/i18n/language'
import { FocusProvider, FocusScope, useBack } from '../umbra/FocusManager'
import { Icon } from '../umbra/Icon'
import './browser-bar.css'

const bridge = (): BrowserBarApi => (window as unknown as { browserBar: BrowserBarApi }).browserBar

/** The slim bar of the browser window (spec 036 AC-2.1, AC-4.9): the read-only address, what Alma is doing, Stop, and the entry card. It only draws what main pushes. */
export function BrowserBar(): React.JSX.Element {
  return (
    <FocusProvider>
      <Bar />
    </FocusProvider>
  )
}

function Bar(): React.JSX.Element | null {
  const [state, setState] = useState<BrowserBarState | null>(null)
  useEffect(() => {
    void bridge().state().then(setState)
    return bridge().onState(setState)
  }, [])
  // Esc is Stop, like everywhere else in the app.
  // On a card, Esc is the cautious answer (Deny, Not now); while the person has the browser it gives it back.
  useBack(() => {
    if (state?.keep) bridge().answerKeep(false)
    else if (state?.handoff) bridge().giveBack()
    else bridge().stop()
  }, !!state && !state.entry)
  useEffect(() => {
    if (state) document.documentElement.lang = state.language
  }, [state])
  if (!state) return null
  const language: Language = state.language
  const t = (key: string, params?: Record<string, string>): string => (isMessageKey(key) ? (translate as (l: Language, k: MessageKey, p?: unknown) => string)(language, key, params) : key)
  const status = t(state.status.key, state.status.params)

  if (state.keep) {
    const { keep } = state
    const label = keep.kind === 'site' ? keep.host : t(`browser.provider.${keep.provider}`)
    const title = keep.kind === 'site' ? t('browser.keep.title', { host: keep.host }) : t('browser.keep.provider.title', { provider: label })
    return (
      <FocusScope id="browser-keep" trap className="browser-bar glass card-open">
        <div role="alertdialog" aria-modal="true" aria-label={title}>
          <div className="row">
            <strong>{title}</strong>
          </div>
          {keep.kind === 'provider' && <p className="small muted">{t('browser.keep.provider.warning', { provider: label })}</p>}
          <div className="row">
            <button className="primary small" onClick={() => bridge().answerKeep(true)}>
              {t('browser.keep.yes')}
            </button>
            <button className="small" onClick={() => bridge().answerKeep(false)}>
              {t('browser.keep.no')}
            </button>
          </div>
        </div>
      </FocusScope>
    )
  }

  if (state.entry) {
    const { host, category } = state.entry
    return (
      <FocusScope id="browser-entry" trap className="browser-bar glass card-open" >
        <div role="alertdialog" aria-modal="true" aria-label={t('browser.card.title', { host })}>
          <div className="row">
            <strong>{t('browser.card.title', { host })}</strong>
            <span className="badge danger">{host}</span>
          </div>
          <p className="small muted">{t('browser.card.text', { category: t(`browser.category.${category}`) })}</p>
          <div className="row">
            <button className="primary small" onClick={() => bridge().answerEntry(true)}>
              {t('browser.card.allow')}
            </button>
            <button className="small" onClick={() => bridge().answerEntry(false)}>
              {t('browser.card.deny')}
            </button>
          </div>
        </div>
      </FocusScope>
    )
  }

  if (state.handoff) {
    return (
      <FocusScope id="browser-handoff" className="browser-bar glass">
        <Icon icon={Hand} size="sm" />
        <span className="small status handoff" role="status" aria-live="polite">
          <strong>{t('browser.handoff.title')}</strong> {state.handoff.reason ? t('browser.handoff.reason', { reason: state.handoff.reason }) : ''} {t('browser.handoff.blind')}
        </span>
        <button className="primary small" onClick={() => bridge().giveBack()}>
          {t('browser.bar.giveBack')}
        </button>
      </FocusScope>
    )
  }

  return (
    <FocusScope id="browser-bar" className="browser-bar glass">
      <Icon icon={Globe} size="sm" />
      <span className="small muted address" title={state.address} aria-label={t('browser.bar.address')}>
        {state.address}
      </span>
      <span className="small status" role="status" aria-live="polite" aria-busy={state.busy}>
        {status}
      </span>
      {state.canTakeControl && (
        <button className="small" onClick={() => bridge().takeControl()}>
          <Icon icon={Hand} size="sm" /> {t('browser.bar.takeControl')}
        </button>
      )}
      <button className="primary small" onClick={() => bridge().stop()} disabled={!state.busy} aria-label={t('browser.bar.stop')}>
        <Icon icon={Square} size="sm" /> {t('browser.bar.stop')}
      </button>
    </FocusScope>
  )
}
