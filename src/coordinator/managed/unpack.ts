import { ManagedError } from './error'
import { run } from './run'
import { system32 } from '../../shared/system32'

/** Windows' own bsdtar reads zip archives. The destination must be a folder Alma made. */
export async function unzip(zip: string, into: string, signal: AbortSignal, deps: { run: typeof run } = { run }): Promise<void> {
  const result = await deps.run(system32('tar.exe'), ['-xf', zip, '-C', into], { signal })
  if (result.code !== 0) throw new ManagedError('unzip', result.stderr.toString().trim().slice(0, 300))
}
