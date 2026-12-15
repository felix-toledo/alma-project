import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { calendarExport } from '../src/shared/calendar/export'
import { defaultCalendarSettings, sanitizeCalendarSettings } from '../src/shared/calendar/settings'
import { defaultSettings } from '../src/shared/defaults'
import { SECTION_STATUS } from '../src/shared/settings-registry'
import { harness, SENTINEL } from './support/calendar'

const root = join(__dirname, '..')
const entry = { id: 'c1', kind: 'ical', label: 'Work', color: 'warm', enabled: true, readOnly: true }

describe('the calendar registry in settings', () => {
  it('AC-2.4 (050) CalendarView and the public settings carry no address', async () => {
    const h = harness()
    await h.service.add({ address: SENTINEL, label: 'Work' })
    const payload = JSON.stringify({ view: h.service.list(), settings: { ...defaultSettings(), calendars: { list: h.registry, source: true } } })
    expect(payload).not.toContain('SENTINELKEY123')
    expect(payload).toContain('Work')
    expect(Object.keys(h.service.list()[0]).sort()).toEqual(['color', 'enabled', 'id', 'kind', 'label', 'readOnly', 'status'])
  })

  it('AC-2.1 (050) the registry persists across a restart and an older settings.json loads the default', () => {
    const saved = JSON.parse(JSON.stringify({ list: [entry], source: true }))
    const google = { clientId: '', accounts: [] }
    expect(sanitizeCalendarSettings(saved)).toEqual({ list: [entry], source: true, google })
    expect(sanitizeCalendarSettings(undefined)).toEqual(defaultCalendarSettings())
    expect(sanitizeCalendarSettings({ list: 'x', source: 'yes' })).toEqual({ list: [], source: false, google })
    expect(defaultSettings().calendars).toEqual({ list: [], source: false, google })
    // a broken, duplicated or hand-edited entry is dropped; a planted address field does not survive
    const messy = sanitizeCalendarSettings({ list: [entry, { ...entry }, { ...entry, id: 'c2', label: '  ' }, { ...entry, id: 'c3', color: 'pink' }, { ...entry, id: 'c4', address: SENTINEL }] })
    expect(messy.list.map((e) => e.id)).toEqual(['c1', 'c4'])
    expect(JSON.stringify(messy)).not.toContain('SENTINELKEY123')
  })

  it('041 Q2 (050) the settings tool never reaches the calendar registry', () => {
    expect(SECTION_STATUS.calendars).toBe('excluded')
  })

  it('AC-6.9 (050) the export includes the registry and never an address; erase history leaves the calendars; removing one deletes its secret', async () => {
    const exported = JSON.stringify(calendarExport({ list: [{ ...entry, address: SENTINEL } as never], source: true, google: { clientId: '', accounts: [] } }))
    expect(exported).toContain('Work')
    expect(exported).not.toContain('SENTINELKEY123')
    expect(Object.keys(JSON.parse(exported).calendars[0]).sort()).toEqual(['color', 'enabled', 'kind', 'label', 'readOnly'])
    const index = readFileSync(join(root, 'src', 'coordinator', 'index.ts'), 'utf8')
    const erase = index.slice(index.indexOf("case 'privacy.erase'"), index.indexOf("case 'privacy.erase'") + 2500)
    expect(erase.split("\n    case '")[0]).not.toMatch(/calendar/i)
    expect(index).toContain('calendarExport(settings.calendars)')
    const h = harness()
    await h.service.add({ address: SENTINEL })
    await h.service.remove('id1')
    expect(h.slots.size).toBe(0)
  })
})
