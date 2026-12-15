import type { ModelEvent } from '../events'
import { formatInZone } from '../range'
import type { EventInput, EventPatch, EventScope } from './event'

/** What the approval card of a calendar write shows (AC-5.1, AC-5.4). Plain data: the window words it in the person's language. */
export interface CalendarCardView {
  action: 'create' | 'update' | 'delete'
  calendar: string
  /** The event's title: the new one on create, the current one on update and delete. */
  title: string
  rows: { field: 'title' | 'start' | 'end' | 'location'; before?: string; after?: string }[]
  /** Only for a recurring event: which part the change touches. */
  recurring?: { scope: EventScope }
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

/** A time in the person's zone, as `2026-03-10 09:00 (Europe/Berlin)`; a date stays a date. */
export function shownTime(text: string, zone: string): string {
  if (DATE_ONLY.test(text)) return text
  const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/.test(text)
  const wall = hasOffset ? formatInZone(new Date(text), zone) : text
  return `${wall.slice(0, 10)} ${wall.slice(11, 16)} (${zone})`
}

export function cardOfCreate(input: EventInput, label: string, zone: string): CalendarCardView {
  return {
    action: 'create',
    calendar: label,
    title: input.title,
    rows: [
      { field: 'title', after: input.title },
      { field: 'start', after: shownTime(input.start, zone) },
      { field: 'end', after: shownTime(input.end, zone) },
      ...(input.location ? [{ field: 'location' as const, after: input.location }] : [])
    ]
  }
}

export function cardOfUpdate(before: ModelEvent, patch: EventPatch, label: string, zone: string): CalendarCardView {
  const rows: CalendarCardView['rows'] = []
  const change = (field: 'title' | 'start' | 'end' | 'location', was: string | undefined, now: string | undefined): void => {
    if (now !== undefined && now !== was) rows.push({ field, before: was, after: now })
  }
  change('title', before.title, patch.title)
  change('start', shownTime(before.start, zone), patch.start === undefined ? undefined : shownTime(patch.start, zone))
  change('end', shownTime(before.end, zone), patch.end === undefined ? undefined : shownTime(patch.end, zone))
  change('location', before.location, patch.location)
  return { action: 'update', calendar: label, title: before.title, rows, ...(before.recurring ? { recurring: { scope: patch.scope ?? 'occurrence' } } : {}) }
}

export function cardOfDelete(before: ModelEvent, label: string, scope: EventScope): CalendarCardView {
  return {
    action: 'delete',
    calendar: label,
    title: before.title,
    rows: [
      { field: 'start', before: shownTime(before.start, before.zone) },
      { field: 'end', before: shownTime(before.end, before.zone) },
      ...(before.location ? [{ field: 'location' as const, before: before.location }] : [])
    ],
    ...(before.recurring ? { recurring: { scope } } : {})
  }
}
