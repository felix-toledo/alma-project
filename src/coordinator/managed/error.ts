/** A failure of a helper that handles a downloaded program. `kind` is what the caller translates; `detail` is the tool's own text, for the log. */
export class ManagedError extends Error {
  constructor(readonly kind: 'unzip' | 'kill' | 'pid', detail: string) {
    super(detail)
  }
}
