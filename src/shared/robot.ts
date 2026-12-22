import type { LiveEvent, VoiceState } from './types'

export type RobotMood = 'idle' | 'listening' | 'thinking' | 'writing' | 'working' | 'speaking' | 'happy'
export type RobotCostume = 'none' | 'home' | 'company' | 'office'
export type RobotHat = 'none' | 'cap' | 'tophat' | 'crown' | 'bow'
export type RobotNeck = 'none' | 'scarf' | 'bowtie'
export type RobotCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left'
export type RobotSize = 'small' | 'medium' | 'large'

export interface RobotLook {
  visible: boolean
  corner: RobotCorner
  size: RobotSize
  body: string
  accent: string
  light: string
  halo: string
  cloth: string
  hat: RobotHat
  neck: RobotNeck
  jacket: boolean
  glasses: boolean
  showHalo: boolean
  wings: boolean
  antenna: boolean
  cheeks: boolean
  heart: boolean
  costumes: boolean
}

export const ROBOT_DEFAULT: RobotLook = {
  visible: true,
  corner: 'bottom-right',
  size: 'medium',
  body: '#eef2f7',
  accent: '#3fb8b0',
  light: '#5fe8ff',
  halo: '#f5c451',
  cloth: '#e0566b',
  hat: 'none',
  neck: 'none',
  jacket: false,
  glasses: false,
  showHalo: true,
  wings: true,
  antenna: true,
  cheeks: true,
  heart: true,
  costumes: true
}

export type RobotPresetId = 'alma' | 'night' | 'pink' | 'elegant' | 'queen' | 'sport'

export const ROBOT_PRESETS: { id: RobotPresetId; look: Partial<RobotLook> }[] = [
  { id: 'alma', look: {} },
  { id: 'night', look: { body: '#2b3440', accent: '#7a5cff', light: '#9dfcff', halo: '#c9d6ff', cloth: '#4b3fa8', neck: 'scarf' } },
  { id: 'pink', look: { body: '#fff1f4', accent: '#ff8fb1', light: '#ff6fa8', halo: '#ffd36b', cloth: '#ffb3c8', hat: 'bow' } },
  { id: 'elegant', look: { body: '#f5f2ea', accent: '#2f3a4a', light: '#ffd36b', halo: '#e6b84a', cloth: '#1f2630', hat: 'tophat', neck: 'bowtie', jacket: true } },
  { id: 'queen', look: { body: '#fbf7ff', accent: '#b18cff', light: '#e3b5ff', halo: '#f5c451', cloth: '#7b4fd6', hat: 'crown', showHalo: false } },
  { id: 'sport', look: { body: '#eef6f0', accent: '#2fae5b', light: '#7dffb0', halo: '#f5c451', cloth: '#f26b38', hat: 'cap', glasses: true } }
]

const HATS: RobotHat[] = ['none', 'cap', 'tophat', 'crown', 'bow']
const NECKS: RobotNeck[] = ['none', 'scarf', 'bowtie']
const CORNERS: RobotCorner[] = ['bottom-right', 'bottom-left', 'top-right', 'top-left']
const SIZES: RobotSize[] = ['small', 'medium', 'large']
const COLOR = /^#[0-9a-f]{6}$/i

/** Turns whatever was saved (old, partial or hand-edited) into a complete look; anything invalid falls back to the default. */
export function normalizeLook(raw: unknown): RobotLook {
  const look: RobotLook = { ...ROBOT_DEFAULT }
  if (!raw || typeof raw !== 'object') return look
  const r = raw as Record<string, unknown>
  for (const key of ['body', 'accent', 'light', 'halo', 'cloth'] as const) {
    const v = r[key]
    if (typeof v === 'string' && COLOR.test(v)) look[key] = v.toLowerCase()
  }
  for (const key of ['visible', 'jacket', 'glasses', 'showHalo', 'wings', 'antenna', 'cheeks', 'heart', 'costumes'] as const) {
    if (typeof r[key] === 'boolean') look[key] = r[key]
  }
  if (HATS.includes(r.hat as RobotHat)) look.hat = r.hat as RobotHat
  if (NECKS.includes(r.neck as RobotNeck)) look.neck = r.neck as RobotNeck
  if (CORNERS.includes(r.corner as RobotCorner)) look.corner = r.corner as RobotCorner
  if (SIZES.includes(r.size as RobotSize)) look.size = r.size as RobotSize
  return look
}

/** A preset changes how the robot looks; where it sits and whether it shows stay as they were. */
export function presetLook(id: string, current: RobotLook = ROBOT_DEFAULT): RobotLook {
  const preset = ROBOT_PRESETS.find((p) => p.id === id)
  return { ...ROBOT_DEFAULT, ...(preset?.look ?? {}), visible: current.visible, corner: current.corner, size: current.size }
}

/** What the robot shows: the voice turn wins over a chat run; a wake-word wait is not listening yet. */
export function robotMood(voice: VoiceState, running: boolean): RobotMood {
  if (voice === 'recording') return 'listening'
  if (voice === 'speaking') return 'speaking'
  if (voice === 'transcribing' || voice === 'thinking') return 'thinking'
  return running ? 'thinking' : 'idle'
}

const COMPANY_TOOLS = new Set(['create_company', 'edit_company', 'assign_task', 'update_task', 'review_task', 'list_tasks', 'ask_colleague', 'escalate', 'schedule_meeting'])

/** Which outfit a tool calls for: the house tools get the hard hat, the company tools the suit. */
export function toolCostume(name: string): RobotCostume {
  if (/^(home_|camera_)/.test(name)) return 'home'
  if (COMPANY_TOOLS.has(name)) return 'company'
  return 'none'
}

/** What the chat is doing right now, kept from the live events (times in ms). */
export interface RobotActivity {
  textAt: number
  toolAt: number
  finishedAt: number
  costume: RobotCostume
  costumeAt: number
}

const NEVER = Number.NEGATIVE_INFINITY
export const QUIET_ACTIVITY: RobotActivity = { textAt: NEVER, toolAt: NEVER, finishedAt: NEVER, costume: 'none', costumeAt: NEVER }

/** How long each sign lasts after its last event. */
export const ROBOT_TIMING = { text: 1500, tool: 3000, happy: 2500, costume: 6000 }

export function trackActivity(a: RobotActivity, event: LiveEvent, now: number): RobotActivity {
  switch (event.type) {
    case 'run.started':
      return { ...a, finishedAt: NEVER, costume: 'none', costumeAt: NEVER }
    case 'stream.text':
      return { ...a, textAt: now }
    case 'stream.tool': {
      const costume = toolCostume(event.name)
      return costume === 'none' ? { ...a, toolAt: now } : { ...a, toolAt: now, costume, costumeAt: now }
    }
    case 'run.finished':
      return { ...a, finishedAt: event.error ? NEVER : now, costumeAt: a.costume === 'none' ? a.costumeAt : now }
    default:
      return a
  }
}

/** The robot's action and outfit: a voice turn decides the action; a chat run shows thinking, writing or working. */
export function robotState(voice: VoiceState, running: boolean, a: RobotActivity, now: number, section?: string): { mood: RobotMood; costume: RobotCostume } {
  const byTool = a.costume !== 'none' && (running || now - a.costumeAt < ROBOT_TIMING.costume) ? a.costume : 'none'
  // Spec 060 BR-8: Companies dresses the robot for the office; a tool's outfit in progress still wins.
  const costume: RobotCostume = byTool === 'none' && section === 'companies' ? 'office' : byTool
  const byVoice = robotMood(voice, false)
  if (byVoice !== 'idle') return { mood: byVoice, costume }
  if (running) {
    if (now - a.textAt < ROBOT_TIMING.text) return { mood: 'writing', costume }
    if (now - a.toolAt < ROBOT_TIMING.tool) return { mood: 'working', costume }
    return { mood: 'thinking', costume }
  }
  if (now - a.finishedAt < ROBOT_TIMING.happy) return { mood: 'happy', costume }
  return { mood: 'idle', costume }
}

/** How long the robot takes to straighten its bow tie on entering Companies (spec 060 AC-5.3). */
export const OFFICE_GESTURE_MS = 1200

/** How far the hand is raised to the bow tie, 0 to 1, a given time after the office outfit went on; none under reduced motion. */
export function officeGesture(elapsed: number, reduced: boolean): number {
  if (reduced || elapsed <= 0 || elapsed >= OFFICE_GESTURE_MS) return 0
  return Math.sin((Math.PI * elapsed) / OFFICE_GESTURE_MS)
}

/** A hat sits where the antenna is, so the antenna hides; the halo rises above a tall hat. */
export function robotLayout(look: RobotLook): { antenna: boolean; haloY: number } {
  return {
    antenna: look.antenna && look.hat === 'none',
    haloY: look.hat === 'tophat' ? 2.05 : look.hat === 'crown' ? 1.85 : 1.68
  }
}

/**
 * Who gets a click on the robot's corner. The robot floats over the app, so a control under it
 * (a switch in Settings, a button) always wins and the robot fades so the control can be seen;
 * the robot spins only when the pointer is on its body over empty space.
 */
export function robotPointer(at: { overRobot: boolean; overControl: boolean }): { grab: boolean; seeThrough: boolean } {
  return { grab: at.overRobot && !at.overControl, seeThrough: at.overRobot && at.overControl }
}

/** The scene draws at most this many frames per second (060 BR-6). */
export const ROBOT_FPS = 30
/** The canvas never draws at a higher pixel ratio than this (060 BR-6). */
export const ROBOT_MAX_PIXEL_RATIO = 1.5

/** Only the system's reduced-motion preference slows the robot; the app's "moving background" switch is about the background alone (060 BR-4). */
export function robotReducedMotion(systemReduced: boolean, _backgroundSwitch?: string): boolean {
  return systemReduced
}

/** Under reduced motion the robot moves slower but stays smooth at the same frame rate (060 AC-4.3). */
export function robotSpeed(reduced: boolean): number {
  return reduced ? 0.15 : 1
}

/** Whether a frame is due at `now`, given the last drawn frame; nothing is drawn while the window is hidden. */
export function robotFrameDue(last: number, now: number, hidden: boolean): boolean {
  // One millisecond of slack: a 60 Hz display ticks every ~16.6 ms, so two ticks can land just under 1000/30.
  return !hidden && now - last >= 1000 / ROBOT_FPS - 1
}

export function robotPixelRatio(devicePixelRatio: number): number {
  return Math.min(ROBOT_MAX_PIXEL_RATIO, Math.max(1, devicePixelRatio || 1))
}
