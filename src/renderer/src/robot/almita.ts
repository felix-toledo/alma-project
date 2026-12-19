import * as THREE from 'three'

/** Almita's model for a crowd: the same shapes as the dock robot (scene.ts), lighter, many per canvas (spec 068). */
export interface AlmitaOptions {
  /** Hue (0-359) of the ears, neck, chest panel and clothes. */
  hue: number
  /** The chair of a meeting: jacket and red bow tie. */
  suit?: boolean
  accessory?: 'none' | 'cap' | 'glasses' | 'scarf' | 'bow' | 'headset'
  glowMap: THREE.Texture
}

export interface Almita {
  root: THREE.Group
  body: THREE.Group
  headPivot: THREE.Group
  eyes: THREE.Group[]
  smile: THREE.Mesh
  bars: THREE.Mesh[]
  arms: { pivot: THREE.Group; side: number }[]
  bulbGlow: THREE.Sprite
  flame: THREE.Sprite
  dispose(): void
}

export const ACCESSORIES = ['none', 'cap', 'glasses', 'scarf', 'bow', 'headset'] as const

export function makeGlowMap(): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.25, 'rgba(255,255,255,.5)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 64, 64)
  }
  return new THREE.CanvasTexture(canvas)
}

export function buildAlmita({ hue, suit = false, accessory = 'none', glowMap }: AlmitaOptions): Almita {
  const owned: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(item: T): T => {
    owned.push(item)
    return item
  }
  const accentColor = new THREE.Color().setHSL(hue / 360, 0.62, 0.52)
  const clothColor = new THREE.Color().setHSL(((hue + 150) % 360) / 360, 0.6, 0.56)
  const white = keep(new THREE.MeshPhysicalMaterial({ color: 0xeef2f7, roughness: 0.3, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.15 }))
  const accent = keep(new THREE.MeshPhysicalMaterial({ color: accentColor, roughness: 0.35, metalness: 0.2, clearcoat: 0.6 }))
  const visorM = keep(new THREE.MeshPhysicalMaterial({ color: 0x0b121b, roughness: 0.12, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 }))
  const eyeM = keep(new THREE.MeshBasicMaterial({ color: 0x5fe8ff, toneMapped: false }))
  const clothM = keep(new THREE.MeshPhysicalMaterial({ color: clothColor, roughness: 0.6, clearcoat: 0.1, side: THREE.DoubleSide }))
  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => new THREE.Mesh(keep(geometry), material)
  const glow = (color: number, size: number, opacity: number): THREE.Sprite => {
    const sprite = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glowMap, color, transparent: true, opacity, depthWrite: false, toneMapped: false })))
    sprite.scale.set(size, size, 1)
    return sprite
  }

  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  const headPivot = new THREE.Group()
  headPivot.position.y = 1.15
  root.add(headPivot)
  const head = new THREE.Group()
  headPivot.add(head)

  const skull = mesh(new THREE.SphereGeometry(1, 36, 26), white)
  skull.scale.set(1.18, 0.98, 1.02)
  head.add(skull)
  const visor = mesh(new THREE.SphereGeometry(1.012, 36, 26, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.27, Math.PI * 0.45), visorM)
  visor.scale.copy(skull.scale)
  head.add(visor)
  const eyes: THREE.Group[] = []
  for (const x of [-0.36, 0.36]) {
    const g = new THREE.Group()
    const eye = mesh(new THREE.SphereGeometry(0.15, 20, 14), eyeM)
    eye.scale.set(1, 1.35, 0.35)
    g.add(eye)
    const shine = mesh(new THREE.SphereGeometry(0.04, 10, 8), keep(new THREE.MeshBasicMaterial({ color: 0xffffff })))
    shine.position.set(0.05, 0.08, 0.05)
    g.add(shine)
    g.add(glow(0x5fe8ff, 0.6, 0.45))
    g.position.set(x, 0.08, 1.0)
    head.add(g)
    eyes.push(g)
  }
  const smile = mesh(new THREE.TorusGeometry(0.17, 0.028, 8, 24, Math.PI), eyeM)
  smile.rotation.z = Math.PI
  smile.position.set(0, -0.22, 1.0)
  head.add(smile)
  const bars: THREE.Mesh[] = []
  const barG = keep(new THREE.BoxGeometry(0.05, 0.2, 0.03))
  for (let i = 0; i < 5; i++) {
    const bar = new THREE.Mesh(barG, eyeM)
    bar.position.set((i - 2) * 0.085, -0.3, 0.99)
    bar.visible = false
    head.add(bar)
    bars.push(bar)
  }
  for (const x of [-0.62, 0.62]) {
    const cheek = mesh(new THREE.SphereGeometry(0.07, 12, 8), keep(new THREE.MeshBasicMaterial({ color: 0xff9bb8, transparent: true, opacity: 0.75, toneMapped: false })))
    cheek.scale.set(1.4, 0.8, 0.3)
    cheek.position.set(x, -0.2, 0.86)
    head.add(cheek)
  }
  for (const s of [-1, 1]) {
    const ear = new THREE.Group()
    const cyl = mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.22, 24), accent)
    cyl.rotation.z = Math.PI / 2
    ear.add(cyl)
    const ring = mesh(new THREE.TorusGeometry(0.17, 0.035, 8, 24), eyeM)
    ring.rotation.y = Math.PI / 2
    ring.position.x = 0.12 * s
    ear.add(ring)
    ear.position.set(1.17 * s, 0, 0)
    head.add(ear)
  }
  const antenna = new THREE.Group()
  antenna.position.y = 0.95
  head.add(antenna)
  const stick = mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.42, 10), accent)
  stick.position.y = 0.2
  antenna.add(stick)
  const bulb = mesh(new THREE.SphereGeometry(0.1, 14, 10), keep(new THREE.MeshBasicMaterial({ color: 0xffd36b })))
  bulb.position.y = 0.46
  antenna.add(bulb)
  const bulbGlow = glow(0xffc84a, 0.9, 0.5)
  bulbGlow.position.y = 0.46
  antenna.add(bulbGlow)

  const torso = mesh(new THREE.SphereGeometry(0.7, 30, 22), white)
  torso.scale.set(1, 1.05, 0.88)
  torso.position.y = -0.25
  body.add(torso)
  const neck = mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.25, 20), accent)
  neck.position.y = 0.42
  body.add(neck)
  const panel = mesh(new THREE.SphereGeometry(0.705, 30, 22, Math.PI * 0.32, Math.PI * 0.36, Math.PI * 0.32, Math.PI * 0.32), accent)
  panel.scale.copy(torso.scale)
  panel.position.copy(torso.position)
  body.add(panel)
  const heartShape = new THREE.Shape()
  heartShape.moveTo(0, -0.12)
  heartShape.bezierCurveTo(-0.16, 0, -0.12, 0.13, 0, 0.06)
  heartShape.bezierCurveTo(0.12, 0.13, 0.16, 0, 0, -0.12)
  const heart = mesh(new THREE.ShapeGeometry(heartShape, 12), keep(new THREE.MeshBasicMaterial({ color: 0xff7a8f })))
  heart.position.set(0, -0.15, 0.64)
  heart.rotation.x = -0.18
  body.add(heart)
  const thruster = mesh(new THREE.CylinderGeometry(0.22, 0.14, 0.16, 20), accent)
  thruster.position.y = -0.98
  body.add(thruster)
  const flame = glow(0x6fe6ff, 1.0, 0.8)
  flame.position.y = -1.12
  body.add(flame)
  const arms: Almita['arms'] = []
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group()
    pivot.position.set(0.78 * side, 0.05, 0)
    const arm = mesh(new THREE.SphereGeometry(0.2, 18, 14), white)
    arm.scale.set(0.85, 1.5, 0.85)
    arm.position.y = -0.25
    pivot.add(arm)
    const hand = mesh(new THREE.SphereGeometry(0.13, 14, 10), accent)
    hand.position.y = -0.55
    pivot.add(hand)
    body.add(pivot)
    arms.push({ pivot, side })
  }

  if (suit) {
    const suitM = keep(new THREE.MeshPhysicalMaterial({ color: 0x1f2a44, roughness: 0.55, clearcoat: 0.2, side: THREE.DoubleSide }))
    const jacket = mesh(new THREE.SphereGeometry(0.73, 30, 22, Math.PI * 0.6, Math.PI * 1.8, Math.PI * 0.18, Math.PI * 0.66), suitM)
    jacket.scale.copy(torso.scale)
    jacket.position.copy(torso.position)
    body.add(jacket)
    const tieM = keep(new THREE.MeshPhysicalMaterial({ color: 0xc8363e, roughness: 0.45 }))
    const bowtie = new THREE.Group()
    for (const s of [-1, 1]) {
      const wing = mesh(new THREE.ConeGeometry(0.1, 0.18, 14), tieM)
      wing.rotation.z = (s * Math.PI) / 2
      wing.position.x = 0.09 * s
      wing.scale.set(1, 1, 0.6)
      bowtie.add(wing)
    }
    bowtie.add(mesh(new THREE.SphereGeometry(0.05, 10, 8), tieM))
    bowtie.position.set(0, 0.16, 0.55)
    bowtie.scale.setScalar(1.3)
    body.add(bowtie)
  }
  if (accessory === 'cap') {
    const cap = mesh(new THREE.SphereGeometry(1.04, 30, 14, 0, Math.PI * 2, 0, Math.PI * 0.36), clothM)
    cap.scale.copy(skull.scale)
    head.add(cap)
    const brim = mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.04, 24, 1, false, -Math.PI / 2, Math.PI), clothM)
    brim.scale.set(1.3, 1, 1.2)
    brim.position.set(0, 0.56, 0.72)
    brim.rotation.x = 0.25
    head.add(brim)
  } else if (accessory === 'glasses') {
    const frameM = keep(new THREE.MeshStandardMaterial({ color: 0x1d2630, roughness: 0.3, metalness: 0.7 }))
    for (const x of [-0.36, 0.36]) {
      const rim = mesh(new THREE.TorusGeometry(0.23, 0.03, 8, 24), frameM)
      rim.position.set(x, 0.08, 1.08)
      head.add(rim)
    }
    const bridge = mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.26, 6), frameM)
    bridge.rotation.z = Math.PI / 2
    bridge.position.set(0, 0.14, 1.1)
    head.add(bridge)
  } else if (accessory === 'scarf') {
    const ring = mesh(new THREE.TorusGeometry(0.3, 0.11, 10, 28), clothM)
    ring.rotation.x = Math.PI / 2
    ring.position.y = 0.42
    body.add(ring)
    const tail = mesh(new THREE.BoxGeometry(0.17, 0.45, 0.08), clothM)
    tail.position.set(0.18, 0.18, 0.38)
    tail.rotation.set(-0.3, 0, 0.18)
    body.add(tail)
  } else if (accessory === 'bow') {
    const bow = new THREE.Group()
    for (const s of [-1, 1]) {
      const loop = mesh(new THREE.ConeGeometry(0.17, 0.34, 16), clothM)
      loop.rotation.z = (s * Math.PI) / 2
      loop.position.x = 0.17 * s
      loop.scale.set(1, 1, 0.55)
      bow.add(loop)
    }
    bow.add(mesh(new THREE.SphereGeometry(0.08, 12, 8), clothM))
    bow.position.set(0.55, 0.8, 0.38)
    bow.rotation.set(0.2, 0.4, -0.5)
    bow.scale.setScalar(1.35)
    head.add(bow)
  } else if (accessory === 'headset') {
    const band = mesh(new THREE.TorusGeometry(1.12, 0.05, 8, 32, Math.PI), clothM)
    band.scale.set(1.08, 0.95, 1)
    head.add(band)
    const boom = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6), clothM)
    boom.position.set(0.95, -0.28, 0.45)
    boom.rotation.set(1.0, 0, 0.55)
    head.add(boom)
    const mic = mesh(new THREE.SphereGeometry(0.08, 10, 8), clothM)
    mic.position.set(0.72, -0.42, 0.78)
    head.add(mic)
  }

  return {
    root,
    body,
    headPivot,
    eyes,
    smile,
    bars,
    arms,
    bulbGlow,
    flame,
    dispose: () => {
      for (const item of owned) item.dispose()
    }
  }
}
