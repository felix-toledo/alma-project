// "Preguntale a Alma" in every main section: a floating orb with Alma's face, and the side chat it opens.
// The section decides the title and the ready questions (src/shared/ask-alma.ts).
import { MessageSquarePlus, X } from 'lucide-react'
import { useState } from 'react'
import { type AskContext, type AskPlace, askSuggestions } from '../../../shared/ask-alma'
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
  /** The compact chat of that conversation. */
  children?: React.ReactNode
}

export function AskAlmaPanel({ place, context, threadId, empty, onNew, onClose, children }: PanelProps): React.JSX.Element {
  const t = useT()
  return (
    <aside className="vault-chat ask-chat" aria-label={t(TITLE[place])}>
      <div className="vault-chat-bar">
        <span className="ask-chat-title">
          <RobotFace size={22} /> {t(TITLE[place])}
        </span>
        <div className="row">
          <button type="button" className="ghost small" onClick={onNew} title={t('ask.newTitle')}>
            <Icon icon={MessageSquarePlus} size={14} /> {t('ask.new')}
          </button>
          <button type="button" className="icon-button" onClick={onClose} title={t('ask.closeTitle')}>
            <Icon icon={X} size="sm" />
          </button>
        </div>
      </div>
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
    </aside>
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
