import { describe, expect, it } from 'vitest'
import { normalizeLook, OFFICE_GESTURE_MS, officeGesture, ROBOT_FPS, ROBOT_MAX_PIXEL_RATIO, robotFrameDue, robotPixelRatio, robotReducedMotion, robotSpeed, presetLook, QUIET_ACTIVITY, ROBOT_DEFAULT, ROBOT_TIMING, robotLayout, robotMood, robotPointer, robotState, toolCostume, trackActivity } from '../src/shared/robot'
import type { LiveEvent } from '../src/shared/types'

describe('robot look', () => {
  it('falls back to the default for missing or invalid saved values', () => {
    expect(normalizeLook(null)).toEqual(ROBOT_DEFAULT)
    expect(normalizeLook('x')).toEqual(ROBOT_DEFAULT)
    const look = normalizeLook({ body: 'red', accent: '#ABCDEF', hat: 'helmet', neck: 'scarf', wings: 'no', glasses: true })
    expect(look.body).toBe(ROBOT_DEFAULT.body)
    expect(look.accent).toBe('#abcdef')
    expect(look.hat).toBe('none')
    expect(look.neck).toBe('scarf')
    expect(look.wings).toBe(true)
    expect(look.glasses).toBe(true)
  })

  it('applies a preset over the default and ignores an unknown one', () => {
    expect(presetLook('elegant')).toMatchObject({ hat: 'tophat', neck: 'bowtie', jacket: true, visible: true })
    expect(presetLook('nope')).toEqual(ROBOT_DEFAULT)
  })

  it('keeps placement and visibility when a preset is applied', () => {
    const current = { ...ROBOT_DEFAULT, visible: false, corner: 'top-left' as const, size: 'large' as const, body: '#000000' }
    expect(presetLook('pink', current)).toMatchObject({ visible: false, corner: 'top-left', size: 'large', hat: 'bow', body: '#fff1f4' })
  })

  it('accepts only known corners and sizes', () => {
    expect(normalizeLook({ corner: 'middle', size: 'huge' })).toMatchObject({ corner: 'bottom-right', size: 'medium' })
    expect(normalizeLook({ corner: 'top-left', size: 'small' })).toMatchObject({ corner: 'top-left', size: 'small' })
  })

  it('hides the antenna under a hat and lifts the halo over tall hats', () => {
    expect(robotLayout(ROBOT_DEFAULT)).toEqual({ antenna: true, haloY: 1.68 })
    expect(robotLayout({ ...ROBOT_DEFAULT, hat: 'tophat' })).toEqual({ antenna: false, haloY: 2.05 })
    expect(robotLayout({ ...ROBOT_DEFAULT, hat: 'crown' }).haloY).toBe(1.85)
    expect(robotLayout({ ...ROBOT_DEFAULT, antenna: false }).antenna).toBe(false)
  })
})

describe('robot mood', () => {
  it('follows the voice turn first, then a running chat', () => {
    expect(robotMood('recording', false)).toBe('listening')
    expect(robotMood('speaking', true)).toBe('speaking')
    expect(robotMood('transcribing', false)).toBe('thinking')
    expect(robotMood('thinking', false)).toBe('thinking')
    expect(robotMood('listening', false)).toBe('idle')
    expect(robotMood('off', true)).toBe('thinking')
    expect(robotMood('error', false)).toBe('idle')
  })
})

describe('robot activity', () => {
  const ev = (e: Parameters<typeof trackActivity>[1], a = QUIET_ACTIVITY, now = 1000) => trackActivity(a, e, now)

  it('picks the outfit from the tool', () => {
    expect(toolCostume('home_control')).toBe('home')
    expect(toolCostume('camera_look')).toBe('home')
    expect(toolCostume('create_company')).toBe('company')
    expect(toolCostume('assign_task')).toBe('company')
    expect(toolCostume('web_search')).toBe('none')
  })

  it('thinks while running, writes while text streams, works while a tool runs', () => {
    expect(robotState('off', true, QUIET_ACTIVITY, 5000).mood).toBe('thinking')
    const text = ev({ type: 'stream.text', scope: { threadId: 't' }, text: 'Hola' })
    expect(robotState('off', true, text, 1500).mood).toBe('writing')
    expect(robotState('off', true, text, 1000 + ROBOT_TIMING.text + 1).mood).toBe('thinking')
    const tool = ev({ type: 'stream.tool', scope: { threadId: 't' }, id: '1', name: 'web_search' })
    expect(robotState('off', true, tool, 2000)).toEqual({ mood: 'working', costume: 'none' })
  })

  it('wears the hard hat for the house and the suit for a company, for the run and a while after', () => {
    const home = ev({ type: 'stream.tool', scope: { threadId: 't' }, id: '1', name: 'home_control' })
    expect(robotState('off', true, home, 1200)).toEqual({ mood: 'working', costume: 'home' })
    const done = trackActivity(home, { type: 'run.finished', threadId: 't' }, 9000)
    expect(robotState('off', false, done, 9500)).toEqual({ mood: 'happy', costume: 'home' })
    expect(robotState('off', false, done, 9000 + ROBOT_TIMING.costume + 1).costume).toBe('none')
    const company = ev({ type: 'stream.tool', scope: { threadId: 't' }, id: '2', name: 'create_company' })
    expect(robotState('off', true, company, 1100).costume).toBe('company')
  })

  it('a new run takes the outfit off; a failed run is not happy; voice wins over the chat', () => {
    const home = ev({ type: 'stream.tool', scope: { threadId: 't' }, id: '1', name: 'home_control' })
    expect(trackActivity(home, { type: 'run.started', threadId: 't' }, 2000).costume).toBe('none')
    const failed = trackActivity(QUIET_ACTIVITY, { type: 'run.finished', threadId: 't', error: 'x' }, 3000)
    expect(robotState('off', false, failed, 3100).mood).toBe('idle')
    expect(robotState('speaking', true, home, 1100)).toEqual({ mood: 'speaking', costume: 'home' })
  })
})

describe('robot pointer', () => {
  it('lets every click through when the pointer is off the robot', () => {
    expect(robotPointer({ overRobot: false, overControl: true })).toEqual({ grab: false, seeThrough: false })
    expect(robotPointer({ overRobot: false, overControl: false })).toEqual({ grab: false, seeThrough: false })
  })
  it('gives a control under the robot the click and turns the robot see-through', () => {
    expect(robotPointer({ overRobot: true, overControl: true })).toEqual({ grab: false, seeThrough: true })
  })
  it('spins the robot only when nothing clickable is under it', () => {
    expect(robotPointer({ overRobot: true, overControl: false })).toEqual({ grab: true, seeThrough: false })
  })
})

describe('robot frame budget', () => {
  it('AC-4.1 draws at most 30 frames per second', () => {
    expect(ROBOT_FPS).toBe(30)
    expect(robotFrameDue(1000, 1016.7, false)).toBe(false)
    expect(robotFrameDue(1000, 1020, false)).toBe(false)
    expect(robotFrameDue(1000, 1033.2, false)).toBe(true)
    expect(robotFrameDue(1000, 1100, false)).toBe(true)
  })

  it('AC-4.2 draws nothing while the window is hidden', () => {
    expect(robotFrameDue(0, 5000, true)).toBe(false)
  })

  it('AC-4.6 the moving-background switch does not slow the robot', () => {
    expect(robotReducedMotion(false, 'reduced')).toBe(false)
    expect(robotReducedMotion(false, 'off')).toBe(false)
    expect(robotReducedMotion(true, '')).toBe(true)
  })

  it('AC-4.3 reduced motion moves slower but keeps the same frame rate', () => {
    expect(robotSpeed(true)).toBe(0.15)
    expect(robotSpeed(false)).toBe(1)
  })

  it('AC-4.4 caps the pixel ratio at 1.5', () => {
    expect(ROBOT_MAX_PIXEL_RATIO).toBe(1.5)
    expect(robotPixelRatio(3)).toBe(1.5)
    expect(robotPixelRatio(1)).toBe(1)
    expect(robotPixelRatio(0)).toBe(1)
  })
})

describe('060 US-5 the office outfit in Companies', () => {
  it('AC-5.1 BR-8 in Companies the robot wears the office outfit; elsewhere its own look', () => {
    expect(robotState('off', false, QUIET_ACTIVITY, 1000, 'companies').costume).toBe('office')
    expect(robotState('off', false, QUIET_ACTIVITY, 1000, 'chat').costume).toBe('none')
    expect(robotState('off', false, QUIET_ACTIVITY, 1000).costume).toBe('none')
  })

  it('AC-5.2 a tool outfit in progress wins over the office one, which comes back when it ends', () => {
    const working = trackActivity(QUIET_ACTIVITY, { type: 'stream.tool', name: 'home_set_light' } as LiveEvent, 1000)
    expect(robotState('off', true, working, 1500, 'companies').costume).toBe('home')
    expect(robotState('off', false, working, 1000 + ROBOT_TIMING.costume + 1, 'companies').costume).toBe('office')
  })

  it('AC-5.3 the bow-tie gesture lasts about 1.2 s once and is skipped under reduced motion', () => {
    expect(officeGesture(0, false)).toBe(0)
    expect(officeGesture(OFFICE_GESTURE_MS / 2, false)).toBeCloseTo(1, 1)
    expect(officeGesture(OFFICE_GESTURE_MS + 1, false)).toBe(0)
    expect(OFFICE_GESTURE_MS).toBe(1200)
    for (const t of [0, 300, 600, 900]) expect(officeGesture(t, true)).toBe(0)
  })
})
