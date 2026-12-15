import type { CalendarColor } from './types'

/** Umbra tokens only (BR-8): a swatch never carries a hex value. */
export const CALENDAR_COLOR_TOKEN: Record<CalendarColor, string> = {
  accent: 'var(--accent)',
  warm: 'var(--accent-warm)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
  neutral: 'var(--text-secondary)'
}
