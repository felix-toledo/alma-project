import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'
import { claimsTooMuch } from '../src/shared/ollama/copy-guard'

type Entry = string | Record<string, string>
const own = (dictionary: Record<string, Entry>): Record<string, Entry> =>
  Object.fromEntries(Object.entries(dictionary).filter(([key]) => key.startsWith('settings.ollama.')))
const texts = (entry: Entry): string[] => (typeof entry === 'string' ? [entry] : Object.values(entry))
const placeholders = (entry: Entry): string[] => texts(entry).flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])).sort()

const english = own(en as unknown as Record<string, Entry>)
const spanish = own(es as unknown as Record<string, Entry>)

describe('the texts of the local model server', () => {
  it('AC-6.1 es/en parity and plain wording', () => {
    expect(Object.keys(spanish).sort()).toEqual(Object.keys(english).sort())
    for (const key of Object.keys(english)) {
      expect(placeholders(spanish[key]), key).toEqual(placeholders(english[key]))
      for (const text of [...texts(english[key]), ...texts(spanish[key])]) expect(text.trim(), key).not.toBe('')
    }
    for (const key of ['providers.name.ollama', 'providers.option.ollama', 'agents.modelHint.ollama']) {
      expect((en as Record<string, unknown>)[key], key).toBeTruthy()
      expect((es as Record<string, unknown>)[key], key).toBeTruthy()
    }
  })

  it('AC-6.1 the card, the states, the steps, the errors, the dialog and the notices all have a text', () => {
    const keys = Object.keys(english)
    for (const prefix of ['title', 'experimental', 'about', 'state.', 'button.', 'step.', 'error.', 'dialog.', 'notice.', 'machine.', 'tools.', 'agent.', 'models.', 'pull.', 'uninstall.']) {
      expect(keys.some((key) => key.startsWith(`settings.ollama.${prefix}`)), prefix).toBe(true)
    }
    for (const state of ['not-installed', 'installing', 'stopped', 'starting', 'running', 'error']) expect(keys).toContain(`settings.ollama.state.${state}`)
  })

  it('AC-5.7 the dictionary never promises more than the model call', () => {
    for (const [key, entry] of [...Object.entries(english), ...Object.entries(spanish)]) {
      for (const text of texts(entry)) expect(claimsTooMuch(text), `${key}: ${text}`).toBe(false)
    }
  })

  it('AC-5.7 the guard catches the promises it exists for', () => {
    for (const bad of ['todo queda en tu PC', 'Everything stays on your PC', 'all stays on this PC', 'Nothing leaves your PC', 'no sale nada de tu PC']) {
      expect(claimsTooMuch(bad), bad).toBe(true)
    }
  })

  it('AC-5.7 the first-read sentence names what is not covered', () => {
    for (const [text, words] of [
      [english['settings.ollama.about'], ['web search', 'web pages', 'voice', 'mail', 'Telegram', 'WhatsApp', 'other providers']],
      [spanish['settings.ollama.about'], ['búsqueda web', 'páginas', 'voz', 'correo', 'Telegram', 'WhatsApp', 'otros proveedores']]
    ] as const) {
      for (const word of words) expect(String(text).toLowerCase(), word).toContain(word.toLowerCase())
    }
  })
})
