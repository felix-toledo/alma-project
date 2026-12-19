import * as THREE from 'three'
import { officeGesture, type RobotCostume, type RobotLook, type RobotMood, robotFrameDue, robotLayout, robotPixelRatio, robotPointer, robotReducedMotion, robotSpeed } from '../../../shared/robot'

export interface RobotScene {
  setState(mood: RobotMood, costume: RobotCostume): void
  setLook(look: RobotLook): void
  dispose(): void
}

type Glow = THREE.Sprite & { material: THREE.SpriteMaterial }

/** Builds Alma's 3D robot on a canvas. The scene owns its animation loop until dispose(). */
export function createRobotScene(canvas: HTMLCanvasElement, look: RobotLook): RobotScene | null {
  let R: THREE.WebGLRenderer
  try {
    R = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  } catch {
    return null
  }
  R.setPixelRatio(robotPixelRatio(window.devicePixelRatio))
  R.shadowMap.enabled = true
  R.shadowMap.type = THREE.PCFSoftShadowMap
  R.outputEncoding = THREE.sRGBEncoding
  R.toneMapping = THREE.ACESFilmicToneMapping
  R.toneMappingExposure = 0.95
  const scene = new THREE.Scene()
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 100)
  cam.position.set(0, 1.1, 9.2)
  cam.lookAt(0, 0.6, 0)

  scene.add(new THREE.HemisphereLight(0xffffff, 0x5b7f96, 0.55))
  const key = new THREE.DirectionalLight(0xfff3e0, 1.25)
  key.position.set(2, 7, 4)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.radius = 6
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 })
  scene.add(key)
  const rim = new THREE.DirectionalLight(0x7fe6ff, 0.9)
  rim.position.set(-4, 3, -4)
  scene.add(rim)
  const fill = new THREE.PointLight(0xffd9a8, 0.5, 20)
  fill.position.set(-3, 1, 4)
  scene.add(fill)

  const white = new THREE.MeshPhysicalMaterial({ color: 0xeef2f7, roughness: 0.3, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.15 })
  const teal = new THREE.MeshPhysicalMaterial({ color: 0x3fb8b0, roughness: 0.35, metalness: 0.2, clearcoat: 0.6 })
  const visorM = new THREE.MeshPhysicalMaterial({ color: 0x0b121b, roughness: 0.12, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 })
  const eyeM = new THREE.MeshBasicMaterial({ color: 0x5fe8ff, toneMapped: false })
  const gold = new THREE.MeshStandardMaterial({ color: 0xf5c451, emissive: 0xf0a92a, emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.6 })
  const wingM = new THREE.MeshPhysicalMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.82, roughness: 0.15, clearcoat: 1, side: THREE.DoubleSide, emissive: 0x9fdcff, emissiveIntensity: 0.25 })
  const clothM = new THREE.MeshPhysicalMaterial({ color: 0xe0566b, roughness: 0.6, clearcoat: 0.1, side: THREE.DoubleSide })
  const frameM = new THREE.MeshStandardMaterial({ color: 0x1d2630, roughness: 0.3, metalness: 0.7 })

  const gc = document.createElement('canvas')
  gc.width = gc.height = 128
  const gx = gc.getContext('2d')
  if (gx) {
    const gr = gx.createRadialGradient(64, 64, 0, 64, 64, 64)
    gr.addColorStop(0, 'rgba(255,255,255,1)')
    gr.addColorStop(0.25, 'rgba(255,255,255,.5)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    gx.fillStyle = gr
    gx.fillRect(0, 0, 128, 128)
  }
  const glowT = new THREE.CanvasTexture(gc)
  const glow = (color: number, size: number, opacity: number): Glow => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color, transparent: true, opacity, depthWrite: false, toneMapped: false })) as Glow
    s.scale.set(size, size, 1)
    return s
  }
  const lights: Glow[] = []

  const bot = new THREE.Group()
  scene.add(bot)
  const body = new THREE.Group()
  bot.add(body)
  const headPivot = new THREE.Group()
  headPivot.position.y = 1.15
  bot.add(headPivot)
  const head = new THREE.Group()
  headPivot.add(head)

  const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), white)
  skull.scale.set(1.18, 0.98, 1.02)
  skull.castShadow = true
  head.add(skull)
  const visor = new THREE.Mesh(new THREE.SphereGeometry(1.012, 64, 48, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.27, Math.PI * 0.45), visorM)
  visor.scale.copy(skull.scale)
  head.add(visor)

  const eyes: { g: THREE.Group; x: number }[] = []
  for (const x of [-0.36, 0.36]) {
    const g = new THREE.Group()
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.15, 32, 24), eyeM)
    e.scale.set(1, 1.35, 0.35)
    g.add(e)
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.04, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }))
    hl.position.set(0.05, 0.08, 0.05)
    g.add(hl)
    const sg = glow(0x5fe8ff, 0.6, 0.45)
    lights.push(sg)
    g.add(sg)
    g.position.set(x, 0.08, 1.0)
    head.add(g)
    eyes.push({ g, x })
  }
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.028, 12, 40, Math.PI), eyeM)
  smile.rotation.z = Math.PI
  smile.position.set(0, -0.22, 1.0)
  head.add(smile)
  const bars: THREE.Mesh[] = []
  const barG = new THREE.BoxGeometry(0.05, 0.2, 0.03)
  for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(barG, eyeM)
    b.position.set((i - 2) * 0.085, -0.3, 0.99)
    b.visible = false
    head.add(b)
    bars.push(b)
  }
  const cheeks: THREE.Mesh[] = []
  for (const x of [-0.62, 0.62]) {
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff9bb8, transparent: true, opacity: 0.75, toneMapped: false }))
    c.scale.set(1.4, 0.8, 0.3)
    c.position.set(x, -0.2, 0.86)
    head.add(c)
    cheeks.push(c)
  }
  const earGlows: Glow[] = []
  for (const s of [-1, 1]) {
    const g = new THREE.Group()
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.22, 40), teal)
    cyl.rotation.z = Math.PI / 2
    cyl.castShadow = true
    g.add(cyl)
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 12, 40), eyeM)
    ring.rotation.y = Math.PI / 2
    ring.position.x = 0.12 * s
    g.add(ring)
    const gl = glow(0x5fe8ff, 0.7, 0.35)
    gl.position.x = 0.14 * s
    g.add(gl)
    lights.push(gl)
    earGlows.push(gl)
    g.position.set(1.17 * s, 0, 0)
    head.add(g)
  }
  const ant = new THREE.Group()
  ant.position.y = 0.95
  head.add(ant)
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.42, 16), teal)
  stick.position.y = 0.2
  ant.add(stick)
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffd36b }))
  bulb.position.y = 0.46
  ant.add(bulb)
  const bulbGlow = glow(0xffc84a, 0.9, 0.7)
  bulbGlow.position.y = 0.46
  ant.add(bulbGlow)
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 16, 80), gold)
  halo.rotation.x = Math.PI / 2.15
  halo.position.y = 1.68
  head.add(halo)
  const haloGlow = glow(0xffcc55, 1.8, 0.3)
  haloGlow.position.y = 1.68
  head.add(haloGlow)
  const dots: THREE.Mesh[] = []
  for (let i = 0; i < 3; i++) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffd36b }))
    d.visible = false
    head.add(d)
    dots.push(d)
  }
  const waves: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>[] = []
  for (let i = 0; i < 3; i++) {
    const w = new THREE.Mesh(new THREE.TorusGeometry(1, 0.015, 8, 80), new THREE.MeshBasicMaterial({ color: 0x5fe8ff, transparent: true, opacity: 0 }))
    w.rotation.y = Math.PI / 2
    head.add(w)
    waves.push(w)
  }

  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.7, 48, 36), white)
  torso.scale.set(1, 1.05, 0.88)
  torso.position.y = -0.25
  torso.castShadow = true
  body.add(torso)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.25, 32), teal)
  neck.position.y = 0.42
  body.add(neck)
  const panel = new THREE.Mesh(new THREE.SphereGeometry(0.705, 48, 36, Math.PI * 0.32, Math.PI * 0.36, Math.PI * 0.32, Math.PI * 0.32), teal)
  panel.scale.copy(torso.scale)
  panel.position.copy(torso.position)
  body.add(panel)
  const hs = new THREE.Shape()
  hs.moveTo(0, -0.12)
  hs.bezierCurveTo(-0.16, 0, -0.12, 0.13, 0, 0.06)
  hs.bezierCurveTo(0.12, 0.13, 0.16, 0, 0, -0.12)
  const heart = new THREE.Mesh(new THREE.ShapeGeometry(hs, 24), new THREE.MeshBasicMaterial({ color: 0xff7a8f }))
  heart.position.set(0, -0.15, 0.64)
  heart.rotation.x = -0.18
  body.add(heart)
  const heartGlow = glow(0xff6f8a, 0.7, 0.5)
  heartGlow.position.set(0, -0.15, 0.67)
  body.add(heartGlow)
  const thr = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.16, 32), teal)
  thr.position.y = -0.98
  body.add(thr)
  const flame = glow(0x6fe6ff, 1.0, 0.8)
  flame.position.y = -1.12
  body.add(flame)
  lights.push(flame)
  const arms: { p: THREE.Group; s: number }[] = []
  for (const s of [-1, 1]) {
    const p = new THREE.Group()
    p.position.set(0.78 * s, 0.05, 0)
    const a = new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 24), white)
    a.scale.set(0.85, 1.5, 0.85)
    a.position.y = -0.25
    a.castShadow = true
    p.add(a)
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.13, 24, 16), teal)
    h.position.y = -0.55
    p.add(h)
    body.add(p)
    arms.push({ p, s })
  }
  const ws = new THREE.Shape()
  ws.moveTo(0, 0)
  ws.bezierCurveTo(0.3, 0.5, 0.9, 0.75, 1.25, 0.6)
  ws.bezierCurveTo(1.05, 0.4, 1.1, 0.25, 0.95, 0.15)
  ws.bezierCurveTo(1.0, 0.0, 0.85, -0.12, 0.7, -0.1)
  ws.bezierCurveTo(0.6, -0.25, 0.35, -0.25, 0, 0)
  const wingGeo = new THREE.ShapeGeometry(ws, 32)
  const wings: { p: THREE.Group; s: number }[] = []
  for (const s of [-1, 1]) {
    const p = new THREE.Group()
    p.position.set(0.3 * s, 0.15, -0.5)
    p.scale.setScalar(1.35)
    const m = new THREE.Mesh(wingGeo, wingM)
    m.scale.set(s, 1, 1)
    p.add(m)
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(wingGeo), new THREE.LineBasicMaterial({ color: 0xf5c451, transparent: true, opacity: 0.7 }))
    e.scale.set(s, 1, 1)
    p.add(e)
    body.add(p)
    wings.push({ p, s })
  }

  // Clothes and hats.
  const hats: Record<string, THREE.Group> = {}
  {
    const g = new THREE.Group()
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1.04, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.36), clothM)
    cap.scale.copy(skull.scale)
    g.add(cap)
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.04, 40, 1, false, -Math.PI / 2, Math.PI), clothM)
    brim.scale.set(1.3, 1, 1.2)
    brim.position.set(0, 0.56, 0.72)
    brim.rotation.x = 0.25
    g.add(brim)
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), teal)
    btn.position.y = 1.0
    g.add(btn)
    hats.cap = g
  }
  {
    const g = new THREE.Group()
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.75, 48), clothM)
    top.position.y = 1.28
    g.add(top)
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.05, 48), clothM)
    brim.position.y = 0.92
    g.add(brim)
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.505, 0.505, 0.13, 48), teal)
    band.position.y = 1.0
    g.add(band)
    g.rotation.z = -0.08
    hats.tophat = g
  }
  {
    const g = new THREE.Group()
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.22, 48, 1, true), gold)
    ring.position.y = 1.02
    g.add(ring)
    const jewel = new THREE.MeshBasicMaterial({ color: 0xff6f8a, toneMapped: false })
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.26, 16), gold)
      c.position.set(Math.sin(a) * 0.43, 1.24, Math.cos(a) * 0.43)
      g.add(c)
      const j = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), jewel)
      j.position.set(Math.sin(a) * 0.47, 1.03, Math.cos(a) * 0.47)
      g.add(j)
    }
    hats.crown = g
  }
  {
    const g = new THREE.Group()
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.34, 24), clothM)
      c.rotation.z = (s * Math.PI) / 2
      c.position.x = 0.17 * s
      c.scale.set(1, 1, 0.55)
      g.add(c)
    }
    g.add(new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), clothM))
    g.position.set(0.55, 0.8, 0.38)
    g.rotation.set(0.2, 0.4, -0.5)
    g.scale.setScalar(1.35)
    hats.bow = g
  }
  for (const g of Object.values(hats)) {
    g.visible = false
    head.add(g)
  }
  const scarf = new THREE.Group()
  {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.11, 16, 48), clothM)
    r.rotation.x = Math.PI / 2
    r.position.y = 0.42
    scarf.add(r)
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.45, 0.08), clothM)
    tail.position.set(0.18, 0.18, 0.38)
    tail.rotation.set(-0.3, 0, 0.18)
    scarf.add(tail)
  }
  body.add(scarf)
  const bowtie = new THREE.Group()
  // Its own material: the person's cloth colour normally, red over the office outfit so it stands out on the chest.
  const bowM = clothM.clone()
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.18, 20), bowM)
    c.rotation.z = (s * Math.PI) / 2
    c.position.x = 0.09 * s
    c.scale.set(1, 1, 0.6)
    bowtie.add(c)
  }
  bowtie.add(new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), bowM))
  bowtie.position.set(0, 0.3, 0.44)
  body.add(bowtie)
  const vest = new THREE.Mesh(new THREE.SphereGeometry(0.725, 48, 36, Math.PI * 0.62, Math.PI * 1.76, Math.PI * 0.2, Math.PI * 0.62), clothM)
  vest.scale.copy(torso.scale)
  vest.position.copy(torso.position)
  body.add(vest)
  const glasses = new THREE.Group()
  for (const x of [-0.36, 0.36]) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.03, 12, 40), frameM)
    r.position.set(x, 0.08, 0)
    glasses.add(r)
  }
  {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 8), frameM)
    b.rotation.z = Math.PI / 2
    b.position.set(0, 0.14, 0.02)
    glasses.add(b)
  }
  glasses.position.z = 1.08
  head.add(glasses)

  // Outfits for the work at hand: hard hat for the house, suit for a company.
  const holoM = new THREE.LineBasicMaterial({ color: 0x7fe9ff, transparent: true, opacity: 0.85, toneMapped: false })
  const holoFill = new THREE.MeshBasicMaterial({ color: 0x5fe8ff, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
  const helmet = new THREE.Group()
  {
    const hatM = new THREE.MeshPhysicalMaterial({ color: 0xf2b632, roughness: 0.35, clearcoat: 0.8 })
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.06, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.4), hatM)
    dome.scale.copy(skull.scale)
    helmet.add(dome)
    const ridge = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.06, 12, 48, Math.PI), hatM)
    ridge.rotation.y = Math.PI / 2
    ridge.position.y = 0.42
    helmet.add(ridge)
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.32, 0.05, 48), hatM)
    brim.scale.set(1.04, 1, 0.98)
    brim.position.y = 0.42
    helmet.add(brim)
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 24), new THREE.MeshBasicMaterial({ color: 0xfff2b0, toneMapped: false }))
    lamp.rotation.x = Math.PI / 2
    lamp.position.set(0, 0.72, 0.86)
    helmet.add(lamp)
    const beam = glow(0xfff2b0, 0.9, 0.8)
    beam.position.set(0, 0.72, 0.95)
    helmet.add(beam)
  }
  helmet.visible = false
  head.add(helmet)
  const house = new THREE.Group()
  const bulbOn = new THREE.MeshBasicMaterial({ color: 0xffd36b, toneMapped: false })
  const houseBulbGlow = glow(0xffd36b, 0.8, 0.8)
  {
    const walls = new THREE.BoxGeometry(0.7, 0.5, 0.55)
    house.add(new THREE.LineSegments(new THREE.EdgesGeometry(walls), holoM))
    const wallFill = new THREE.Mesh(walls, holoFill)
    house.add(wallFill)
    const roof = new THREE.ConeGeometry(0.55, 0.38, 4)
    const r = new THREE.LineSegments(new THREE.EdgesGeometry(roof), holoM)
    r.position.y = 0.44
    r.rotation.y = Math.PI / 4
    house.add(r)
    const door = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(0.16, 0.26)), holoM)
    door.position.set(0, -0.12, 0.28)
    house.add(door)
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), bulbOn)
    b.position.y = 0.05
    house.add(b)
    houseBulbGlow.position.y = 0.05
    house.add(houseBulbGlow)
  }
  house.position.set(1.75, 0.7, 0.2)
  house.visible = false
  bot.add(house)
  const suit = new THREE.Group()
  {
    const suitM = new THREE.MeshPhysicalMaterial({ color: 0x1f2a44, roughness: 0.55, clearcoat: 0.2, side: THREE.DoubleSide })
    const tieM = new THREE.MeshPhysicalMaterial({ color: 0xc8363e, roughness: 0.45 })
    const jacket = new THREE.Mesh(new THREE.SphereGeometry(0.73, 48, 36, Math.PI * 0.6, Math.PI * 1.8, Math.PI * 0.18, Math.PI * 0.66), suitM)
    jacket.scale.copy(torso.scale)
    jacket.position.copy(torso.position)
    suit.add(jacket)
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.18, 20), tieM)
      c.rotation.z = (s * Math.PI) / 2
      c.position.set(0.09 * s, 0.3, 0.44)
      c.scale.set(1, 1, 0.6)
      suit.add(c)
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), tieM)
    knot.position.set(0, 0.3, 0.45)
    suit.add(knot)
    const case_ = new THREE.Group()
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.12), new THREE.MeshPhysicalMaterial({ color: 0x5a3a22, roughness: 0.5, clearcoat: 0.4 }))
    case_.add(bag)
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.02, 8, 20, Math.PI), frameM)
    handle.position.y = 0.15
    case_.add(handle)
    case_.position.set(0, -0.8, 0)
    arms[0].p.add(case_)
    suit.userData.briefcase = case_
  }
  suit.visible = false
  body.add(suit)
  const org = new THREE.Group()
  const orgBoxes: THREE.Group[] = []
  {
    const box = (x: number, y: number): THREE.Group => {
      const g = new THREE.Group()
      const geo = new THREE.PlaneGeometry(0.42, 0.24)
      g.add(new THREE.Mesh(geo, holoFill))
      g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), holoM))
      g.position.set(x, y, 0)
      org.add(g)
      orgBoxes.push(g)
      return g
    }
    box(0, 0.55)
    box(-0.32, 0.05)
    box(0.32, 0.05)
    box(-0.32, -0.45)
    box(0.32, -0.45)
    const pts = [0, 0.43, 0, 0, 0.3, 0, -0.32, 0.3, 0, 0.32, 0.3, 0, -0.32, 0.3, 0, -0.32, 0.17, 0, 0.32, 0.3, 0, 0.32, 0.17, 0, -0.32, -0.07, 0, -0.32, -0.33, 0, 0.32, -0.07, 0, 0.32, -0.33, 0]
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    org.add(new THREE.LineSegments(lg, holoM))
  }
  org.position.set(1.75, 0.6, 0.2)
  org.visible = false
  bot.add(org)
  // Writing: a holographic screen the robot types on.
  const pad2 = new THREE.Group()
  const lines: THREE.Mesh[] = []
  {
    const geo = new THREE.PlaneGeometry(1.25, 0.72)
    pad2.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x5fe8ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })))
    pad2.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), holoM))
    const lineM = new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0.9, toneMapped: false })
    for (let i = 0; i < 4; i++) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.06), lineM)
      l.geometry.translate(0.5, 0, 0)
      l.position.set(-0.5, 0.22 - i * 0.15, 0.01)
      pad2.add(l)
      lines.push(l)
    }
  }
  pad2.position.set(0, -0.3, 1.3)
  pad2.rotation.x = -0.55
  pad2.visible = false
  body.add(pad2)

  const ground = new THREE.Mesh(new THREE.CircleGeometry(3, 48), new THREE.ShadowMaterial({ opacity: 0.18 }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -1.75
  ground.receiveShadow = true
  scene.add(ground)
  const pad = glow(0x5fe8ff, 1.4, 0.3)
  pad.position.y = -1.7
  scene.add(pad)
  lights.push(pad)

  const sparks: { s: Glow; ph: number; sp: number; y: number }[] = []
  for (let i = 0; i < 18; i++) {
    const s = glow(i % 3 ? 0xffd36b : 0x9fefff, 0.12 + Math.random() * 0.12, 0.9)
    s.position.set((Math.random() - 0.5) * 5, Math.random() * 4 - 1.2, (Math.random() - 0.5) * 3 - 0.5)
    scene.add(s)
    sparks.push({ s, ph: Math.random() * 6.28, sp: 0.4 + Math.random() * 0.8, y: s.position.y })
  }

  let mood: RobotMood = 'idle'
  let costume: RobotCostume = 'none'
  // When the office outfit went on, for the bow-tie gesture (AC-5.3).
  let officeAt = Number.NEGATIVE_INFINITY
  let userLook = look
  let haloY = 1.68
  let happyT = 0
  const srgb = (hex: string): THREE.Color => new THREE.Color(hex).convertSRGBToLinear()
  function setLook(l: RobotLook): void {
    userLook = l
    white.color.copy(srgb(l.body))
    teal.color.copy(srgb(l.accent))
    eyeM.color.set(l.light)
    for (const s of lights) s.material.color.set(l.light)
    for (const w of waves) w.material.color.set(l.light)
    gold.color.copy(srgb(l.halo))
    gold.emissive.copy(srgb(l.halo)).multiplyScalar(0.6)
    haloGlow.material.color.set(l.halo)
    clothM.color.copy(srgb(l.cloth))
    for (const [k, g] of Object.entries(hats)) g.visible = l.hat === k
    scarf.visible = l.neck === 'scarf'
    bowtie.visible = l.neck === 'bowtie'
    vest.visible = l.jacket
    glasses.visible = l.glasses
    halo.visible = haloGlow.visible = l.showHalo
    for (const w of wings) w.p.visible = l.wings
    for (const c of cheeks) c.visible = l.cheeks
    heart.visible = heartGlow.visible = l.heart
    const layout = robotLayout(l)
    ant.visible = layout.antenna
    haloY = layout.haloY
    dress()
  }
  /** The work outfit goes over the user's look and comes off without touching it. */
  function dress(): void {
    const c = userLook.costumes ? costume : 'none'
    helmet.visible = house.visible = c === 'home'
    suit.visible = org.visible = c === 'company'
    const briefcase = suit.userData.briefcase as THREE.Group
    briefcase.visible = c === 'company' || c === 'office'
    if (c === 'home') {
      for (const g of Object.values(hats)) g.visible = false
      ant.visible = false
      haloY = 2.0
    }
    if (c === 'company') {
      vest.visible = false
      bowtie.visible = false
      scarf.visible = false
    }
    // Spec 060 US-5: in Companies, the bow tie and the briefcase over the person's own look.
    if (c === 'office') {
      bowtie.visible = true
      scarf.visible = false
    }
    // Under the head the tie hides from the camera, so the office one sits lower on the chest and larger.
    bowtie.position.set(0, c === 'office' ? 0.16 : 0.3, c === 'office' ? 0.55 : 0.44)
    bowtie.scale.setScalar(c === 'office' ? 1.3 : 1)
    if (c === 'office') bowM.color.setHex(0xc8363e)
    else bowM.color.copy(clothM.color)
  }
  setLook(look)

  // Pointer: the head follows it; dragging the robot's body spins it. The canvas never takes clicks
  // (pointer-events: none): a ray tells whether the pointer is on the robot, and a control under it always wins.
  const CONTROL = 'button, a, input, select, textarea, label, summary, [role="switch"], [role="slider"], [role="tab"], [role="option"], [contenteditable="true"]'
  const ray = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  // The ray also hits hidden parts (a hat that is off), so a hit counts only if the part and its parents are shown.
  const shown = (o: THREE.Object3D | null): boolean => {
    for (let n = o; n; n = n.parent) if (!n.visible) return false
    return true
  }
  const overRobot = (e: PointerEvent): boolean => {
    const r = canvas.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom || !canvas.isConnected) return false
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, cam)
    return ray.intersectObject(bot, true).some((h) => h.object.type === 'Mesh' && shown(h.object))
  }
  const overControl = (e: PointerEvent): boolean => e.target instanceof Element && e.target.closest(CONTROL) !== null
  let tx = 0
  let ty = 0
  let drag: number | null = null
  let spinY = 0
  let spinV = 0
  const onMove = (e: PointerEvent): void => {
    const r = canvas.getBoundingClientRect()
    tx = Math.max(-1.5, Math.min(1.5, ((e.clientX - r.left) / r.width - 0.5) * 2))
    ty = Math.max(-1.5, Math.min(1.5, ((e.clientY - r.top) / r.height - 0.42) * 2))
    if (drag !== null) {
      spinV = (e.clientX - drag) * 0.01
      spinY += spinV
      drag = e.clientX
      return
    }
    const at = robotPointer({ overRobot: overRobot(e), overControl: overControl(e) })
    canvas.classList.toggle('is-see-through', at.seeThrough)
  }
  const onDown = (e: PointerEvent): void => {
    if (e.button === 0 && robotPointer({ overRobot: overRobot(e), overControl: overControl(e) }).grab) drag = e.clientX
  }
  const onUp = (): void => {
    drag = null
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerdown', onDown)
  window.addEventListener('pointerup', onUp)

  const resize = (): void => {
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (!w || !h) return
    R.setSize(w, h, false)
    cam.aspect = w / h
    cam.fov = w / h < 0.8 ? 44 : 32
    cam.updateProjectionMatrix()
  }
  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  resize()

  const reduce = robotReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches, document.documentElement.dataset.motion)
  const lerp = (a: number, b: number, k: number): number => a + (b - a) * k
  let blinkT = 1.5
  let blinkK = 0
  let last = performance.now()
  let t = 0
  let raf = 0
  const draw = (now: number): void => {
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    t += dt * robotSpeed(reduce)
    const talking = mood === 'speaking'
    const thinking = mood === 'thinking'
    const listening = mood === 'listening'
    const writing = mood === 'writing'
    const working = mood === 'working'
    const happy = mood === 'happy'
    const busyHead = house.visible || org.visible
    if (happy) happyT += dt
    else happyT = 0
    bot.position.y = Math.sin(t * 1.6) * 0.12 + (happy ? Math.abs(Math.sin(happyT * 7)) * 0.35 * Math.max(0, 1 - happyT / 2.5) : 0)
    body.rotation.z = Math.sin(t * 1.1) * 0.03
    if (drag === null) {
      spinV *= 0.92
      spinY += spinV
      spinY *= 0.97
    }
    bot.rotation.y = spinY
    let hx = tx * 0.5
    let hy = ty * 0.25
    let tilt = Math.sin(t * 0.9) * 0.04
    if (thinking) {
      hx = 0.35
      hy = -0.3
      tilt = 0.12
    }
    if (listening) tilt = 0.22 + Math.sin(t * 2) * 0.03
    if (talking) {
      hy = Math.sin(t * 7) * 0.05
      tilt = Math.sin(t * 2.3) * 0.06
    }
    if (writing) {
      hx = Math.sin(t * 1.3) * 0.12
      hy = 0.32
      tilt = 0
    }
    if (working && busyHead) {
      hx = 0.55
      hy = 0.05
      tilt = -0.08
    }
    headPivot.rotation.y = lerp(headPivot.rotation.y, hx, 0.08)
    headPivot.rotation.x = lerp(headPivot.rotation.x, hy, 0.08)
    headPivot.rotation.z = lerp(headPivot.rotation.z, tilt, 0.06)
    blinkT -= dt
    if (blinkT < 0) {
      blinkK = 1
      blinkT = 2 + Math.random() * 3.5
    }
    blinkK = Math.max(0, blinkK - dt * 7)
    const open = 1 - Math.sin(Math.min(1, blinkK) * Math.PI) * 0.92
    const ex = thinking ? 0.07 : writing ? 0 : tx * 0.06
    const ey = thinking ? 0.09 : writing ? -0.07 : -ty * 0.05
    for (const { g, x } of eyes) {
      const big = listening ? 1.18 : 1
      g.scale.set(big, (thinking ? 0.55 : happy ? 0.35 : big) * open, 1)
      g.position.x = lerp(g.position.x, x + ex, 0.15)
      g.position.y = lerp(g.position.y, 0.08 + ey, 0.15)
    }
    smile.visible = !talking
    smile.scale.setScalar(lerp(smile.scale.x, thinking ? 0.55 : 1, 0.1))
    bars.forEach((b, i) => {
      b.visible = talking
      if (talking) b.scale.y = lerp(b.scale.y, 0.25 + Math.abs(Math.sin(t * (9 + i * 2.3) + i)) * 0.9, 0.35)
    })
    arms.forEach(({ p, s }, i) => {
      let r = 0.15 * s + Math.sin(t * 1.6 + i) * 0.05 * s
      if (talking && s > 0) r = 1.1 + Math.sin(t * 5) * 0.35
      if (listening && s < 0) r = -0.5
      if (happy) r = 2.4 * s
      if (working && busyHead && s > 0) r = 1.3 + Math.sin(t * 3) * 0.15
      let x = writing ? -1.1 + Math.sin(t * 18 + i * 3) * 0.12 : 0
      // The right hand goes up to the bow tie and gives it a small tug.
      const tug = s > 0 ? officeGesture(now - officeAt, reduce) : 0
      // The shoulder and the forward swing lead, so the hand rises in front of the body rather than through it.
      const lead = Math.min(1, tug * 1.6)
      p.position.set(0.78 * s - 0.25 * lead, 0.05 + 0.1 * lead, 0.35 * lead)
      if (tug > 0) {
        r = lerp(r, -2.11, tug)
        x = lerp(x, 1.53 + Math.sin(now / 45) * 0.08, lead)
      }
      p.rotation.z = lerp(p.rotation.z, r, tug > 0 ? 0.3 : 0.1)
      p.rotation.x = lerp(p.rotation.x, x, 0.2)
    })
    const flap = thinking ? 9 : talking ? 6 : 3.2
    for (const { p, s } of wings) {
      p.rotation.y = (0.5 + Math.sin(t * flap) * 0.35) * s
      p.rotation.z = 0.15 * s
    }
    ant.rotation.z = Math.sin(t * 2.2) * 0.12
    bulbGlow.material.opacity = 0.5 + Math.sin(t * (thinking ? 8 : 2)) * 0.3
    halo.position.y = haloY + Math.sin(t * 2) * 0.05
    halo.rotation.z += dt * (thinking ? 2.5 : 0.5)
    haloGlow.position.y = halo.position.y
    haloGlow.material.opacity = listening ? 0.45 : 0.25
    const beat = Math.max(0, Math.sin(t * (talking ? 5 : 3))) ** 6
    heart.scale.setScalar(1 + beat * 0.25)
    heartGlow.material.opacity = 0.3 + beat * 0.5
    flame.scale.setScalar(0.9 + Math.sin(t * 20) * 0.08)
    dots.forEach((d, i) => {
      d.visible = thinking
      if (!thinking) return
      const a = t * 3 + i * 2.09
      d.position.set(Math.cos(a) * 0.55, 1.25 + Math.sin(t * 4 + i) * 0.05, Math.sin(a) * 0.55)
      d.scale.setScalar(0.7 + 0.3 * Math.sin(t * 6 + i))
    })
    waves.forEach((w, i) => {
      if (!listening) {
        w.material.opacity = 0
        return
      }
      const k = (t * 0.8 + i / 3) % 1
      w.scale.setScalar(1.2 + k * 0.9)
      w.material.opacity = (1 - k) * 0.6
    })
    for (const gl of earGlows) gl.material.opacity = listening ? 0.6 + Math.sin(t * 8) * 0.4 : 0.35
    for (const { s, ph, sp, y } of sparks) {
      s.material.opacity = 0.2 + 0.7 * Math.max(0, Math.sin(t * sp * 2 + ph))
      s.position.y = y + Math.sin(t * sp + ph) * 0.15
    }
    pad.material.opacity = 0.18 + Math.sin(t * 1.6) * 0.06
    pad2.visible = writing
    if (writing) lines.forEach((l, i) => {
      const k = (t * 0.9 - i * 0.25) % 1.6
      l.scale.x = Math.max(0.02, Math.min(1, k < 0 ? 0.02 : k * (i === 3 ? 0.6 : 1)))
    })
    if (house.visible) {
      house.rotation.y += dt * (working ? 1.6 : 0.5)
      house.position.y = 0.7 + Math.sin(t * 2) * 0.08
      const on = working ? Math.sin(t * 9) > 0 : true
      bulbOn.color.set(on ? 0xffd36b : 0x3a3320)
      houseBulbGlow.material.opacity = on ? 0.8 : 0.05
    }
    if (org.visible) {
      org.position.y = 0.6 + Math.sin(t * 2) * 0.06
      org.rotation.y = Math.sin(t * 0.7) * 0.35
      orgBoxes.forEach((b, i) => {
        const k = working ? Math.min(1, Math.max(0, ((t * 0.9) % 3) * 2 - i * 0.45)) : 1
        b.scale.setScalar(0.001 + k)
      })
    }
    R.render(scene, cam)
  }
  // At most 30 frames per second and nothing while the window is hidden: an endless 60 fps loop kept the CPU at 100 % at rest (060 US-4).
  const frame = (now: number): void => {
    if (isHidden()) {
      raf = 0
      return
    }
    raf = requestAnimationFrame(frame)
    if (robotFrameDue(last, now, false)) draw(now)
  }
  // Hidden when the page says so or when main reports the window hidden or minimized (the page cannot always tell).
  let windowHidden = false
  const isHidden = (): boolean => document.hidden || windowHidden
  const onVisibility = (): void => {
    if (isHidden()) {
      cancelAnimationFrame(raf)
      raf = 0
    } else if (!raf) {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
  }
  document.addEventListener('visibilitychange', onVisibility)
  const offShown = window.desktop?.onWindowShown((value) => {
    windowHidden = !value
    onVisibility()
  })
  raf = requestAnimationFrame(frame)

  return {
    setState(m, c) {
      mood = m
      if (c !== costume) {
        if (c === 'office') officeAt = performance.now()
        costume = c
        setLook(userLook)
      }
    },
    setLook,
    dispose() {
      cancelAnimationFrame(raf)
      document.removeEventListener('visibilitychange', onVisibility)
      offShown?.()
      ro.disconnect()
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) o.geometry.dispose()
      })
      glowT.dispose()
      R.dispose()
    }
  }
}
