import type { SkillView } from '../../../shared/skills'
import { useT } from '../i18n/useT'

/** The skill a create, edit or delete would write, in full (spec 056 AC-3.1, AC-3.12): the person's only gate for a skill's text (BR-25). */
export function SkillCard({ view }: { view: SkillView }): React.JSX.Element {
  const t = useT()
  return (
    <div className="mcp-connect">
      <strong>{view.name}</strong>
      {view.replaces && <div className="badge danger" role="note">{t('skills.card.replaces')}</div>}
      <p>{view.description}</p>
      <pre className="small">{view.body}</pre>
      {view.files.length > 0 && (
        <ul className="small">
          {view.files.map((f) => (
            <li key={f.path}>
              {f.path} {f.isScript && <span className="badge danger">{t('skills.review.script')}</span>}
              {f.content !== undefined && <pre className="small">{f.content}</pre>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
