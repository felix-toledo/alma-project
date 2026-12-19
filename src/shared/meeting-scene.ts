import type { Meeting } from './types'

/** A bubble shows at most this many characters of a turn (spec 068 BR-2). */
export const BUBBLE_CHARS = 140
/** How long a bubble stays, and the replay step (spec 068 BR-3). */
export const BUBBLE_MS = 6000
/** The show/hide choice lives in the window's storage under this key (spec 068 BR-4). */
export const SCENE_KEY = 'alma.meetingScene'

/** The scene's drawing space; seats are placed in it. */
export const SCENE_WIDTH = 600
export const SCENE_HEIGHT = 210

export type SeatSide = 'head' | 'top' | 'bottom' | 'foot'

export interface Seat {
  id: string
  side: SeatSide
  x: number
  y: number
}

const HEAD = { x: 62, y: 120 }
const FOOT = { x: 538, y: 120 }
const TOP_Y = 66
const BOTTOM_Y = 160
const SIDE_FROM = 165
const SIDE_TO = 435

const spread = (count: number): number[] =>
  Array.from({ length: count }, (_, i) => Math.round(SIDE_FROM + ((SIDE_TO - SIDE_FROM) * (i + 1)) / (count + 1)))

/** Who sits where: the chair at the head, the rest along both sides, the person at the foot only if they spoke (AC-1.1). */
export function sceneSeats(meeting: Meeting): Seat[] {
  const others = [...new Set(meeting.participants)].filter((id) => id !== meeting.chair && id !== 'user')
  const top = others.slice(0, Math.ceil(others.length / 2))
  const bottom = others.slice(top.length)
  const seats: Seat[] = [{ id: meeting.chair, side: 'head', ...HEAD }]
  for (const [i, x] of spread(top.length).entries()) seats.push({ id: top[i], side: 'top', x, y: TOP_Y })
  for (const [i, x] of spread(bottom.length).entries()) seats.push({ id: bottom[i], side: 'bottom', x, y: BOTTOM_Y })
  if (meeting.transcript.some((turn) => turn.speaker === 'user')) seats.push({ id: 'user', side: 'foot', ...FOOT })
  return seats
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
