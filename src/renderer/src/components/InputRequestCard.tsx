import { KeyRound, MessageCircleQuestion } from 'lucide-react'
import { useEffect, useState } from 'react'
import { translateText } from '../../../shared/i18n/messages'
import type { InputRequestView } from '../../../shared/types'
import { useLanguage, useT } from '../i18n/useT'
import { Icon } from '../umbra/Icon'
import { useBack } from '../umbra/FocusManager'
import { playUISound } from '../umbra/useUISound'

/** One request for input (spec 054): the typed value goes from this field to main only, never to the coordinator, and is not kept in any shared state. */
function Card({ request, onDone }: { request: InputRequestView; onDone(): void }): React.JSX.Element {
  const t = useT()
  const language = useLanguage()
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const destination = request.destination.slot ? `${request.destination.host} (${request.destination.slot})` : request.destination.host
  useEffect(() => playUISound('open-modal'), [])
  const answer = async (reply: { value: string } | { cancel: true }): Promise<void> => {
    setBusy(true)
    try {
      await window.desktop.answerInput(request.requestId, reply)
    } catch {
      playUISound('error')
    }
    setValue('')
    onDone()
  }
  const cancel = (): void => {
    playUISound('back')
    void answer({ cancel: true })
  }
  return (
    <div className="reminder-toast" role="group" aria-label={t('input.card.title')} aria-busy={busy}>
      <Icon icon={request.kind === 'secret' ? KeyRound : MessageCircleQuestion} size="sm" />
      <form
        className="grow mcp-connect"
        onSubmit={(e) => {
          e.preventDefault()
          if (value && !busy) void answer({ value })
        }}
      >
        <strong>{t('input.card.title')}</strong>
        <div>{translateText(language, request.label)}</div>
        <span className="badge">{destination}</span>
        {request.kind === 'choice' ? (
          <div className="row wrap">
            {request.options?.map((option) => (
              <button type="button" key={option} disabled={busy} onClick={() => void answer({ value: option })}>
                {option}
              </button>
            ))}
          </div>
        ) : (
          <input
            type={request.kind === 'secret' ? 'password' : 'text'}
            autoComplete="off"
            autoFocus
            aria-label={destination}
            value={value}
            placeholder={t('settingsTool.secretField')}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
        {request.telegramToo && <div className="small muted">{t('input.card.telegramToo')}</div>}
        <div className="row">
          {request.kind !== 'choice' && (
            <button type="submit" className="primary" disabled={!value || busy}>
              {t('input.card.send')}
            </button>
          )}
          <button type="button" disabled={busy} onClick={cancel}>
            {t('common.cancel')}
          </button>
        </div>
      </form>
    </div>
  )
}

/** The open requests, mounted once at the top of the app next to the reminders. Esc cancels the first one. */
export function InputRequests(): React.JSX.Element | null {
  const [requests, setRequests] = useState<InputRequestView[]>([])
  useEffect(() => {
    const offRequest = window.desktop.onInputRequest((request) => setRequests((list) => [...list.filter((r) => r.requestId !== request.requestId), request]))
    const offClosed = window.desktop.onInputClosed((requestId) => setRequests((list) => list.filter((r) => r.requestId !== requestId)))
    return () => {
      offRequest()
      offClosed()
    }
  }, [])
  const first = requests[0]
  useBack(() => {
    if (!first) return
    playUISound('back')
    void window.desktop.answerInput(first.requestId, { cancel: true }).catch(() => undefined)
  }, requests.length > 0)
  if (!first) return null
  return (
    <div className="reminder-stack" role="status" aria-live="assertive">
      {requests.map((request) => (
        <Card key={request.requestId} request={request} onDone={() => setRequests((list) => list.filter((r) => r.requestId !== request.requestId))} />
      ))}
    </div>
  )
}
