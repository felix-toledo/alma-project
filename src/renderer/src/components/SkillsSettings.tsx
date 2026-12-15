import { useCallback, useEffect, useState } from 'react'
import type { SkillEntry, SkillReview } from '../../../shared/skills'
import type { PublicSettings } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { SKILLS_BUDGET_WARNING } from '../lib/skills-view'

const GROUPS = ['starter', 'own', 'imported', 'found'] as const

/** Settings → Skills (spec 056 AC-2.7, AC-2.8, AC-2.11, AC-3.9, AC-4.6): list by origin, on/off, import with a review, restore. */
export function SkillsSettings({ settings }: { settings: PublicSettings }): React.JSX.Element {
  const t = useT()
  const [entries, setEntries] = useState<SkillEntry[]>([])
  const [review, setReview] = useState<SkillReview | undefined>()
  const [problem, setProblem] = useState('')
  const load = useCallback(() => void request<SkillEntry[]>({ method: 'skills.list' }).then(setEntries), [])
  // The list follows the settings too: a skill switched on or off in another place changes `settings.skills`.
  useEffect(load, [load, settings.skills])
  const api = window.desktop.skills
  const done = (): void => {
    setReview(undefined)
    load()
  }
  const startImport = async (kind: 'folder' | 'zip'): Promise<void> => {
    setProblem('')
    const result = await api.review(kind)
    if (!result) return
    if ('ok' in result) setProblem(result.problems.map((p) => p.code).join(', '))
    else setReview(result)
  }
  const crowded = SKILLS_BUDGET_WARNING(entries)

  return (
    <>
      <div className="card">
        <h3>{t('settings.tab.skills')}</h3>
        <p className="muted small">{t('skills.about')}</p>
        <div className="row wrap">
          <button onClick={() => void startImport('folder')}>{t('skills.importFolder')}</button>
          <button onClick={() => void startImport('zip')}>{t('skills.importZip')}</button>
          <button onClick={() => void api.restoreStarters().then(load)}>{t('skills.restoreStarters')}</button>
        </div>
        {problem && <p className="error small" role="alert">{t('skills.importRefused', { problems: problem })}</p>}
        {crowded && <p className="warning small" role="status">{t('skills.listFull')}</p>}
      </div>
      {review && (
        <div className="card" role="dialog" aria-modal="true" aria-label={t('skills.review.title', { name: review.view.name })}>
          <h3>{t('skills.review.title', { name: review.view.name })}</h3>
          <p className="muted small">{t('skills.review.about')}</p>
          <p>{review.view.description}</p>
          <pre className="small">{review.view.body}</pre>
          <ul className="small">
            {review.view.files.map((f) => (
              <li key={f.path}>
                {f.path} {f.isScript && <span className="badge danger">{t('skills.review.script')}</span>}
              </li>
            ))}
          </ul>
          {review.conflict && <p className="warning small">{t('skills.review.conflict', { name: review.view.name })}</p>}
          <div className="row">
            <button className="primary" onClick={() => void api.confirmImport(review.reviewId, review.conflict ? 'replace' : 'create').then(done)}>
              {review.conflict ? t('skills.review.replace') : t('skills.review.add')}
            </button>
            <button onClick={() => void api.discardReview(review.reviewId).then(done)}>{t('skills.review.cancel')}</button>
          </div>
        </div>
      )}
      {GROUPS.map((origin) => {
        const rows = entries.filter((e) => e.origin === origin).sort((a, b) => ((a.group ?? '') < (b.group ?? '') ? -1 : (a.group ?? '') > (b.group ?? '') ? 1 : 0))
        if (!rows.length) return null
        return (
          <div className="card" key={origin}>
            <h3>{t(`skills.group.${origin}`)}</h3>
            {rows.map((entry) => (
              <div className="row" key={entry.name}>
                <label className="row">
                  <input type="checkbox" checked={entry.enabled} disabled={entry.problems.length > 0} onChange={(e) => void api.setEnabled(entry.name, e.target.checked).then(load)} />
                  <strong>{entry.name}</strong>
                  {entry.group && <span className="badge">{t(`skills.starterGroup.${entry.group}`)}</span>}
                </label>
                <span className="muted small">{entry.description}</span>
                {entry.problems.length > 0 && <span className="error small">{t('skills.invalid', { problems: entry.problems.map((p) => p.code).join(', ') })}</span>}
                {entry.origin === 'starter' && <button onClick={() => void api.restoreOriginal(entry.name).then(load)}>{t('skills.restoreOriginal')}</button>}
                <button onClick={() => void api.remove(entry.name).then(load)}>{t('skills.delete')}</button>
              </div>
            ))}
          </div>
        )
      })}
    </>
  )
}

/** The profile editor's limit (spec 056 AC-2.10): all enabled skills, or only the ticked ones; a name whose skill is gone stays, marked. */
export function ProfileSkills({ value, onChange }: { value: string[] | undefined; onChange(next: string[] | undefined): void }): React.JSX.Element {
  const t = useT()
  const [entries, setEntries] = useState<SkillEntry[]>([])
  useEffect(() => void request<SkillEntry[]>({ method: 'skills.list' }).then(setEntries), [])
  const missing = (value ?? []).filter((name) => !entries.some((e) => e.name === name))
  return (
    <fieldset className="field">
      <legend>{t('skills.profile.title')}</legend>
      <label className="check">
        <input type="radio" checked={value === undefined} onChange={() => onChange(undefined)} />
        {t('skills.profile.all')}
      </label>
      <label className="check">
        <input type="radio" checked={value !== undefined} onChange={() => onChange(value ?? [])} />
        {t('skills.profile.only')}
      </label>
      {value !== undefined && (
        <div className="checks">
          {entries.map((e) => (
            <label key={e.name} className="check">
              <input type="checkbox" checked={value.includes(e.name)} onChange={(ev) => onChange(ev.target.checked ? [...value, e.name] : value.filter((n) => n !== e.name))} />
              {e.name}
            </label>
          ))}
          {missing.map((name) => (
            <label key={name} className="check muted">
              <input type="checkbox" checked onChange={() => onChange(value.filter((n) => n !== name))} />
              {name} {t('skills.profile.missing')}
            </label>
          ))}
        </div>
      )}
    </fieldset>
  )
}
