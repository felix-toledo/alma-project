export interface ProcessRef { pid: number; exe: string }

const norm = (path: string): string => path.replaceAll('/', '\\').toLowerCase()

// Only a live process whose executable is the Alma-owned one is ended; a reused pid is left alone (D10)
export function shouldReap(record: ProcessRef | null, running: ProcessRef | null): boolean {
  return !!record && !!running && record.pid === running.pid && norm(record.exe) === norm(running.exe)
}
