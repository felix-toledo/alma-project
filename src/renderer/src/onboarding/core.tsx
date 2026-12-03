import { useEffect } from 'react'
import { NAME_MAX, PURPOSE_TEXT_MAX, PURPOSE_TILES, validateName, validatePurpose } from '../../../shared/onboarding/profile'
import { useT } from '../i18n/useT'
import { Head, Tile, useText } from './parts'
import type { ScreenProps } from './types'

export function WelcomeScreen(): React.JSX.Element {
  return <Head title="onboarding.welcome.title" body="onboarding.welcome.body" />
}

export function NameScreen({ draft, setDraft, register }: ScreenProps): React.JSX.Element {
  const t = useT()
  const checked = validateName(draft.name)
  const tooLong = !checked.ok && checked.reason === 'too-long'
  useEffect(() => {
    // An empty name is the same as skipping: nothing is written and the saved one stays (AC-2.1).
    register(async () => {
      const result = validateName(draft.name)
      if (!result.ok) return result.reason === 'empty' ? {} : false
      return { profile: { name: result.value, purposes: draft.purposes, purposeText: draft.purposeText } }
    })
  })
  return (
    <>
      <Head title="onboarding.name.title" body="onboarding.name.body" />
      <input value={draft.name} placeholder={t('onboarding.name.placeholder')} aria-label={t('onboarding.name.title')} aria-invalid={tooLong} onChange={(e) => setDraft({ name: e.target.value })} />
      {tooLong && (
        <p className="ob-small ob-error" role="alert">
          {t('onboarding.name.tooLong', { max: NAME_MAX })}
        </p>
      )}
    </>
  )
}

export function PurposeScreen({ draft, setDraft, register }: ScreenProps): React.JSX.Element {
  const t = useT()
  const text = useText()
  const checked = validatePurpose(draft.purposes, draft.purposeText)
  useEffect(() => {
    register(async () => {
      const result = validatePurpose(draft.purposes, draft.purposeText)
      return result.ok ? { profile: { name: draft.name, purposes: result.tiles, purposeText: result.text } } : false
    })
  })
  const label = (tile: (typeof PURPOSE_TILES)[number]): string => {
    const words = text(`onboarding.purpose.tile.${tile}`)
    return words.charAt(0).toUpperCase() + words.slice(1)
  }
  return (
    <>
      <Head title="onboarding.purpose.title" body="onboarding.purpose.body" />
      <div className="ob-tiles" role="group" aria-label={t('onboarding.purpose.title')}>
        {PURPOSE_TILES.map((tile) => (
          <Tile key={tile} checked={draft.purposes.includes(tile)} onToggle={() => setDraft({ purposes: draft.purposes.includes(tile) ? draft.purposes.filter((x) => x !== tile) : [...draft.purposes, tile] })}>
            {label(tile)}
          </Tile>
        ))}
      </div>
      <input value={draft.purposeText} placeholder={t('onboarding.purpose.placeholder')} aria-label={t('onboarding.purpose.placeholder')} aria-invalid={!checked.ok} onChange={(e) => setDraft({ purposeText: e.target.value })} />
      {!checked.ok && (
        <p className="ob-small ob-error" role="alert">
          {t('onboarding.purpose.tooLong', { max: PURPOSE_TEXT_MAX })}
        </p>
      )}
    </>
  )
}

export function LanguageScreen({ settings, update }: ScreenProps): React.JSX.Element {
  const t = useT()
  return (
    <>
      <Head title="onboarding.language.title" body="onboarding.language.body" />
      <div className="ob-tiles" role="radiogroup" aria-label={t('onboarding.language.title')}>
        {(['es', 'en'] as const).map((language) => (
          <Tile key={language} role="radio" checked={settings.language === language} onToggle={() => void update({ language })}>
            {t(`settings.language.${language}`)}
          </Tile>
        ))}
      </div>
    </>
  )
}
