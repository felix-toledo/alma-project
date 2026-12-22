// What the Ollama card decides to show; the component only renders it (Constitution IV)
import type { OllamaModelView, ToolSupport } from './capability'
import { GIB } from './constants'
import { pickEmptyModel } from './models'
import type { MachineReport } from './requirements'

export type Tone = 'ok' | 'warn' | 'muted'

export const formatGb = (bytes: number): string => (bytes / 1e9).toFixed(1)

const gib = (bytes: number): string => (bytes / GIB).toFixed(1)

export function toolBadge(support: ToolSupport): { tone: Tone; key: `settings.ollama.tools.${ToolSupport}` } {
  const tone: Record<ToolSupport, Tone> = { able: 'ok', not: 'warn', unknown: 'muted' }
  return { tone: tone[support], key: `settings.ollama.tools.${support}` }
}

// The model an agent would really use: its own, or the one an empty field falls back to
export function agentModelWarning(model: string, installed: OllamaModelView[], defaultModel: string): 'settings.ollama.agent.noTools' | 'settings.ollama.agent.unknownTools' | null {
  const name = model || pickEmptyModel({ defaultModel, installed })
  const support = installed.find((m) => m.name === name)?.tools
  if (support === 'not') return 'settings.ollama.agent.noTools'
  return support === 'unknown' ? 'settings.ollama.agent.unknownTools' : null
}

export type PullRefusal = 'empty' | 'otherRegistry' | 'path' | 'cloud' | 'malformed' | 'busy' | 'notRunning'

export const pullRefusalKey = (reason: PullRefusal): `settings.ollama.pull.refuse.${PullRefusal}` => `settings.ollama.pull.refuse.${reason}`

export interface MachineNote { key: `settings.ollama.machine.${'ram' | 'free' | 'blockerArch' | 'blockerDisk' | 'warnRam'}`; params: { ram: string; free: string; need: string; arch: string }; tone: Tone }

export function machineNotes(machine: MachineReport): MachineNote[] {
  const base = { ram: gib(machine.ramBytes), free: gib(machine.freeBytes), need: '', arch: machine.arch }
  const notes: MachineNote[] = [
    { key: 'settings.ollama.machine.ram', params: base, tone: 'muted' },
    { key: 'settings.ollama.machine.free', params: base, tone: 'muted' },
  ]
  for (const blocker of machine.blockers) {
    notes.push(blocker.kind === 'arch'
      ? { key: 'settings.ollama.machine.blockerArch', params: base, tone: 'warn' }
      : { key: 'settings.ollama.machine.blockerDisk', params: { ...base, need: gib(blocker.needBytes), free: gib(blocker.freeBytes) }, tone: 'warn' })
  }
  for (const warning of machine.warnings) notes.push({ key: 'settings.ollama.machine.warnRam', params: { ...base, ram: gib(warning.ramBytes) }, tone: 'warn' })
  return notes
}
