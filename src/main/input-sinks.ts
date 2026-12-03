// Where a consumer's sink for a request for input lives (spec 054). A value reaches it once, from the window or from
// the coordinator's host request, and is never kept or logged here. In memory only.
export interface InputSink {
  accept(value: string): Promise<'ok' | 'rejected'>
  discard(): void
}

const sinks = new Map<string, InputSink>()

export function registerSink(requestId: string, sink: InputSink): void {
  sinks.set(requestId, sink)
}

/** Hands the value to the sink, once. A thrown error is swallowed: its text could hold the value. */
export async function deliver(requestId: string, value: string): Promise<'ok' | 'rejected'> {
  const sink = sinks.get(requestId)
  if (!sink) return 'rejected'
  sinks.delete(requestId)
  return sink.accept(value).catch((): 'rejected' => 'rejected')
}

export function discard(requestId: string): void {
  sinks.get(requestId)?.discard()
  sinks.delete(requestId)
}

/** For tests. */
export function reset(): void {
  sinks.clear()
}
