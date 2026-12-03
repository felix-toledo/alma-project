import { ArrowLeft, ArrowRight, Globe, Hand, MessageSquare, PanelRight, PanelRightClose, PanelRightOpen, RotateCw, Square, TriangleAlert, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { BrowserBarState } from '../../../shared/browser/bar'
import { type AddressBoxState, addressBox, isInsecure, navControls, PANEL, placeholderFor } from '../../../shared/browser/dock'
import { isMessageKey, type MessageKey, translate } from '../../../shared/i18n/messages'
import { useLanguage } from '../i18n/useT'
import { FocusScope, useBack } from '../umbra/FocusManager'
import { Icon } from '../umbra/Icon'
import { playUISound } from '../umbra/useUISound'
import './browser-dock.css'
import { useSlotReporter, type useBrowserPanel } from './useBrowserPanel'

type Panel = ReturnType<typeof useBrowserPanel>
const api = () => window.desktop.browser.panel

/** The browser, docked beside the chat (spec 055): the bar, the address box, the cards and the slot the page view fills. It only draws what main pushes. */
export function BrowserDock({ panel }: { panel: Panel }): React.JSX.Element | null {
  const { state, layout } = panel
  const language = useLanguage()
  const slotRef = useRef<HTMLDivElement>(null)
  useSlotReporter(slotRef, panel.facts, panel.settled)
  // Escape is the cautious answer on a card and gives the browser back; it never stops the run (BR-8).
  useBack(() => {
    if (state?.entry) api().answerEntry(false)
    else if (state?.keep) api().answerKeep(false)
    else if (state?.handoff) api().giveBack()
  }, !!state && !!(state.entry || state.keep || state.handoff))
  if (!state || !layout) return null
  const t = (key: string, params?: Record<string, string>): string => (isMessageKey(key) ? (translate as (l: typeof language, k: MessageKey, p?: unknown) => string)(language, key, params) : key)

  if (layout.mode === 'rail') {
    return (
      <aside className="browser-dock glass rail" aria-label={t('browser.dock.title')} title={t(state.status.key, state.status.params)} onAnimationEnd={() => panel.setSettled(true)}>
        <button type="button" className="icon-button" onClick={() => panel.setExpanded(true)} aria-label={t('browser.dock.expand')} title={t('browser.dock.expand')}>
          <Icon icon={PanelRightOpen} size="sm" />
        </button>
        <button type="button" className="icon-button" onClick={() => api().stop()} disabled={!state.busy} aria-label={t('browser.bar.stop')} title={t('browser.bar.stop')}>
          <Icon icon={Square} size="sm" />
        </button>
        <span className="rail-dot" aria-hidden data-busy={state.busy || state.loading} />
      </aside>
    )
  }

  const cover = layout.mode === 'cover'
  return (
    <aside className={`browser-dock glass ${layout.mode}`} aria-label={t('browser.dock.title')} onAnimationEnd={(event) => event.target === event.currentTarget && panel.setSettled(true)}>
      {!cover && <Splitter panel={panel} label={t('browser.dock.splitter')} />}
      <DockBar panel={panel} state={state} t={t} cover={cover} />
      <Cards state={state} t={t} />
      <div className="browser-dock-slot" ref={slotRef}>
        <Placeholder panel={panel} t={t} />
      </div>
    </aside>
  )
}

type Translate = (key: string, params?: Record<string, string>) => string

function Splitter({ panel, label }: { panel: Panel; label: string }): React.JSX.Element {
  const { width, limits } = panel
  const drag = useRef(false)
  return (
    <div
      className="dock-splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      aria-valuenow={width}
      tabIndex={0}
      data-consumes-lr
      style={{ width: PANEL.splitterHit }}
      onPointerDown={(event) => {
        drag.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
        panel.setWidth(width, false)
      }}
      onPointerMove={(event) => {
        if (!drag.current) return
        // The panel hugs the right edge of the window: its width is what is right of the pointer.
        panel.setWidth(Math.min(limits.max, Math.max(limits.min, panel.appWidth - event.clientX)), false)
      }}
      onPointerUp={(event) => {
        if (!drag.current) return
        drag.current = false
        event.currentTarget.releasePointerCapture(event.pointerId)
        panel.setWidth(Math.min(limits.max, Math.max(limits.min, panel.appWidth - event.clientX)), true)
      }}
      onPointerCancel={() => {
        drag.current = false
        panel.setWidth(width, true)
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home') {
          event.preventDefault()
          panel.keyWidth(event.key)
        }
      }}
    />
  )
}

/** The address with the site in the main color and the rest quieter; the real text stays in the box for the keyboard and the screen reader. */
function AddressParts({ address }: { address: string }): React.JSX.Element {
  try {
    const url = new URL(address)
    const rest = address.slice(address.indexOf(url.host) + url.host.length)
    return (
      <>
        <span className="quiet">{`${url.protocol}//`}</span>
        <span>{url.host}</span>
        <span className="quiet">{rest}</span>
      </>
    )
  } catch {
    return <span>{address}</span>
  }
}

function DockBar({ panel, state, t, cover }: { panel: Panel; state: BrowserBarState; t: Translate; cover: boolean }): React.JSX.Element {
  const [box, setBox] = useState<AddressBoxState>({ text: '', current: '', editing: false })
  const [focused, setFocused] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const controls = navControls({ callRunning: state.busy, personHasIt: !!state.handoff, loadingByPerson: !!state.loading && !state.busy, canBack: !!state.canBack, canForward: !!state.canForward })
  useEffect(() => setBox((b) => addressBox(b, { type: 'page', address: state.address }).state), [state.address])
  useEffect(() => {
    const focus = (): void => {
      input.current?.focus()
      input.current?.select()
    }
    window.addEventListener('browser-dock:focus-address', focus)
    return () => window.removeEventListener('browser-dock:focus-address', focus)
  }, [])
  const note = state.addressNote?.key
  useEffect(() => {
    if (note) playUISound('error')
  }, [note])
  const hint = controls.address ? undefined : t('browser.dock.busy')
  const busy = state.busy || !!state.loading
  const act = (event: Parameters<typeof addressBox>[1]): void => {
    const result = addressBox(box, event)
    setBox(result.state)
    if (result.submit) api().navigate(result.submit)
    if (result.focusPage) api().focusPage()
  }
  return (
    <header className="dock-bar" aria-busy={busy}>
      <div className="dock-row">
        <button type="button" className="icon-button" onClick={() => api().back()} disabled={!controls.back} aria-label={t('browser.dock.back')} title={hint ?? t('browser.dock.back')}>
          <Icon icon={ArrowLeft} size="sm" />
        </button>
        <button type="button" className="icon-button" onClick={() => api().forward()} disabled={!controls.forward} aria-label={t('browser.dock.forward')} title={hint ?? t('browser.dock.forward')}>
          <Icon icon={ArrowRight} size="sm" />
        </button>
        {controls.reload === 'stop-loading' ? (
          <button type="button" className="icon-button" onClick={() => api().stopLoading()} aria-label={t('browser.dock.stopLoading')} title={t('browser.dock.stopLoading')}>
            <Icon icon={X} size="sm" />
          </button>
        ) : (
          <button type="button" className="icon-button" onClick={() => api().reload()} disabled={!controls.reloadEnabled} aria-label={t('browser.dock.reload')} title={hint ?? t('browser.dock.reload')}>
            <Icon icon={RotateCw} size="sm" />
          </button>
        )}
        <form
          className="dock-address"
          title={hint}
          onSubmit={(event) => {
            event.preventDefault()
            act({ type: 'submit' })
          }}
        >
          <input
            ref={input}
            type="text"
            inputMode="url"
            spellCheck={false}
            autoComplete="off"
            value={box.text}
            disabled={!controls.address}
            placeholder={t('browser.dock.addressPlaceholder')}
            aria-label={t('browser.dock.address')}
            aria-invalid={!!note}
            data-parts={!focused && !!box.current && !box.editing}
            onFocus={() => setFocused(true)}
            onBlur={() => {
              setFocused(false)
              setBox((b) => addressBox(b, { type: 'escape' }).state)
            }}
            onChange={(event) => act({ type: 'edit', text: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return
              event.preventDefault()
              event.stopPropagation()
              act({ type: 'escape' })
            }}
          />
          {!focused && !!box.current && !box.editing && (
            <span className="dock-address-parts" aria-hidden>
              <AddressParts address={box.current} />
            </span>
          )}
        </form>
        {isInsecure(state.address) && <span className="badge warn">{t('browser.dock.insecure')}</span>}
        {cover ? (
          <button type="button" className="small" onClick={() => panel.setExpanded(false)} aria-label={t('browser.dock.chat')}>
            <Icon icon={MessageSquare} size="sm" /> {t('browser.dock.chat')}
          </button>
        ) : (
          <button type="button" className="icon-button" onClick={() => panel.setExpanded(false)} aria-label={t('browser.dock.collapse')} title={t('browser.dock.collapse')}>
            <Icon icon={PanelRightClose} size="sm" />
          </button>
        )}
        <button
          type="button"
          className="icon-button"
          onClick={() => {
            playUISound('back')
            api().close()
          }}
          aria-label={t('browser.dock.close')}
          title={t('browser.dock.close')}
        >
          <Icon icon={X} size="sm" />
        </button>
      </div>
      {note && (
        <p className="small dock-note" role="alert">
          {t(note)}
        </p>
      )}
      <div className="dock-row">
        <Icon icon={Globe} size="sm" />
        <span className="small dock-status" role="status" aria-live="polite" aria-busy={busy}>
          {t(state.status.key, state.status.params)}
        </span>
        {state.canTakeControl && !state.handoff && (
          <button type="button" className="small" onClick={() => api().takeControl()}>
            <Icon icon={Hand} size="sm" /> {t('browser.bar.takeControl')}
          </button>
        )}
        <button type="button" className="primary small" onClick={() => api().stop()} disabled={!state.busy} aria-label={t('browser.bar.stop')}>
          <Icon icon={Square} size="sm" /> {t('browser.bar.stop')}
        </button>
      </div>
      <div className="dock-loading" aria-hidden data-on={busy} />
    </header>
  )
}

/** The entry card, the keep-login card and the hand-over strip, as they were in the browser window's bar. */
function Cards({ state, t }: { state: BrowserBarState; t: Translate }): React.JSX.Element | null {
  if (state.keep) {
    const { keep } = state
    const label = keep.kind === 'site' ? keep.host : t(`browser.provider.${keep.provider}`)
    const title = keep.kind === 'site' ? t('browser.keep.title', { host: keep.host }) : t('browser.keep.provider.title', { provider: label })
    return (
      <FocusScope id="browser-keep" trap className="dock-card glass">
        <div role="alertdialog" aria-modal="true" aria-label={title}>
          <div className="row">
            <strong>{title}</strong>
          </div>
          {keep.kind === 'provider' && (
            <p className="small muted">
              <Icon icon={TriangleAlert} size="sm" /> {t('browser.keep.provider.warning', { provider: label })}
            </p>
          )}
          <div className="row">
            <button type="button" className="primary small" onClick={() => api().answerKeep(true)}>
              {t('browser.keep.yes')}
            </button>
            <button type="button" className="small" onClick={() => api().answerKeep(false)}>
              {t('browser.keep.no')}
            </button>
          </div>
        </div>
      </FocusScope>
    )
  }
  if (state.entry) {
    const { host, category, typed } = state.entry
    const kind = t(`browser.category.${category}`)
    return (
      <FocusScope id="browser-entry" trap className="dock-card glass">
        <div role="alertdialog" aria-modal="true" aria-label={t('browser.card.title', { host })}>
          <div className="row">
            <strong>{t('browser.card.title', { host })}</strong>
            <span className="badge danger">{host}</span>
          </div>
          <p className="small muted">{typed ? t('browser.dock.card.person.text', { category: kind }) : t('browser.card.text', { category: kind })}</p>
          <div className="row">
            <button type="button" className="primary small" onClick={() => api().answerEntry(true)}>
              {t('browser.card.allow')}
            </button>
            <button type="button" className="small" onClick={() => api().answerEntry(false)}>
              {t('browser.card.deny')}
            </button>
          </div>
        </div>
      </FocusScope>
    )
  }
  if (state.handoff) {
    return (
      <FocusScope id="browser-handoff" className="dock-card dock-handoff glass">
        <Icon icon={Hand} size="sm" />
        <span className="small grow" role="status" aria-live="polite">
          <strong>{t('browser.handoff.title')}</strong> {state.handoff.reason ? t('browser.handoff.reason', { reason: state.handoff.reason }) : ''} {t('browser.handoff.blind')}
        </span>
        <button type="button" className="primary small" onClick={() => api().giveBack()}>
          {t('browser.bar.giveBack')}
        </button>
      </FocusScope>
    )
  }
  return null
}

/** The slot keeps its size while the page view is hidden, so nothing jumps (AC-3.2). */
function Placeholder({ panel, t }: { panel: Panel; t: Translate }): React.JSX.Element | null {
  const which = placeholderFor(panel.facts)
  if (!which) return null
  return (
    <div className="dock-placeholder glass" role="status">
      <Icon icon={which === 'waiting' ? Globe : PanelRight} size="lg" />
      <span className="small muted">{which === 'waiting' ? t('browser.dock.waiting') : t('browser.dock.paused')}</span>
    </div>
  )
}
