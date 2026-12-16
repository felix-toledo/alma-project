---
status: accepted
---

# Alma's robot is drawn with `three` 0.128.0, in the renderer only

Spec 060 (a robot that acts out what Alma is doing) draws a 3D figure on a transparent canvas. The library is `three@0.128.0` with `@types/three@0.128.0`, added by the contributor's commit ca8aed1 and accepted by the owner on 2026-12-16 for 1.0.0.

## Why
- A rigged, lit, animated figure with hats, outfits and holograms is what WebGL libraries are for; hand-written WebGL or CSS 3D would be far more code. Rationale of the choice of version: not documented (the commit pins an old release; inference: it is the one the contributor knew).
- Only `src/renderer/src/robot/` imports it. `shared` holds the pure rules and imports nothing; `main` and `coordinator` never see it, so the layer rules (ADR 0002, `tests/architecture.test.ts`) hold.
- It is pure JavaScript with no network access of its own, so it adds no data path (spec 060 BR-1).

## Consequences
- The renderer bundle grows by three.js (hundreds of KB); if that matters, load the robot lazily.
- An old release gets no security fixes; revisit when bumping.
- An always-on canvas costs GPU; Settings can hide it.
