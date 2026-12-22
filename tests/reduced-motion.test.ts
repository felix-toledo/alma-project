import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const renderer = join(__dirname, '..', 'src', 'renderer', 'src')

const cssFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return cssFiles(path)
    return name.endsWith('.css') ? [path] : []
  })

const block = (css: string, selector: string): string => {
  const at = css.indexOf(`${selector} {`)
  return at < 0 ? '' : css.slice(at, css.indexOf('}', at))
}

const seconds = (value: string): number[] => [...value.matchAll(/(-?\d*\.?\d+)(ms|s)\b/g)].map((m) => Number(m[1]) / (m[2] === 'ms' ? 1000 : 1))

/** The longest a single run of any animation lasts: duration plus delay of each `animation` declaration. */
const longestAnimation = (css: string): number =>
  Math.max(0, ...[...css.matchAll(/animation(?:-duration|-delay)?\s*:\s*([^;}]+)/g)].map((m) => seconds(m[1]).reduce((sum, s) => sum + Math.max(0, s), 0)))

/** How far back the reduced-motion rule starts every animation, in seconds (0 when it does not). */
const reducedRewind = (base: string): number => {
  const rule = block(base, "html[data-motion='reduced'] *::after")
  const delay = /animation-delay\s*:\s*([^;!]+)/.exec(rule)?.[1] ?? '0s'
  return Math.max(0, ...seconds(delay).map((s) => -s))
}

describe('«Fondo en movimiento» off (spec 023 AC-9.3, amended 2026-12-19)', () => {
  it('AC-9.3 loops stay paused and every one-shot animation shows its end state, never its first frame', () => {
    const base = readFileSync(join(renderer, 'umbra', 'base.css'), 'utf8')
    const rule = block(base, "html[data-motion='reduced'] *::after")
    expect(rule).toMatch(/animation-play-state\s*:\s*paused/)
    const all = cssFiles(renderer)
      .map((file) => readFileSync(file, 'utf8'))
      .join('\n')
    expect(reducedRewind(base)).toBeGreaterThan(longestAnimation(all))
  })

  it('AC-9.3 the scan reads durations and delays, and a rule with no rewind gives 0', () => {
    expect(longestAnimation('.a { animation: in 0.32s var(--ease); } .b { animation: drift 90s linear infinite; } .c { animation: x 200ms ease 1s; }')).toBe(90)
    expect(reducedRewind("html[data-motion='reduced'] *::after {\n  animation-play-state: paused !important;\n}")).toBe(0)
    expect(reducedRewind("html[data-motion='reduced'] *::after {\n  animation-delay: -3600s !important;\n}")).toBe(3600)
  })
})

describe('the reminder stack (spec 023 AC-2.5, amended 2026-12-19)', () => {
  it('AC-2.5 is never taller than the window and only its toasts take clicks and the wheel', () => {
    const css = readFileSync(join(renderer, 'vault', 'vault.css'), 'utf8')
    const stack = block(css, '.reminder-stack')
    expect(stack).toMatch(/max-height\s*:\s*calc\(100d?vh\s*-/)
    expect(stack).toMatch(/overflow-y\s*:\s*auto/)
    expect(stack).toMatch(/pointer-events\s*:\s*none/)
    expect(block(css, '.reminder-toast')).toMatch(/pointer-events\s*:\s*auto/)
  })
})
