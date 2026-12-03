import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const umbra = join(__dirname, '..', 'src', 'renderer', 'src', 'umbra')
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\()/i

const block = (css: string, opener: RegExp): string => new RegExp(String.raw`${opener.source}\s*\{([^}]*)\}`).exec(css)?.[1] ?? ''
const declared = (body: string): Map<string, string> => new Map([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))

/** Color tokens of the dark block that the light block does not restate (spec 041 AC-5.11). */
const missingLight = (css: string): string[] => {
  const dark = declared(block(css, /:root(?!\[)/))
  const light = declared(block(css, /:root\[data-theme='light'\]/))
  return [...dark].filter(([name, value]) => COLOR.test(value) && !light.has(name)).map(([name]) => name)
}

/** A color written inside a component instead of coming from a token. */
const looseColors = (source: string): string[] => source.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(/g) ?? []

describe('the light theme of the Umbra tokens (spec 041 AC-5.11)', () => {
  it('AC-5.11 every Umbra color token has a light value and no component uses a loose hex', () => {
    const tokens = readFileSync(join(umbra, 'tokens.css'), 'utf8')
    expect(missingLight(tokens)).toEqual([])
    for (const file of readdirSync(umbra).filter((name) => name.endsWith('.tsx'))) expect(looseColors(readFileSync(join(umbra, file), 'utf8')), file).toEqual([])
  })

  it('AC-5.11 the scan sees a token with no light value and a loose color', () => {
    const css = ":root { --a: #fff; --b: rgb(0 0 0 / 0.5); --size: 4px; }\n:root[data-theme='light'] { --a: #000; }"
    expect(missingLight(css)).toEqual(['--b'])
    expect(looseColors('<div style={{ color: "#fff", background: "rgb(0 0 0)" }} />')).toEqual(['#fff', 'rgb('])
    expect(looseColors('<div className="x" />')).toEqual([])
  })
})
