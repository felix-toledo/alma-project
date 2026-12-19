import * as THREE from 'three'
import type { Seat } from '../../../shared/meeting-scene'
import { memberHue } from '../../../shared/meeting-scene'
import { robotFrameDue, robotPixelRatio } from '../../../shared/robot'
import { ACCESSORIES, type Almita, buildAlmita, makeGlowMap } from '../robot/almita'

export interface StageState {
  /** Who is speaking now, if anyone. */
  speaker?: string
  /** The speaker is the chair closing a point. */
  closing: boolean
  looks: Record<string, 'left' | 'right' | 'front'>
}

export interface MeetingStage {
  update(state: StageState): void
  /** Where a robot's head top is on the canvas, 0 to 1 on each axis. */
  anchor(id: string): { x: number; y: number } | null
  dispose(): void
}

const WIDTH = 11
const FLY_SECONDS = 0.9
const FLY_STAGGER = 0.14
const CLOSE_SECONDS = 2.4

interface Actor {
  seat: Seat
  model: Almita
  home: THREE.Vector3
  yaw: number
  phase: number
  talk: number
}

const isStill = (): boolean => {
  const root = document.documentElement
  return root.dataset.motion === 'reduced' || 'perf' in root.dataset || window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Spec 068: every seat of a meeting as an Almita, all in one canvas. Null when 3D cannot start. */
export function createMeetingStage(canvas: HTMLCanvasElement, seats: Seat[]): MeetingStage | null {
  let renderer: THREE.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  } catch {
    return null
  }
  renderer.setPixelRatio(robotPixelRatio(window.devicePixelRatio))
  renderer.outputEncoding = THREE.sRGBEncoding
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.95
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x5b7f96, 0.6))
  const key = new THREE.DirectionalLight(0xfff3e0, 1.2)
  key.position.set(3, 8, 6)
  scene.add(key)
  const rim = new THREE.DirectionalLight(0x7fe6ff, 0.8)
  rim.position.set(-5, 3, -5)
  scene.add(rim)

  const glowMap = makeGlowMap()
  const reach = Math.max(0.5, ...seats.map((s) => Math.abs(s.x)))
  const tableG = new THREE.CylinderGeometry(1, 1, 0.16, 48)
  const tableM = new THREE.MeshPhysicalMaterial({ color: 0x0e1626, roughness: 0.2, metalness: 0.5, clearcoat: 1, transparent: true, opacity: 0.82 })
  const table = new THREE.Mesh(tableG, tableM)
  table.scale.set(reach * WIDTH * 0.92 + 1.2, 1, 1.9)
  table.position.set(0, -1.55, 0.9)
  scene.add(table)
  const edgeG = new THREE.TorusGeometry(1, 0.012, 8, 64)
  const edgeM = new THREE.MeshBasicMaterial({ color: 0x5fe8ff, transparent: true, opacity: 0.55, toneMapped: false })
  const edge = new THREE.Mesh(edgeG, edgeM)
  edge.rotation.x = Math.PI / 2
  edge.scale.set(table.scale.x, table.scale.z, 1)
  edge.position.set(0, -1.46, 0.9)
  scene.add(edge)

  const actors: Actor[] = seats.map((seat, i) => {
    const hue = memberHue(seat.id)
    const model = buildAlmita({
      hue: seat.role === 'person' ? 42 : hue,
      suit: seat.role === 'chair',
      accessory: seat.role === 'member' ? ACCESSORIES[(hue + i) % ACCESSORIES.length] : 'none',
      glowMap
    })
    const home = new THREE.Vector3(seat.x * WIDTH, 0, -0.6 - seat.back * 2.2)
    model.root.position.copy(home)
    model.root.rotation.y = -seat.x * 0.45
    scene.add(model.root)
    return { seat, model, home, yaw: 0, phase: i * 1.7, talk: 0 }
  })

  let state: StageState = { closing: false, looks: {} }
  let closeAt = -1
  let frame = 0
  let last = 0
  let start = -1
  let disposed = false

  const fit = (): void => {
    const box = canvas.parentElement ?? canvas
    const w = Math.max(1, box.clientWidth)
    const h = Math.max(1, box.clientHeight)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    const distance = Math.max(15.5, (reach * WIDTH + 2.4) / (half * camera.aspect))
    camera.position.set(0, 3.4, distance)
    // Aimed above the heads: the top third of the canvas stays free for the speech bubble.
    camera.lookAt(0, 1.3, 0)
    camera.updateProjectionMatrix()
  }

  const pose = (t: number, still: boolean): void => {
    for (const [i, actor] of actors.entries()) {
      const { model, home, seat } = actor
      const speaking = state.speaker === seat.id
      const fly = still || start < 0 ? 1 : Math.min(1, Math.max(0, (t - start - i * FLY_STAGGER) / FLY_SECONDS))
      const eased = 1 - (1 - fly) ** 3
      const bob = still ? 0 : Math.sin(t * 1.6 + actor.phase) * 0.07
      model.root.position.set(home.x, home.y + (1 - eased) * 7 + bob + (speaking && !still ? Math.abs(Math.sin(t * 5)) * 0.06 : 0), home.z)
      const look = state.looks[seat.id] ?? 'front'
      const target = (look === 'left' ? -0.6 : look === 'right' ? 0.6 : 0) + seat.x * 0.45
      actor.yaw = still ? target : actor.yaw + (target - actor.yaw) * 0.12
      model.headPivot.rotation.y = actor.yaw
      model.headPivot.rotation.z = still ? 0 : Math.sin(t * 0.9 + actor.phase) * 0.03
      model.body.rotation.y = actor.yaw * 0.35
      actor.talk = still ? (speaking ? 1 : 0) : actor.talk + ((speaking ? 1 : 0) - actor.talk) * 0.2
      model.smile.visible = !speaking
      for (const [b, bar] of model.bars.entries()) {
        bar.visible = speaking
        bar.scale.y = still ? 0.5 + (b % 2) * 0.4 : 0.35 + Math.abs(Math.sin(t * 9 + b * 1.3 + actor.phase)) * 0.9
      }
      const blink = !still && (t * 0.37 + actor.phase) % 3.1 < 0.09
      for (const eye of model.eyes) eye.scale.y = blink ? 0.1 : 1
      model.bulbGlow.material.opacity = 0.35 + actor.talk * (still ? 0.6 : 0.4 + Math.sin(t * 6) * 0.2)
      model.bulbGlow.scale.setScalar(0.9 + actor.talk * 1.1)
      model.flame.material.opacity = still ? 0.7 : 0.6 + Math.sin(t * 11 + actor.phase) * 0.2
      const closing = speaking && state.closing && closeAt >= 0 && (still || t - closeAt < CLOSE_SECONDS)
      for (const arm of model.arms) {
        const wave = speaking && !still ? Math.sin(t * 4 + arm.side) * 0.25 * actor.talk : 0
        const raised = closing && arm.side === 1 ? (still ? 2.2 : 2.2 * Math.min(1, Math.sin(((t - closeAt) / CLOSE_SECONDS) * Math.PI) * 1.6)) : 0
        arm.pivot.rotation.z = arm.side * (0.18 + actor.talk * 0.25 + wave) + arm.side * raised
        arm.pivot.rotation.x = speaking && !still ? -0.5 * actor.talk + Math.sin(t * 3 + arm.side * 2) * 0.2 : 0
      }
    }
  }

  const draw = (now: number): void => {
    const t = now / 1000
    if (start < 0) start = t
    if (closeAt === -2) closeAt = t
    pose(t, isStill())
    renderer.render(scene, camera)
  }

  const loop = (now: number): void => {
    if (disposed) return
    if (isStill()) {
      frame = 0
      draw(now)
      return
    }
    frame = requestAnimationFrame(loop)
    if (!robotFrameDue(last, now, document.hidden)) return
    last = now
    draw(now)
  }
  const wake = (): void => {
    if (disposed) return
    if (isStill()) draw(performance.now())
    else if (!frame) frame = requestAnimationFrame(loop)
  }

  const resize = new ResizeObserver(() => {
    fit()
    if (isStill()) draw(performance.now())
  })
  resize.observe(canvas.parentElement ?? canvas)
  // The motion and performance switches change attributes of <html>: go still or start moving with them.
  const switches = new MutationObserver(wake)
  switches.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion', 'data-perf'] })
  fit()
  wake()

  return {
    update(next) {
      if (next.closing && next.speaker && !(state.closing && state.speaker === next.speaker)) closeAt = -2
      state = next
      wake()
    },
    anchor(id) {
      const actor = actors.find((a) => a.seat.id === id)
      if (!actor) return null
      const point = new THREE.Vector3(actor.home.x, actor.home.y + 2.45, actor.home.z).project(camera)
      return { x: (point.x + 1) / 2, y: (1 - point.y) / 2 }
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      resize.disconnect()
      switches.disconnect()
      for (const actor of actors) actor.model.dispose()
      for (const item of [tableG, tableM, edgeG, edgeM, glowMap]) item.dispose()
      renderer.dispose()
    }
  }
}
