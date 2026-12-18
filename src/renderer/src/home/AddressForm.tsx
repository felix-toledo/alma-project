// Changing only a camera's network address (spec 072): one field, the restart note, save or cancel.
import { Loader2, X } from 'lucide-react'
import { useState } from 'react'
import { checkDeviceAddress } from '../../../shared/home-address'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { Icon } from '../umbra/Icon'

interface Props {
  id: string
  name: string
  current: string | null
  onDone(message: string): void
  onClose(): void
}

export function AddressForm({ id, name, current, onDone, onClose }: Props): React.JSX.Element {
  const t = useT()
  const [address, setAddress] = useState(current ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async (): Promise<void> => {
    // The same check the coordinator makes, here first so Home Assistant is never touched for a typo (072 AC-1.5).
    const checked = checkDeviceAddress(address, current)
    if (!checked.ok) return setError(t(`tool.home.address.refused.${checked.reason}`))
    setSaving(true)
    setError('')
    try {
      const done = await request<{ name: string; old: string | null; address: string }>({ method: 'home.thing.address', id, address: checked.address })
      onDone(done.old ? t('tool.home.address.changed', { name: done.name, old: done.old, address: done.address }) : t('tool.home.address.changedNoOld', { name: done.name, address: done.address }))
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <div className="modal" role="dialog" aria-label={t('home.address.title', { name })}>
        <header className="modal-header">
          <h2>{t('home.address.title', { name })}</h2>
          <button className="icon-button" onClick={onClose} disabled={saving} title={t('common.close')}>
            <Icon icon={X} size="sm" />
          </button>
        </header>
        <div className="modal-body">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void save()
            }}
          >
            <label className="field">
              <span>{t('home.address.field')}</span>
              <input autoFocus inputMode="decimal" value={address} disabled={saving} placeholder="192.168.1.50" onChange={(e) => setAddress(e.target.value)} />
            </label>
            {!current && <p className="muted small">{t('home.address.unknown')}</p>}
            {error && <p className="small text-danger">{error}</p>}
            <p className="muted small">{t('home.address.restart')}</p>
            <div className="row gap">
              <button type="submit" className="primary" disabled={saving} aria-busy={saving}>
                {saving ? (
                  <>
                    <Icon icon={Loader2} size={14} className="spin" /> {t('home.address.saving')}
                  </>
                ) : (
                  t('home.address.save')
                )}
              </button>
              <button type="button" className="ghost" onClick={onClose} disabled={saving}>
                {t('home.address.cancel')}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
