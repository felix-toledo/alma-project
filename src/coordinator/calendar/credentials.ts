import type { HostRequest } from '../../shared/types'
import type { CalendarCredentialPort } from './service'

const FAILED = 'credential-store-failed'

/** The calendar service's view of 051's sealed store, over the host requests `main` serves (`src/main/oauth/host.ts`). */
export function hostCalendarCredentials(request: (request: HostRequest) => Promise<{ ok: boolean; message: string }>): CalendarCredentialPort {
  // A refused write throws a fixed code (never the host's text): callers must not report success with nothing stored.
  const must = async (action: HostRequest): Promise<void> => {
    if (!(await request(action)).ok) throw new Error(FAILED)
  }
  return {
    async get(slot) {
      const result = await request({ action: 'credential.get', slot })
      return result.ok ? result.message : null
    },
    async set(slot, value) {
      await must({ action: 'credential.set', slot, value })
    },
    async delete(slot) {
      await must({ action: 'credential.delete', slot })
    },
    async persistent() {
      return (await request({ action: 'credential.persistent' })).ok
    }
  }
}
