// Passwords a Home Assistant step asks for (spec 056). The value arrives from main (window or Telegram -> main -> here)
// under the request's id and goes straight into the step's data: never into a model call, the thread, a log or the audit.
// In memory only, taken once, and dropped after the wait of a request for input.
import { INPUT_LIMITS } from '../../shared/input/request'

export class FlowSecrets {
  private held = new Map<string, { value: string; until: number }>()

  constructor(private now: () => number = Date.now) {}

  put(requestId: string, value: string): void {
    this.sweep()
    this.held.set(requestId, { value, until: this.now() + INPUT_LIMITS.waitMs })
  }

  /** The value once; a second call, or one after the wait, gets nothing. */
  take(requestId: string): string | undefined {
    this.sweep()
    const entry = this.held.get(requestId)
    this.held.delete(requestId)
    return entry?.value
  }

  private sweep(): void {
    const now = this.now()
    for (const [id, entry] of this.held) if (entry.until <= now) this.held.delete(id)
  }
}

/** Names of a step's password fields: what the model must never supply and the person types in a card. */
export const secretFieldsOf = (fields: { name: string; type: string }[]): string[] => fields.filter((f) => f.type === 'password').map((f) => f.name)

/** The model's data without password fields, and without empty optional values (an empty password is still a password to HA). */
export function cleanFlowData(data: Record<string, unknown>, fields: { name: string; type: string; required: boolean }[]): { data: Record<string, unknown>; dropped: string[] } {
  const secret = new Set(secretFieldsOf(fields))
  const optional = new Set(fields.filter((f) => !f.required).map((f) => f.name))
  const out: Record<string, unknown> = {}
  const dropped: string[] = []
  for (const [key, value] of Object.entries(data)) {
    if (secret.has(key)) {
      dropped.push(key)
      continue
    }
    if (optional.has(key) && value === '') continue
    out[key] = value
  }
  return { data: out, dropped }
}
