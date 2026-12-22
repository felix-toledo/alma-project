import { describe, expect, it } from 'vitest'
import { BUBBLE_CHARS, BUBBLE_MS, bubbleText, closesPoint, lookAt, memberHue, readSceneShown, sceneSeats } from '../src/shared/meeting-scene'
import type { Meeting } from '../src/shared/types'

const meeting = (over: Partial<Meeting> = {}): Meeting => ({
  id: 'm1',
  companyId: 'c1',
  topic: 'Pack de stickers',
  agenda: ['Precio'],
  participants: ['ceo', 'ana', 'tom', 'val'],
  chair: 'ceo',
  at: 0,
  prepHours: 2,
  status: 'live',
  prep: {},
  transcript: [],
  createdBy: 'user',
  ...over
})

describe('who sits where (spec 077)', () => {
  it('AC-1.1 every participant sits once in an arc, the chair in the middle', () => {
    const seats = sceneSeats(meeting())
    expect(seats.map((s) => s.id).sort()).toEqual(['ana', 'ceo', 'tom', 'val'])
    expect(seats.find((s) => s.id === 'ceo')?.role).toBe('chair')
    expect(new Set(seats.map((s) => s.x)).size).toBe(seats.length)
    const xs = seats.map((s) => s.x)
    expect([...xs].sort((a, b) => a - b)).toEqual(xs)
    const chair = seats.findIndex((s) => s.role === 'chair')
    expect(chair).toBeGreaterThan(0)
    expect(chair).toBeLessThan(seats.length - 1)
    for (const seat of seats) {
      expect(Math.abs(seat.x)).toBeLessThanOrEqual(1)
      expect(seat.back).toBeGreaterThanOrEqual(0)
      expect(seat.back).toBeLessThanOrEqual(1)
    }
    const edge = seats[0]
    expect(seats[chair].back).toBeGreaterThan(edge.back)
  })

  it('AC-1.1 the person gets the last seat only if they spoke, and a chair missing from the list still sits', () => {
    expect(sceneSeats(meeting()).some((s) => s.id === 'user')).toBe(false)
    const spoke = sceneSeats(meeting({ transcript: [{ speaker: 'user', text: 'Hola', at: 1 }] }))
    expect(spoke[spoke.length - 1]).toMatchObject({ id: 'user', role: 'person' })
    const outside = sceneSeats(meeting({ participants: ['ana', 'ana', 'tom'] }))
    expect(outside.map((s) => s.id).sort()).toEqual(['ana', 'ceo', 'tom'])
    expect(sceneSeats(meeting({ participants: ['ceo'] }))).toEqual([{ id: 'ceo', role: 'chair', x: 0, back: 1 }])
    const full = sceneSeats(meeting({ participants: ['ceo', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], transcript: [{ speaker: 'user', text: 'Hola', at: 1 }] }))
    expect(full).toHaveLength(10)
    expect(Math.max(...full.map((s) => Math.abs(s.x)))).toBeLessThanOrEqual(1)
  })

  it('AC-1.1 robots turn toward the one speaking and face front when nobody speaks', () => {
    const seats = sceneSeats(meeting())
    const [first, last] = [seats[0], seats[seats.length - 1]]
    expect(lookAt(first, last)).toBe('right')
    expect(lookAt(last, first)).toBe('left')
    expect(lookAt(first, undefined)).toBe('front')
    expect(lookAt(first, first)).toBe('front')
  })
})

describe('speech bubbles (spec 077)', () => {
  it('AC-1.3 a bubble drops the Markdown and keeps at most 140 characters, cut on a word', () => {
    expect(BUBBLE_CHARS).toBe(140)
    expect(bubbleText('**Decidido:** se suspende el [precio](https://x.y) en `Pedidos/_plantilla.md`.\n\n- Valentina: costo')).toBe('Decidido: se suspende el precio en Pedidos/_plantilla.md. Valentina: costo')
    const long = 'palabra '.repeat(40)
    const cut = bubbleText(long)
    expect(cut.length).toBeLessThanOrEqual(BUBBLE_CHARS)
    expect(cut.endsWith('palabra…')).toBe(true)
    expect(bubbleText('### Título\n> cita')).toBe('Título cita')
  })

  it('AC-1.3 a bubble stays six seconds', () => {
    expect(BUBBLE_MS).toBe(6000)
  })

  it('AC-1.4 a chair turn that closes a point is told apart from any other', () => {
    expect(closesPoint('Cierro el punto 2. Nada de esto está aprobado.')).toBe(true)
    expect(closesPoint('**Decidido:** se suspende el precio.')).toBe(true)
    expect(closesPoint('Decided: no price until costing.')).toBe(true)
    expect(closesPoint('I close point 3.')).toBe(true)
    expect(closesPoint('Tomás, mi parte del punto 3: necesito las medidas.')).toBe(false)
  })
})

describe('colors and the show/hide choice (spec 077)', () => {
  it('BR-5 a member keeps the same color from their id alone', () => {
    expect(memberHue('ana')).toBe(memberHue('ana'))
    expect(memberHue('ana')).not.toBe(memberHue('tom'))
    for (const id of ['ana', 'tom', 'puesto-ou17zm9', '']) {
      expect(memberHue(id)).toBeGreaterThanOrEqual(0)
      expect(memberHue(id)).toBeLessThan(360)
    }
  })

  it('AC-2.2 the scene is shown unless "hidden" was remembered', () => {
    expect(readSceneShown(null)).toBe(true)
    expect(readSceneShown('x')).toBe(true)
    expect(readSceneShown('hidden')).toBe(false)
  })

  it('AC-4.2 a meeting with no transcript yet has seats and nothing to say', () => {
    const seats = sceneSeats(meeting({ status: 'scheduled' }))
    expect(seats).toHaveLength(4)
    expect(bubbleText('')).toBe('')
  })
})
