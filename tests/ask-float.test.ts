import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FLOAT_MAX, floatBox } from '../src/shared/ask-alma'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('compact floating ask-Alma chat (081)', () => {
  it('AC-1.2 BR-3 is a compact window of 380 × 560 at most', () => {
    expect(FLOAT_MAX).toEqual({ width: 380, height: 560 })
    expect(floatBox(1600, 900)).toEqual({ width: 380, height: 560 })
  })

  it('AC-1.4 never goes outside a small section and keeps room for the input', () => {
    expect(floatBox(360, 500)).toEqual({ width: 328, height: 468 })
    expect(floatBox(200, 200)).toEqual({ width: 260, height: 320 })
  })

  it('AC-1.1 AC-1.7 BR-6 Home, Companies and the Vault float the same panel over the section; the Vault has no chat column', () => {
    const app = read('src/renderer/src/App.tsx')
    expect(app.match(/askPanel\('(home|companies|vault)'\)/g)?.sort()).toEqual(["askPanel('companies')", "askPanel('home')", "askPanel('vault')"])
    expect(app).not.toMatch(/<VaultView[^>]*\bchat=\{/s)
    expect(read('src/renderer/src/vault/VaultView.tsx')).not.toMatch(/\{chat\}/)
  })

  it('AC-1.1 the floating window is positioned over the section and never takes a column', () => {
    const css = read('src/renderer/src/ask/ask.css')
    const block = css.slice(css.indexOf('.ask-float {'), css.indexOf('}', css.indexOf('.ask-float {')))
    expect(block).toContain('position: absolute')
    expect(block).not.toMatch(/flex-shrink|border-left/)
  })
})
