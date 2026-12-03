// Waits until the page stops changing, at most `maxMs` (spec 036 AC-1.2). The clock and the sampler are injected.
export interface SettleDeps {
  /** A fingerprint of the page (the hash of its tree): equal twice in a row means it did not change. */
  sample(): Promise<string>
  now(): number
  sleep(ms: number): Promise<void>
  signal: AbortSignal
}

export async function waitUntilSettled(deps: SettleDeps, opts: { quietMs?: number; pollMs?: number; maxMs?: number } = {}): Promise<'settled' | 'timeout' | 'aborted'> {
  const { quietMs = 500, pollMs = 100, maxMs = 10_000 } = opts
  const start = deps.now()
  let last = await deps.sample()
  let changedAt = deps.now()
  for (;;) {
    if (deps.signal.aborted) return 'aborted'
    const now = deps.now()
    if (now - start >= maxMs) return 'timeout'
    if (now - changedAt >= quietMs) return 'settled'
    await deps.sleep(pollMs)
    const next = await deps.sample()
    if (next !== last) {
      last = next
      changedAt = deps.now()
    }
  }
}
