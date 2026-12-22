import { GIB, OLLAMA_MODEL_DISK_MARGIN_GIB, OLLAMA_WARN_BELOW_RAM_GIB } from './constants'
import { pickArtifact } from './artifact'
import type { PinnedProgram } from './types'

export interface MachineReport {
  arch: string
  artifact: PinnedProgram | null
  ramBytes: number
  freeBytes: number
  blockers: Array<{ kind: 'arch' } | { kind: 'disk'; needBytes: number; freeBytes: number }>
  warnings: Array<{ kind: 'ram'; ramBytes: number }>
}

export const OLLAMA_PROGRAM_DISK_NEED = (archiveBytes: number, program: PinnedProgram): number => archiveBytes + program.unzippedBytes

export const modelDiskNeed = (modelBytes: number): number => modelBytes + OLLAMA_MODEL_DISK_MARGIN_GIB * GIB

export function diskShortfall(needBytes: number, freeBytes: number): { needBytes: number; freeBytes: number } | null {
  return freeBytes < needBytes ? { needBytes, freeBytes } : null
}

// archiveBytes null (before the click) falls back to the size pinned with the version
export function checkMachine(input: { arch: string; ramBytes: number; freeBytes: number; archiveBytes: number | null }): MachineReport {
  const { arch, ramBytes, freeBytes } = input
  const artifact = pickArtifact(arch)
  const report: MachineReport = { arch, artifact, ramBytes, freeBytes, blockers: [], warnings: [] }
  if (!artifact) {
    report.blockers.push({ kind: 'arch' })
  } else {
    const short = diskShortfall(OLLAMA_PROGRAM_DISK_NEED(input.archiveBytes ?? artifact.zipBytes, artifact), freeBytes)
    if (short) report.blockers.push({ kind: 'disk', ...short })
  }
  if (ramBytes < OLLAMA_WARN_BELOW_RAM_GIB * GIB) report.warnings.push({ kind: 'ram', ramBytes })
  return report
}
