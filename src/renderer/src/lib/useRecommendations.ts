import { useEffect, useState } from 'react'
import type { PanelView } from '../../../shared/recommendation/panel'
import { onEvent, request } from './coordinator'

/** The recommended-tasks panel (spec 057): read once, then kept live by the coordinator's events. Always mounted, so the sidebar badge stays current. */
export function useRecommendations(): PanelView | null {
  const [view, setView] = useState<PanelView | null>(null)
  useEffect(() => {
    void request<PanelView | null>({ method: 'recommendation.list' })
      .then(setView)
      .catch(() => setView(null))
    return onEvent((event) => {
      if (event.type === 'recommendation.panel') setView(event.view)
    })
  }, [])
  return view
}
