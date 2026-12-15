import type { CalendarCardView } from '../../../shared/calendar/google/card'
import { useT } from '../i18n/useT'

/** What a calendar write would change (spec 053 AC-5.1, AC-5.4): the calendar, then each field, old to new on a change. Allow and Deny live in ToolCard. */
export function CalendarWriteCard({ view }: { view: CalendarCardView }): React.JSX.Element {
  const t = useT()
  return (
    <div className="mcp-connect">
      <strong>{t(`calendar.google.card.${view.action}`)}</strong>
      <div className="small muted">
        {t('calendar.google.card.calendar')}: {view.calendar}
      </div>
      {view.rows.map((row) => (
        <div key={row.field} className="mcp-entry">
          <span className="detail-label">{t(`calendar.google.card.field.${row.field}`)}</span>
          {row.before !== undefined && row.after !== undefined ? (
            <pre className="code">
              {row.before} → {row.after}
            </pre>
          ) : (
            <pre className="code">{row.after ?? row.before}</pre>
          )}
        </div>
      ))}
      {view.recurring && <div className="small text-warn">{t(`calendar.google.card.${view.recurring.scope}`)}</div>}
    </div>
  )
}
