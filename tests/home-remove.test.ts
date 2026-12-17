import { describe, expect, it } from 'vitest'
import { HomeHub } from '../src/coordinator/home/hub'
import type { StateObject } from '../src/coordinator/home/ha'
import type { RegDevice, RegEntity } from '../src/coordinator/home/model'

// A camera device the way the ONVIF integration builds it: the picture plus an infrared lamp switch, both shown.
const camera: RegDevice = { id: 'dev-cam', name: 'camara afu1', name_by_user: null, area_id: null, disabled_by: null, config_entries: ['entry-cam'], manufacturer: 'tp-link', model: 'Tapo C113' } as unknown as RegDevice
const entity = (entityId: string, disabled: string | null = null): RegEntity => ({
  entity_id: entityId,
  device_id: 'dev-cam',
  area_id: null,
  platform: 'onvif',
  disabled_by: disabled,
  hidden_by: null,
  entity_category: null,
  config_entry_id: 'entry-cam'
})
const state = (entityId: string, value: string): StateObject => ({ entity_id: entityId, state: value, attributes: {} }) as unknown as StateObject

function hubWith(entities: RegEntity[]) {
  const calls: unknown[] = []
  const rests: string[] = []
  const hub = new HomeHub()
  const fake = {
    connected: true,
    call: async (message: unknown) => {
      calls.push(message)
      return null
    },
    rest: async (method: string, path: string) => {
      rests.push(`${method} ${path}`)
      return null
    }
  }
  const internals = hub as unknown as { ha: unknown; devices: RegDevice[]; entities: RegEntity[]; states: Map<string, StateObject>; loaded: boolean }
  internals.ha = fake
  internals.devices = [camera]
  internals.entities = entities
  internals.states = new Map(entities.map((e) => [e.entity_id, state(e.entity_id, e.entity_id.startsWith('camera.') ? 'idle' : 'off')]))
  internals.loaded = true
  return { hub, calls, rests }
}

describe('home: removing a part of a device removes the device (013 AC-8.4)', () => {
  it('AC-8.4 removing the camera picture of a camera removes the whole camera, it does not disable the picture', async () => {
    const { hub, calls, rests } = hubWith([entity('camera.camara_afu1_mainstream'), entity('switch.camara_afu1_lampara_ir')])
    // Two parts shown, so each is its own thing with the entity id as its id.
    expect(hub.thing('camera.camara_afu1_mainstream')?.id).toBe('camera.camara_afu1_mainstream')
    const answer = await hub.removeThing('camera.camara_afu1_mainstream')
    expect(answer).toBe('It was removed.')
    expect(rests).toEqual(['DELETE /api/config/config_entries/entry/entry-cam'])
    expect(calls).not.toContainEqual(expect.objectContaining({ type: 'config/entity_registry/update', disabled_by: 'user' }))
  })

  it('AC-8.4 removing the infrared switch of a camera also removes the whole camera', async () => {
    const { hub, rests } = hubWith([entity('camera.camara_afu1_mainstream'), entity('switch.camara_afu1_lampara_ir')])
    await hub.removeThing('switch.camara_afu1_lampara_ir')
    expect(rests).toEqual(['DELETE /api/config/config_entries/entry/entry-cam'])
  })

  it('AC-7.11 parts the person had disabled are enabled again before the camera is removed, so adding it again starts clean', async () => {
    const { hub, calls } = hubWith([entity('camera.camara_afu1_mainstream'), entity('switch.camara_afu1_lampara_ir'), entity('switch.camara_afu1_enfoque_automatico', 'user')])
    await hub.removeThing('dev-cam')
    expect(calls).toContainEqual({ type: 'config/entity_registry/update', entity_id: 'switch.camara_afu1_enfoque_automatico', disabled_by: null })
  })
})
