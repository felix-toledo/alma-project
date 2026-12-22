import { useEffect, useState } from 'react'
import type { CardAction, CardView, PanelView } from '../../../shared/recommendation/panel'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'

const LABEL = { do: 'recommendation.do', notNow: 'recommendation.notNow', dismiss: 'recommendation.dismiss', never: 'recommendation.never', stop: 'recommendation.stop', openChat: 'recommendation.openChat', markDone: 'recommendation.markDone' } as const
const STATE = { running: 'recommendation.state.running', ready: 'recommendation.state.ready', failed: 'recommendation.state.failed', stopped: 'recommendation.state.stopped', capped: 'recommendation.state.capped', interrupted: 'recommendation.state.interrupted' } as const
const REFUSED = { 'wrong-state': 'recommendation.refused.wrongState', 'too-many': 'recommendation.refused.tooMany', 'no-key': 'recommendation.refused.noKey', offline: 'recommendation.refused.offline', failed: 'recommendation.refused.failed' } as const

interface Props {
  view: PanelView | null
  onOpenChat(threadId: string): void
  onEnable(): void
}

/** The recommended-tasks panel (spec 057 group 4). Every button sends the person's press; the rules are in the coordinator and `panelView`. */
export function RecommendationsView({ view, onOpenChat, onEnable }: Props): React.JSX.Element {
  const t = useT()
  const [refused, setRefused] = useState<{ id: string; why: keyof typeof REFUSED } | null>(null)
  // Do opens that task's conversation at once (spec 057 BR-7): the card gets its conversation a moment after the press.
  const [opening, setOpening] = useState<string | null>(null)
  useEffect(() => {
    const threadId = opening ? view?.running.find((card) => card.id === opening)?.threadId : undefined
    if (!threadId) return
    setOpening(null)
    onOpenChat(threadId)
  }, [opening, view, onOpenChat])

  const act = async (card: CardView, action: CardAction): Promise<void> => {
    setRefused(null)
    if (action === 'openChat') return card.threadId ? onOpenChat(card.threadId) : undefined
    if (action === 'do') {
      const out = await request<{ started: true } | { refused: keyof typeof REFUSED } | null>({ method: 'recommendation.do', id: card.id }).catch(() => null)
      if (out && 'refused' in out) setRefused({ id: card.id, why: out.refused })
      else setOpening(card.id)
      return
    }
    // The panel is kept live by the coordinator's events, so a failed press changes nothing to show.
    const sent = action === 'stop' ? request({ method: 'recommendation.stop', id: card.id }) : action === 'markDone' ? request({ method: 'recommendation.markDone', id: card.id }) : request({ method: 'recommendation.answer', id: card.id, answer: action })
    await sent.catch(() => {})
  }

  const cardView = (card: CardView): React.JSX.Element => (
    <li key={card.id} className="card rec-card">
      <h3>{card.title}</h3>
      <p className="muted small">{t('recommendation.why', { reason: card.reason })}</p>
      {/* What the Do run will be asked, exactly (spec 057 AC-6.2). */}
      <p className="small rec-task">{card.task}</p>
      {card.state !== 'recommended' && (
        <p className="small" role="status">
          <span className="badge">{t(card.waitingApproval ? 'recommendation.state.waitingApproval' : STATE[card.state as keyof typeof STATE])}</span>
          {card.resultLine ? ` ${card.resultLine}` : ''}
        </p>
      )}
      {refused?.id === card.id && <p className="small text-danger" role="alert">{t(REFUSED[refused.why])}</p>}
      <div className="rec-actions">
        {card.actions.map((action) => (
          <button key={action} className={action === 'do' ? 'primary' : 'ghost'} data-focusable onClick={() => void act(card, action)}>
            {t(LABEL[action])}
          </button>
        ))}
      </div>
    </li>
  )

  return (
    <main className="rec-view">
      <h1>{t('recommendation.panel.title')}</h1>
      {view?.off && (
        <>
          <p className="muted">{t('recommendation.off')}</p>
          <button className="primary" data-focusable onClick={onEnable}>
            {t('recommendation.turnOn')}
          </button>
        </>
      )}
      {view && (
        <p className="muted small">
          {t('recommendation.settings.spend')}: ${(view.header.generationUsd + view.header.doUsd).toFixed(2)}
        </p>
      )}
      {view?.empty && !view.off && <p className="muted">{t('recommendation.empty')}</p>}
      {view && view.recommended.length > 0 && (
        <section aria-label={t('recommendation.section.recommended')}>
          <h2>{t('recommendation.section.recommended')}</h2>
          <ul className="rec-list">{view.recommended.map(cardView)}</ul>
        </section>
      )}
      {view && view.running.length > 0 && (
        <section aria-label={t('recommendation.section.running')}>
          <h2>{t('recommendation.section.running')}</h2>
          <ul className="rec-list">{view.running.map(cardView)}</ul>
        </section>
      )}
    </main>
  )
}
