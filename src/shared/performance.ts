/** The "Optimizar rendimiento" switch lives in the window's storage under this key (066 plan). */
export const PERFORMANCE_KEY = 'alma.performance'

/** Off unless `true` was stored (066 BR-3). */
export function readPerformance(raw: unknown): boolean {
  return raw === true
}

export interface PerformanceView {
  motion: boolean
  robot: boolean
  glass: boolean
  decorations: boolean
}

/** What is actually shown: the switch overrides the person's own choices while on and leaves them untouched (066 BR-1). */
export function performanceView(on: boolean, own: { motion: boolean; robotVisible: boolean }): PerformanceView {
  return { motion: own.motion && !on, robot: own.robotVisible && !on, glass: !on, decorations: !on }
}
