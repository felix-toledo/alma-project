import { useState } from 'react'
import { GLOBAL_FIELD_MAX, type GlobalInstructions, instructionsProblems, visibleLength } from '../../../shared/instructions'
import type { PublicSettings } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { PromptViewer } from './PromptViewer'

const FIELDS = ['aboutMe', 'howToAnswer'] as const

/** Settings → Instructions (spec 056 AC-1.1, AC-1.2): two fields with a live counter; over the limit nothing is saved. */
export function InstructionsSettings({ settings, onChange }: { settings: PublicSettings; onChange(patch: Partial<PublicSettings>): Promise<void> }): React.JSX.Element {
  const t = useT()
  const [draft, setDraft] = useState<GlobalInstructions>(settings.instructions)
  const [saved, setSaved] = useState(false)
  const problems = instructionsProblems(draft)
  const dirty = FIELDS.some((f) => draft[f] !== settings.instructions[f])

  return (
    <>
      <div className="card">
        <h3>{t('instructions.title')}</h3>
        <p className="muted small">{t('instructions.about')}</p>
        {FIELDS.map((field) => {
          const n = visibleLength(draft[field])
          const over = problems.some((p) => p.field === field)
          return (
            <label key={field} className="field">
              {t(`instructions.${field}`)}
              <span className="muted small">{t(`instructions.${field}.hint`)}</span>
              <textarea
                rows={5}
                value={draft[field]}
                aria-invalid={over}
                onChange={(e) => {
                  setSaved(false)
                  setDraft({ ...draft, [field]: e.target.value })
                }}
              />
              <span className={over ? 'error small' : 'muted small'} aria-live="polite">
                {t('instructions.counter', { n, max: GLOBAL_FIELD_MAX })}
                {over ? ` · ${t('instructions.tooLong', { n, max: GLOBAL_FIELD_MAX })}` : ''}
              </span>
            </label>
          )
        })}
        <div className="row">
          <button
            className="primary"
            disabled={!dirty || problems.length > 0}
            onClick={() =>
              void onChange({ instructions: draft }).then(() => setSaved(true))
            }
          >
            {t('instructions.save')}
          </button>
          {saved && <span className="muted small">{t('instructions.saved')}</span>}
        </div>
      </div>
      <PromptViewer settings={settings} />
    </>
  )
}
