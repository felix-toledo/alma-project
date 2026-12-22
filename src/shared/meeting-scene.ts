import type { Meeting } from './types'

/** A bubble shows at most this many characters of a turn (spec 077 BR-2). */
export const BUBBLE_CHARS = 140
/** How long a bubble stays, and the replay step (spec 077 BR-3). */
export const BUBBLE_MS = 6000
/** The show/hide choice lives in the window's storage under this key (spec 077 BR-4). */
export const SCENE_KEY = 'alma.meetingScene'

export interface Seat {
  id: string
  role: 'chair' | 'member' | 'person'
  /** Left to right across the arc, -1 to 1. */
  x: number
  /** How far behind the table, 0 (the ends of the arc) to 1 (the middle). */
  back: number
}

/** Seats are this far apart until the arc is full, then they squeeze to fit. */
const SEAT_GAP = 0.25

/** Who sits where: an arc behind the table facing the viewer, the chair in the middle, the person last and only if they spoke (AC-1.1). */
export function sceneSeats(meeting: Meeting): Seat[] {
  const others = [...new Set(meeting.participants)].filter((id) => id !== meeting.chair && id !== 'user')
  const left = others.slice(0, Math.ceil(others.length / 2))
  const order: { id: string; role: Seat['role'] }[] = [
    ...left.map((id) => ({ id, role: 'member' as const })),
    { id: meeting.chair, role: 'chair' },
    ...others.slice(left.length).map((id) => ({ id, role: 'member' as const }))
  ]
  if (meeting.transcript.some((turn) => turn.speaker === 'user')) order.push({ id: 'user', role: 'person' })
  const middle = order.findIndex((seat) => seat.role === 'chair')
  const far = Math.max(middle, order.length - 1 - middle, 1)
  const gap = Math.min(SEAT_GAP, 1 / far)
  const reach = far * gap
  return order.map((seat, i) => {
    const x = Math.round((i - middle) * gap * 1000) / 1000
    return { ...seat, x: order.length === 1 ? 0 : x, back: order.length === 1 ? 1 : Math.round((1 - (x / reach) ** 2 * 0.999) * 1000) / 1000 }
  })
}

/** Which way a robot turns to look at whoever speaks; front when nobody does or it is itself. */
export function lookAt(from: Seat, to: Seat | undefined): 'left' | 'right' | 'front' {
  if (!to || to.id === from.id || to.x === from.x) return 'front'
  return to.x > from.x ? 'right' : 'left'
}

/** A turn as a bubble: Markdown removed, cut on a word at BR-2 (AC-1.3). */
export function bubbleText(text: string, max = BUBBLE_CHARS): string {
  const plain = text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain.length <= max) return plain
  const room = plain.slice(0, max - 1)
  const space = room.lastIndexOf(' ')
  return `${(space > max / 2 ? room.slice(0, space) : room).replace(/[\s,;:.-]+$/, '')}…`
}

/** A chair's turn that closes a point gets the closing gesture (AC-1.4). */
export function closesPoint(text: string): boolean {
  return /\b(cierro el punto|decidido|i close point|decided)\b/i.test(text.replace(/\*\*/g, ''))
}

/** A member's hue comes from their id alone (BR-5). */
export function memberHue(id: string): number {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  // The golden angle spreads near ids apart on the wheel.
  return Math.floor((hash * 137.508) % 360)
}

/** Shown unless "hidden" was remembered (AC-2.2). */
export function readSceneShown(raw: unknown): boolean {
  return raw !== 'hidden'
}
