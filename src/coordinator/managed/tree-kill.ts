import { ManagedError } from './error'
import { run } from './run'
import { system32 } from '../../shared/system32'

const NOT_FOUND = 128

/** Ends a process and every process it started. A process that is already gone is not an error. */
export async function killTree(pid: number, deps: { run: typeof run } = { run }): Promise<void> {
  if (!Number.isInteger(pid) || pid <= 0) throw new ManagedError('pid', String(pid))
  const result = await deps.run(system32('taskkill.exe'), ['/PID', String(pid), '/T', '/F'])
  if (result.code !== 0 && result.code !== NOT_FOUND) throw new ManagedError('kill', result.stderr.toString().trim().slice(0, 200))
}
