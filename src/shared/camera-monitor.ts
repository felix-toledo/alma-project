import type { HomeArea, HomeThing } from './home'

export interface MonitorTile {
  id: string
  entityId: string
  name: string
  room: string
  available: boolean
  /** The picture path Home Assistant gives the camera (entity_picture), when it has one. */
  picture: string | null
}

/** The cameras of the house in a stable order (room, then name, by the language's collation), each with the room it is in. */
export function monitorTiles(things: HomeThing[], areas: HomeArea[], noRoom: string, compare: (a: string, b: string) => number): MonitorTile[] {
  return things
    .filter((t) => t.kind === 'camera')
    .map((t) => ({
      id: t.id,
      entityId: t.entityId,
      name: t.name,
      room: areas.find((a) => a.id === t.areaId)?.name ?? noRoom,
      available: t.available,
      picture: typeof t.attrs.entity_picture === 'string' ? t.attrs.entity_picture : null
    }))
    .sort((a, b) => compare(a.room, b.room) || compare(a.name, b.name))
}

/** Columns of the wall: as square as possible, like a security monitor (1, 2×2, 3×3, 4×4…). */
export function monitorColumns(count: number): number {
  if (count <= 1) return 1
  return Math.min(5, Math.ceil(Math.sqrt(count)))
}

/** The live (MJPEG) address of a camera; `retry` changes the address so a broken stream is opened again. */
export function cameraStreamUrl(baseUrl: string | undefined, picture: string | null, retry = 0): string | null {
  if (!baseUrl || !picture) return null
  const url = `${baseUrl}${picture.replace('/camera_proxy/', '/camera_proxy_stream/')}`
  return retry ? `${url}${url.includes('?') ? '&' : '?'}retry=${retry}` : url
}

/** The tile before or after the focused one, wrapping around the wall. */
export function stepTile(tiles: MonitorTile[], focused: string, step: 1 | -1): string {
  const i = tiles.findIndex((t) => t.id === focused)
  if (i < 0 || tiles.length === 0) return focused
  return tiles[(i + step + tiles.length) % tiles.length].id
}
