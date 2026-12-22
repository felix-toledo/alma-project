import { describe, expect, it } from 'vitest'
import { cameraStreamUrl, monitorColumns, monitorTiles, stepTile } from '../src/shared/camera-monitor'
import type { HomeThing } from '../src/shared/home'
import { compareText } from '../src/shared/i18n/format'

const thing = (id: string, name: string, areaId: string | null, kind: HomeThing['kind'] = 'camera', picture?: string): HomeThing => ({
  id,
  name,
  kind,
  areaId,
  entityId: `${kind}.${id}`,
  state: 'idle',
  on: null,
  available: true,
  attrs: picture ? { entity_picture: picture } : {},
  sensors: []
})

describe('camera monitor', () => {
  it('lists only cameras, ordered by room and name, with their room', () => {
    const tiles = monitorTiles(
      [thing('b', 'Patio', 'out'), thing('l', 'Luz', 'hab', 'light'), thing('a', 'Puerta', 'out'), thing('c', 'Cuna', 'hab'), thing('x', 'Suelta', null)],
      [
        { id: 'out', name: 'Afuera' },
        { id: 'hab', name: 'Habitación' }
      ] as never,
      'Sin habitación',
      compareText('es')
    )
    expect(tiles.map((t) => `${t.room}/${t.name}`)).toEqual(['Afuera/Patio', 'Afuera/Puerta', 'Habitación/Cuna', 'Sin habitación/Suelta'])
  })

  it('sorts with the collation it is given, numbers in number order', () => {
    const tiles = monitorTiles([thing('a', 'Cam 10', null), thing('b', 'Cam 2', null)], [], 'x', compareText('es'))
    expect(tiles.map((t) => t.name)).toEqual(['Cam 2', 'Cam 10'])
  })

  it('lays the wall out as square as possible', () => {
    expect([0, 1, 2, 3, 4, 5, 9, 10, 16, 30].map(monitorColumns)).toEqual([1, 1, 2, 2, 2, 3, 3, 4, 4, 5])
  })

  it('builds the live address from the camera picture, and a fresh one to retry', () => {
    expect(cameraStreamUrl('http://ha:8123', '/api/camera_proxy/camera.patio?token=abc')).toBe('http://ha:8123/api/camera_proxy_stream/camera.patio?token=abc')
    expect(cameraStreamUrl('http://ha:8123', '/api/camera_proxy/camera.patio?token=abc', 2)).toBe('http://ha:8123/api/camera_proxy_stream/camera.patio?token=abc&retry=2')
    expect(cameraStreamUrl(undefined, '/api/camera_proxy/camera.patio')).toBeNull()
    expect(cameraStreamUrl('http://ha:8123', null)).toBeNull()
  })

  it('moves to the next or previous camera, wrapping around', () => {
    const tiles = monitorTiles([thing('a', 'A', null), thing('b', 'B', null), thing('c', 'C', null)], [], 'x', compareText('es'))
    expect(stepTile(tiles, 'a', 1)).toBe('b')
    expect(stepTile(tiles, 'a', -1)).toBe('c')
    expect(stepTile(tiles, 'c', 1)).toBe('a')
    expect(stepTile(tiles, 'zz', 1)).toBe('zz')
  })
})
