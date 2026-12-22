// The abort of what main runs for a coordinator call, one per key (spec 046 AC-6.13, AC-7.6): calls of one key share it, so a cancel ends all of them.
export class RunAborts {
  private readonly live = new Map<string, { controller: AbortController; calls: number }>()

  begin(key: string): { signal: AbortSignal; end(): void } {
    // A cancelled call that is still winding down must not cancel the next one that starts under its key.
    const known = this.live.get(key)
    const entry = known && !known.controller.signal.aborted ? known : { controller: new AbortController(), calls: 0 }
    entry.calls++
    this.live.set(key, entry)
    let ended = false
    return {
      signal: entry.controller.signal,
      end: () => {
        if (ended) return
        ended = true
        if (--entry.calls === 0 && this.live.get(key) === entry) this.live.delete(key)
      }
    }
  }

  cancel(key: string): void {
    this.live.get(key)?.controller.abort()
  }
}
