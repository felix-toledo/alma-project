// The Spotify app as the coordinator reaches it: two host actions that carry no input (spec 046 AC-5.7, AC-6.1).
import * as z from 'zod/v4'
import type { HostRequest } from '../../shared/types'
import type { SpotifyHostPort } from './port'

const State = z.object({ install: z.enum(['installed', 'not-installed', 'unknown']), winget: z.boolean() })

export function hostSpotifyPort(request: (r: HostRequest) => Promise<{ ok: boolean; message: string }>): SpotifyHostPort {
  return {
    async launch() {
      return (await request({ action: 'spotify.launch' })).ok ? { ok: true } : { ok: false, reason: 'failed' }
    },
    async state() {
      const reply = await request({ action: 'spotify.state' })
      try {
        const state = State.safeParse(JSON.parse(reply.message))
        if (reply.ok && state.success) return state.data
      } catch {
        // not JSON: unknown, like any failed read
      }
      return { install: 'unknown', winget: false }
    }
  }
}
