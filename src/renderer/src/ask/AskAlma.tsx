// "Preguntale a Alma" in every main section: a floating orb with Alma's face, and the side chat it opens.
// The section decides the title and the ready questions (src/shared/ask-alma.ts).
import { Ellipsis, MessageSquarePlus, PanelRightOpen, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type AskContext, type AskPlace, askSuggestions, floatBox } from '../../../shared/ask-alma'
import type { MessageKey } from '../../../shared/i18n/messages'
import { Icon } from '../umbra/Icon'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { RobotFace } from '../robot/RobotFace'
import './ask.css'

const TITLE = { home: 'ask.home.title', vault: 'ask.vault.title', companies: 'ask.companies.title' } as const
const FAB_TITLE = { home: 'ask.home.fabTitle', vault: 'ask.vault.fabTitle', companies: 'ask.companies.fabTitle' } as const

export function AskAlmaFab({ place, onOpen }: { place: AskPlace; onOpen(): void }): React.JSX.Element {
  const t = useT()
  return (
    <button type="button" className="alma-fab" onClick={onOpen} aria-label={t(FAB_TITLE[place])}>
      <span className="alma-fab-label">{t('ask.fab')}</span>
      <span className="alma-fab-orb">
        <RobotFace size={40} />
        <span className="alma-fab-q" aria-hidden="true">
          ?
        </span>
        <span className="alma-fab-spark s1" aria-hidden="true" />
        <span className="alma-fab-spark s2" aria-hidden="true" />
        <span className="alma-fab-spark s3" aria-hidden="true" />
      </span>
    </button>
  )
}

interface PanelProps {
  place: AskPlace
  context: AskContext
  /** The conversation shown, or null when there is none yet. */
  threadId: string | null
  /** True while that conversation has no messages: the ready questions show. */
  empty: boolean
  onNew(): void
  onClose(): void
  /** Opens this conversation in the Chat section (081 BR-7). */
  onOpenInChat?(): void
  /** What the «…» menu shows besides its actions: the agent and the model picker (081 BR-5). */
  menu?: React.ReactNode
  /** The compact chat of that conversation. */
  children?: React.ReactNode
}

/** A small chat window floating over the section at the button's corner, like a website chatbot (spec 081). */
export function AskAlmaPanel({ place, context, threadId, empty, onNew, onClose, onOpenInChat, menu, children }: PanelProps): React.JSX.Element {
  const t = useT()
  const ref = useRef<HTMLElement>(null)
  const [box, setBox] = useState<{ width: number; height: number } | null>(null)
  const [more, setMore] = useState(false)

  // Sized from the section it floats over, so it never leaves it (AC-1.4).
  useLayoutEffect(() => {
    const host = ref.current?.parentElement
    if (!host) return
    const fit = () => setBox(floatBox(host.clientWidth, host.clientHeight))
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(host)
    return () => observer.disconnect()
  }, [])

  // Esc closes it and the button gets the focus back (AC-1.3); the menu closes first.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (more) setMore(false)
      else {
        onClose()
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.ask-shell > .alma-fab')?.focus())
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [more, onClose])

  return (
    <section ref={ref} className="ask-float" role="dialog" aria-modal="false" aria-label={t(TITLE[place])} style={box ?? undefined}>
      <header className="ask-float-bar">
        <span className="ask-chat-title">
          <RobotFace size={22} /> {t(TITLE[place])}
        </span>
        <div className="row">
          <button type="button" className="icon-button" onClick={() => setMore(!more)} title={t('ask.more')} aria-expanded={more} aria-haspopup="menu">
            <Icon icon={Ellipsis} size="sm" />
          </button>
          <button type="button" className="icon-button" onClick={onClose} title={t('ask.closeTitle')}>
            <Icon icon={X} size="sm" />
          </button>
        </div>
        {more && (
          <div className="ask-float-menu" role="menu">
            {menu}
            <button
              type="button"
              role="menuitem"
              className="ghost small"
              onClick={() => {
                setMore(false)
                onNew()
              }}
              title={t('ask.newTitle')}
            >
              <Icon icon={MessageSquarePlus} size={14} /> {t('common.newConversation')}
            </button>
            {onOpenInChat && threadId && (
              <button
                type="button"
                role="menuitem"
                className="ghost small"
                onClick={() => {
                  setMore(false)
                  onOpenInChat()
                }}
              >
                <Icon icon={PanelRightOpen} size={14} /> {t('ask.openInChat')}
              </button>
            )}
          </div>
        )}
      </header>
      {threadId ? (
        <>
          {empty && <Suggestions key={threadId} threadId={threadId} place={place} context={context} />}
          {children}
        </>
      ) : (
        <div className="vault-empty muted">
          <button type="button" className="primary" onClick={onNew}>
            {t('common.newConversation')}
          </button>
        </div>
      )}
    </section>
  )
}

function Suggestions({ threadId, place, context }: { threadId: string; place: AskPlace; context: AskContext }): React.JSX.Element | null {
  const t = useT()
  const [sent, setSent] = useState(false)
  if (sent) return null
  // The keys come from a closed list in shared; their {params} are filled there.
  const say = t as (key: MessageKey, params?: Record<string, string>) => string
  return (
    <div className="ask-suggestions">
      <span className="muted small">{t('ask.try')}</span>
      {askSuggestions(place, context).map((s) => {
        const text = say(s.key, s.params)
        return (
          <button
            key={s.key}
            type="button"
            className="chip"
            onClick={() => {
              setSent(true)
              void request({ method: 'chat.send', threadId, text })
            }}
          >
            {text}
          </button>
        )
      })}
    </div>
  )
}
