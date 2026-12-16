import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// «Fondo en movimiento» off pauses every animation (023 AC-9.3). An entrance animation that fills backwards starts
// invisible, so paused at its first frame it would hide its content for good: each one must be turned off instead.
const root = join(__dirname, '..', 'src', 'renderer', 'src')
const cssFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return cssFiles(path)
    return name.endsWith('.css') ? [path] : []
  })

/** Selectors whose own rule starts an animation that fills backwards (`both` or `backwards`). */
function entranceSelectors(css: string): string[] {
  const found: string[] = []
  for (const rule of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = rule[1].trim()
    if (selector.startsWith('@') || selector.startsWith('html[') || /^(from|to|\d+%)$/.test(selector)) continue
    if (/animation\s*:[^;]*\b(both|backwards)\b/.test(rule[2]) || /animation-fill-mode\s*:\s*(both|backwards)/.test(rule[2])) found.push(selector)
  }
  return found
}

/** True when the file turns that selector's animation off under the app's reduced-motion setting. */
function offWhenReduced(css: string, selector: string): boolean {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`html\\[data-motion=['"]reduced['"]\\]\\s+${escaped}\\s*\\{[^}]*animation\\s*:\\s*none`).test(css)
}

describe('reduced motion and entrance animations (023 AC-9.3, 042 AC-5.3)', () => {
  it('finds an entrance and sees whether reduced motion turns it off', () => {
    const css = ".a { animation: in 1s both; }\n.b { animation: spin 1s infinite; }\nhtml[data-motion='reduced'] .a { animation: none; }"
    expect(entranceSelectors(`/* note */\n${css}`)).toEqual(['.a'])
    expect(offWhenReduced(css, '.a')).toBe(true)
    expect(offWhenReduced('.a { animation: in 1s both; }', '.a')).toBe(false)
  })

  it('no entrance animation stays frozen invisible when «Fondo en movimiento» is off', () => {
    const missing = cssFiles(root).flatMap((file) => {
      const css = readFileSync(file, 'utf8')
      return entranceSelectors(css)
        .filter((selector) => !offWhenReduced(css, selector))
        .map((selector) => `${file.slice(root.length + 1)}: ${selector}`)
    })
    expect(missing).toEqual([])
  })
})
