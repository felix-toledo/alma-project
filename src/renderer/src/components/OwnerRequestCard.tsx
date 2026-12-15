import type { OwnerRequestView } from '../../../shared/contacts/view'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'

type Answer = 'allow' | 'refuse' | 'send' | 'discard'

/** A request a contact's run passed on (spec 043 AC-3.4, AC-3.6). The summary and the draft are plain quoted text, never markdown or links. */
export function OwnerRequestCard({ item }: { item: OwnerRequestView }): React.JSX.Element {
  const t = useT()
  const answer = (value: Answer): void => void request({ method: 'contacts.request.answer', id: item.id, answer: value })
  return (
    <div className="card">
      <div className="row space">
        <span>
          <span className="badge">{item.who}</span> <span className="badge">{t('contacts.request.byContact')}</span>
        </span>
        <span className="muted small">{new Date(item.expiresAt).toLocaleString()}</span>
      </div>
      <p className="small" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t('chan.contact.ownerRequest', { name: item.who, summary: item.summary })}</p>
      {item.state === 'reply-ready' && item.reply && <blockquote className="muted" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.reply}</blockquote>}
      <div className="row">
        {item.state === 'pending' && (
          <>
            <button className="primary small touch-target" onClick={() => answer('allow')}>{t('contacts.request.allow')}</button>
            <button className="ghost small touch-target" onClick={() => answer('refuse')}>{t('contacts.request.refuse')}</button>
          </>
        )}
        {item.state === 'allowed' && <span className="muted small">{t('contacts.request.working')}</span>}
        {item.state === 'reply-ready' && (
          <>
            <button className="primary small touch-target" onClick={() => answer('send')}>{t('contacts.request.send')}</button>
            <button className="ghost small touch-target" onClick={() => answer('discard')}>{t('contacts.request.discard')}</button>
          </>
        )}
        {item.state === 'failed' && <span className="text-danger small">{t('contacts.request.failed')}</span>}
      </div>
    </div>
  )
}
