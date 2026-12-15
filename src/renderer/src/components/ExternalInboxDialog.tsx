import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { InboxView, OwnerRequestView } from '../../../shared/contacts/view'
import { OwnerRequestCard } from './OwnerRequestCard'
import { useT } from '../i18n/useT'
import { onEvent, request } from '../lib/coordinator'
import { Icon } from '../umbra/Icon'

/** Messages from numbers that are not the owner's (spec 043 AC-4.3). The text is the stranger's: plain, never markdown or links. */
export function ExternalInboxDialog({ onClose }: { onClose(): void }) {
  const t = useT()
  const [view, setView] = useState<InboxView>({ entries: [] })
  const [requests, setRequests] = useState<OwnerRequestView[]>([])

  useEffect(() => {
    void request<InboxView>({ method: 'contacts.inbox' }).then(setView)
    void request<OwnerRequestView[]>({ method: 'contacts.requests' }).then(setRequests)
    return onEvent((event) => {
      if (event.type === 'contacts.inbox') setView(event.view)
      if (event.type === 'contacts.requests') setRequests(event.items)
    })
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={t('contacts.inbox.title')}>
        <header className="modal-header">
          <h2>{t('contacts.inbox.title')}</h2>
          <button className="icon-button" onClick={onClose} title={t('contacts.inbox.close')}>
            <Icon icon={X} size="sm" />
          </button>
        </header>
        <section className="tab-content single">
          <p className="muted small">{t('contacts.inbox.about')}</p>
          {requests.filter((r) => r.state === 'pending' || r.state === 'allowed' || r.state === 'reply-ready' || r.state === 'failed').map((item) => (
            <OwnerRequestCard key={item.id} item={item} />
          ))}
          {view.entries.length === 0 ? (
            <p className="muted">{t('contacts.inbox.empty')}</p>
          ) : (
            <>
              <div className="row">
                <button className="ghost small touch-target" onClick={() => void request({ method: 'contacts.inbox.clear' })}>
                  {t('contacts.inbox.clear')}
                </button>
                <span className="muted small">{t('contacts.inbox.capReached')}</span>
              </div>
              {[...view.entries].reverse().map((entry) => (
                <div key={entry.id} className="card">
                  <div className="row space">
                    <span>
                      <span className="badge">{entry.label || entry.space}</span> <span className="badge">{t(`contacts.inbox.kind.${entry.kind}`)}</span>
                    </span>
                    <span className="muted small">{new Date(entry.at).toLocaleString()}</span>
                  </div>
                  {entry.text && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{entry.text}</p>}
                  {entry.label && (entry.kind === 'unknown' || entry.kind === 'media') && (
                    <div className="row">
                      <button className="ghost small touch-target" onClick={() => void request({ method: 'contacts.inbox.promote', id: entry.id })}>{t('contacts.inbox.promote')}</button>
                      <button className="ghost small touch-target" onClick={() => void request({ method: 'contacts.inbox.block', id: entry.id })}>{t('contacts.inbox.block')}</button>
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
