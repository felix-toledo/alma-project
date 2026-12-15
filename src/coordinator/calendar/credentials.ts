import type { HostRequest } from '../../shared/types'
import type { CalendarCredentialPort } from './service'

/** The calendar service's view of 051's sealed store, over the host requests `main` serves (`src/main/oauth/host.ts`). */
export function hostCalendarCredentials(request: (request: HostRequest) => Promise<{ ok: boolean; message: string }>): CalendarCredentialPort {
  return {
    async get(slot) {
      const result = await request({ action: 'credential.get', slot })
      return result.ok ? result.message : null
    },
    async set(slot, value) {
      await request({ action: 'credential.set', slot, value })
    },
    async delete(slot) {
      await request({ action: 'credential.delete', slot })
    },
    async persistent() {
      return (await request({ action: 'credential.persistent' })).ok
    }
  }
}
