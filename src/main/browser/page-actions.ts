// Spec 037 (ADR 0026): real input events through the debugger, to nodes the manager resolved from a reference.
// Thin on purpose: every rule is in shared/browser and manager.ts; this file is checked by hand against real pages (T71). Helpers run in an isolated world so a page cannot patch what they call.
import type { WebContents } from 'electron'
import type { ControlProbe, PageActions } from './manager'

type Send = <T>(method: string, params?: object) => Promise<T>

const NO_OPTION = 'no-option'
const KEYS: Record<string, { key: string; code: string; vk: number; modifiers?: number }> = {
  Tab: { key: 'Tab', code: 'Tab', vk: 9 },
  'Shift+Tab': { key: 'Tab', code: 'Tab', vk: 9, modifiers: 8 },
  Escape: { key: 'Escape', code: 'Escape', vk: 27 },
  ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 },
  ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 },
  ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  Home: { key: 'Home', code: 'Home', vk: 36 },
  End: { key: 'End', code: 'End', vk: 35 },
  PageUp: { key: 'PageUp', code: 'PageUp', vk: 33 },
  PageDown: { key: 'PageDown', code: 'PageDown', vk: 34 },
  Backspace: { key: 'Backspace', code: 'Backspace', vk: 8 },
  Delete: { key: 'Delete', code: 'Delete', vk: 46 },
  Space: { key: ' ', code: 'Space', vk: 32 }
}

// Fixed function bodies: nothing the model wrote is ever evaluated.
const PROBE_FN = `function () {
  const el = this
  const r = el.getBoundingClientRect()
  const s = getComputedStyle(el)
  const visible = r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
  const top = visible ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null
  const covered = visible && !!top && !(el === top || el.contains(top) || top.contains(el))
  const tag = el.tagName.toLowerCase()
  const form = el.form || el.closest('form')
  let dest = ''
  if (form) { try { dest = new URL(form.action || location.href, location.href).hostname } catch (e) { dest = '' } }
  let h = 5381
  if (form) for (const f of Array.from(form.elements)) { const v = f.type === 'checkbox' || f.type === 'radio' ? String(f.checked) : String(f.value || ''); for (let i = 0; i < v.length; i++) h = ((h * 33) ^ v.charCodeAt(i)) >>> 0 }
  const options = el.options ? Array.from(el.options).slice(0, 200).map((o) => (o.label || o.text).trim()) : undefined
  const name = (el.getAttribute('aria-label') || el.innerText || el.value || el.getAttribute('title') || '').toString().slice(0, 120)
  const buttons = ['button', 'submit', 'reset', 'image']
  const role = el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'select' ? 'combobox' : tag === 'textarea' ? 'textbox' : tag === 'input' ? (buttons.includes(el.type) ? 'button' : el.type === 'checkbox' ? 'checkbox' : el.type === 'radio' ? 'radio' : 'textbox') : tag)
  return { found: true, visible, covered, disabled: !!el.disabled || el.getAttribute('aria-disabled') === 'true', role, name, type: el.type || undefined, autocomplete: el.getAttribute('autocomplete') || undefined, insideForm: !!form, formDestinationHost: dest || undefined, valuesKey: String(h), options }
}`
const FORM_FN = 'function () { return this.form || this.closest("form") }'
const SECRET_FN = `function () {
  const t = (this.type || '').toLowerCase()
  const a = (this.getAttribute('autocomplete') || '').toLowerCase()
  return t === 'password' || a.startsWith('cc-') || a === 'one-time-code' || a.endsWith('-password')
}`
const OPTION_FN = `function (label) {
  const options = Array.from(this.options || [])
  const hit = options.find((o) => o.label === label || o.text.trim() === label)
  if (!hit) return false
  this.value = hit.value
  this.dispatchEvent(new Event('input', { bubbles: true }))
  this.dispatchEvent(new Event('change', { bubbles: true }))
  return true
}`
const FOCUS_EXPR = `(() => {
  const el = document.activeElement
  if (!el || el === document.body) return { insideForm: false, role: '', name: '' }
  const form = el.form || el.closest('form')
  let dest = ''
  if (form) { try { dest = new URL(form.action || location.href, location.href).hostname } catch (e) { dest = '' } }
  return { insideForm: !!form, role: el.getAttribute('role') || el.tagName.toLowerCase(), name: (el.getAttribute('aria-label') || '').slice(0, 120), type: el.type || undefined, formDestinationHost: dest || undefined }
})()`

export function pageActions(contents: WebContents, windowFacts: () => { visible: boolean; minimized: boolean }, send: Send): PageActions & { isSecretField(nodeId: number): Promise<boolean> } {
  const world = async (): Promise<number> => {
    const { frameTree } = await send<{ frameTree: { frame: { id: string } } }>('Page.getFrameTree')
    const { executionContextId } = await send<{ executionContextId: number }>('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'alma' })
    return executionContextId
  }
  const objectOf = async (backendNodeId: number): Promise<string> => {
    const { object } = await send<{ object: { objectId: string } }>('DOM.resolveNode', { backendNodeId, executionContextId: await world() })
    return object.objectId
  }
  const call = async <T>(objectId: string, functionDeclaration: string, args: unknown[] = []): Promise<T> => {
    const { result } = await send<{ result: { value: T } }>('Runtime.callFunctionOn', { objectId, functionDeclaration, arguments: args.map((value) => ({ value })), returnByValue: true })
    return result.value
  }
  const press = async (spec: { key: string; code: string; vk: number; modifiers?: number; text?: string }): Promise<void> => {
    const base = { key: spec.key, code: spec.code, windowsVirtualKeyCode: spec.vk, modifiers: spec.modifiers ?? 0 }
    await send('Input.dispatchKeyEvent', { type: spec.text ? 'keyDown' : 'rawKeyDown', ...base, ...(spec.text ? { text: spec.text } : {}) })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base })
  }
  return {
    async probe(nodeId) {
      try {
        const id = await objectOf(nodeId)
        const facts = await call<Omit<ControlProbe, 'formKey'>>(id, PROBE_FN)
        let formKey = ''
        if (facts.insideForm) {
          const { result } = await send<{ result: { objectId?: string } }>('Runtime.callFunctionOn', { objectId: id, functionDeclaration: FORM_FN })
          if (result.objectId) formKey = String((await send<{ node: { backendNodeId: number } }>('DOM.describeNode', { objectId: result.objectId })).node.backendNodeId)
        }
        return { ...facts, formKey }
      } catch {
        return { found: false, visible: false, covered: false, disabled: false, role: '', name: '', insideForm: false, formKey: '', valuesKey: '' }
      }
    },
    async click(nodeId) {
      await send('DOM.scrollIntoViewIfNeeded', { backendNodeId: nodeId })
      const { model } = await send<{ model: { content: number[] } }>('DOM.getBoxModel', { backendNodeId: nodeId })
      const [x1, y1, , , x3, y3] = model.content
      const x = (x1 + x3) / 2
      const y = (y1 + y3) / 2
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
    },
    focus: async (nodeId) => void (await send('DOM.focus', { backendNodeId: nodeId })),
    selectContent: async () => void (await send('Runtime.evaluate', { expression: 'document.activeElement && document.activeElement.select && document.activeElement.select()' })),
    insertText: async (text) => void (await send('Input.insertText', { text })),
    async key(name) {
      const named = KEYS[name]
      if (named) return press(named)
      // One printable character, from the secret sink.
      const letter = name.length === 1 && /[a-z]/i.test(name)
      return press({ key: name, code: letter ? `Key${name.toUpperCase()}` : '', vk: name.length === 1 ? name.toUpperCase().charCodeAt(0) : 0, text: name })
    },
    async focusInfo() {
      const { result } = await send<{ result: { value: Awaited<ReturnType<PageActions['focusInfo']>> } }>('Runtime.evaluate', { expression: FOCUS_EXPR, returnByValue: true })
      return result.value
    },
    async chooseOption(nodeId, label) {
      if (!(await call<boolean>(await objectOf(nodeId), OPTION_FN, [label]))) throw new Error(NO_OPTION)
    },
    setFiles: async (nodeId, path) => void (await send('DOM.setFileInputFiles', { backendNodeId: nodeId, files: [path] })),
    window: () => {
      const facts = windowFacts()
      return { visible: !contents.isDestroyed() && facts.visible, minimized: facts.minimized }
    },
    async isSecretField(nodeId) {
      try {
        return await call<boolean>(await objectOf(nodeId), SECRET_FN)
      } catch {
        return false
      }
    }
  }
}
