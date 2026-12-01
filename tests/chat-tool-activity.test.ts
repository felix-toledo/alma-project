import { describe, expect, it } from 'vitest'
import { acceptChatPatch, awaitsApproval, draftToolsView, hasPersonOutput, planToolSlots, sanitizeChatSettings, type ToolBlockView, toolVisibility } from '../src/shared/chat/toolActivity'
import { knowledgeNotePath } from '../src/shared/cards'
import { translate } from '../src/shared/i18n/messages'
import type { ToolStatus } from '../src/shared/types'
import { defaultSettings } from '../src/shared/defaults'

describe('chat settings (spec 040)', () => {
  it('AC-1.1 (040) defaults are on', () => {
    expect(defaultSettings().chat).toEqual({ showToolActivity: true })
    expect(sanitizeChatSettings(undefined)).toEqual({ showToolActivity: true })
    expect(sanitizeChatSettings({})).toEqual({ showToolActivity: true })
  })

  it('AC-1.3 (040) a value that is not a boolean is on', () => {
    for (const bad of ['false', 0, null, [], {}, undefined]) {
      expect(sanitizeChatSettings({ showToolActivity: bad })).toEqual({ showToolActivity: true })
      expect(acceptChatPatch({ showToolActivity: false }, { showToolActivity: bad })).toEqual({ showToolActivity: false })
    }
    expect(sanitizeChatSettings({ showToolActivity: false })).toEqual({ showToolActivity: false })
    expect(acceptChatPatch({ showToolActivity: true }, { showToolActivity: false })).toEqual({ showToolActivity: false })
    expect(acceptChatPatch({ showToolActivity: true }, 'x')).toEqual({ showToolActivity: true })
  })
})

const view = (status: string | undefined, over: { hasPendingApproval?: boolean; hasPersonOutput?: boolean } = {}) =>
  ({ status: status as ToolStatus | undefined, hasPendingApproval: false, hasPersonOutput: false, ...over })

describe('toolVisibility (spec 040)', () => {
  it('AC-3.1 (040) toolVisibility covers every ToolStatus, a pending subagent approval and the setting on', () => {
    const rows: [string | undefined, { hasPendingApproval?: boolean; hasPersonOutput?: boolean }, 'show' | 'fold'][] = [
      ['pending-approval', {}, 'show'],
      ['error', {}, 'show'],
      ['error', { hasPersonOutput: true }, 'show'],
      ['denied', {}, 'show'],
      [undefined, {}, 'show'],
      ['something-new', {}, 'show'],
      ['done', { hasPersonOutput: true }, 'show'],
      ['done', {}, 'fold'],
      ['done', { hasPendingApproval: true }, 'show'],
      ['running', {}, 'fold'],
      ['reviewing', {}, 'fold'],
      ['running', { hasPendingApproval: true }, 'show']
    ]
    for (const [status, over, expected] of rows) expect(toolVisibility(view(status, over), false), `${status} ${JSON.stringify(over)}`).toBe(expected)
    for (const status of [undefined, 'done', 'running', 'reviewing', 'error', 'denied', 'pending-approval']) expect(toolVisibility(view(status), true)).toBe('show')
  })

  it('AC-2.2 (040) a pending approval, its own or one in a subagent, is always shown', () => {
    expect(toolVisibility(view('done', { hasPendingApproval: true }), false)).toBe('show')
    expect(toolVisibility(view('pending-approval'), false)).toBe('show')
  })

  it('AC-2.3 (040) an error is always shown', () => {
    expect(toolVisibility(view('error'), false)).toBe('show')
  })

  it('AC-2.4 (040) a denied call is always shown', () => {
    expect(toolVisibility(view('denied'), false)).toBe('show')
  })

  it('AC-2.8 (040) a finished delegate_task folds like any other call', () => {
    expect(toolVisibility(view('done'), false)).toBe('fold')
    expect(toolVisibility(view('done', { hasPendingApproval: true }), false)).toBe('show')
  })
})

const block = (id: string, status: string | undefined, over: { hasPendingApproval?: boolean; hasPersonOutput?: boolean } = {}): ToolBlockView => ({ id, ...view(status, over) })

describe('planToolSlots (spec 040)', () => {
  it('AC-2.1 (040) finished calls fold into one summary line carrying their count', () => {
    expect(planToolSlots([block('a', 'done')], false, false)).toEqual([{ card: false, summary: { count: 1, live: false } }])
    // Text blocks between tool blocks do not matter: the list is only the tool blocks, in order.
    expect(planToolSlots([block('a', 'done'), block('b', 'done'), block('c', 'done')], false, false)).toEqual([
      { card: false, summary: { count: 3, live: false } },
      { card: false },
      { card: false }
    ])
    expect(planToolSlots([], false, false)).toEqual([])
    // The shown ones are not counted; the summary sits on the first folded block.
    expect(planToolSlots([block('a', 'error'), block('b', 'done'), block('c', 'done')], false, false)).toEqual([
      { card: true },
      { card: false, summary: { count: 2, live: false } },
      { card: false }
    ])
  })

  it('AC-2.5 (040) running and reviewing fold into a live line, and the draft shows one line whatever the number', () => {
    expect(planToolSlots([block('a', 'done'), block('b', 'running'), block('c', 'done')], false, false)[0]).toEqual({ card: false, summary: { count: 3, live: true } })
    expect(planToolSlots([block('a', 'reviewing')], false, false)).toEqual([{ card: false, summary: { count: 1, live: true } }])
    for (const n of [0, 1, 5]) {
      expect(draftToolsView(n, true)).toBe(n ? 'cards' : 'none')
      expect(draftToolsView(n, false)).toBe(n ? 'line' : 'none')
    }
  })

  it('AC-2.7 (040) expanding draws the folded cards and keeps the summary on the first one', () => {
    const blocks = [block('a', 'done'), block('b', 'done')]
    expect(planToolSlots(blocks, false, true)).toEqual([{ card: true, summary: { count: 2, live: false } }, { card: true }])
    expect(planToolSlots(blocks, false, false)[0].card).toBe(false)
    // Nothing folded: expanded changes nothing and there is no summary.
    expect(planToolSlots([block('a', 'error')], false, true)).toEqual([{ card: true }])
  })

  it('AC-1.1 (040) with the setting on every block is a card with no summary', () => {
    const all = ['done', 'running', 'reviewing', 'error', 'denied', 'pending-approval', undefined].map((s, i) => block(String(i), s))
    for (const expanded of [false, true]) expect(planToolSlots(all, true, expanded)).toEqual(all.map(() => ({ card: true })))
  })

  it('AC-2.8 (040) a delegate_task with a pending subagent approval keeps its card and is not counted', () => {
    expect(planToolSlots([block('a', 'done', { hasPendingApproval: true })], false, false)).toEqual([{ card: true }])
  })
})

// Characterization: pinned green on the old location (renderer lib/format), then moved here to shared/cards; not red-first.
describe('knowledgeNotePath (spec 040)', () => {
  it('AC-2.6 (040) knowledgeNotePath keeps its results', () => {
    expect(knowledgeNotePath('save_knowledge', {}, 'Saved Alma/Notes/x.md ok')).toBe('Alma/Notes/x.md')
    expect(knowledgeNotePath('save_knowledge', {}, 'no file')).toBeUndefined()
    expect(knowledgeNotePath('save_knowledge', {}, undefined)).toBeUndefined()
    expect(knowledgeNotePath('remember', {}, 'Remembered (in Alma/Memory/a.md).')).toBe('Alma/Memory/a.md')
    expect(knowledgeNotePath('remember', {}, 'Remembered', 'en')).toBe('Alma/Memories.md')
    expect(knowledgeNotePath('remember', {}, undefined)).toBeUndefined()
    expect(knowledgeNotePath('read_note', { path: 'a/b.md' }, undefined)).toBe('a/b.md')
    expect(knowledgeNotePath('forget', {}, 'x')).toMatch(/^Alma\//)
    expect(knowledgeNotePath('web_search', {}, 'a.md')).toBeUndefined()
  })
})

describe('hasPersonOutput (spec 040)', () => {
  it('AC-2.6 (040) a finished call with a picture or a saved-note link stays shown', () => {
    const ok = (content: string) => ({ content })
    expect(hasPersonOutput({ name: 'generate_image', input: {} }, ok('Image saved: out/a.png'), 'en')).toBe(true)
    expect(hasPersonOutput({ name: 'generate_image', input: {} }, ok('Imagen guardada: out/a.png'), 'es')).toBe(true)
    expect(hasPersonOutput({ name: 'compose_image', input: {} }, ok('Image saved: out/b.png'), 'en')).toBe(true)
    expect(hasPersonOutput({ name: 'save_knowledge', input: {} }, ok('Saved Alma/Notes/x.md'), 'en')).toBe(true)
    expect(hasPersonOutput({ name: 'remember', input: {} }, ok('Remembered'), 'es')).toBe(true)
    // read_note has a path but makes nothing for the person.
    expect(hasPersonOutput({ name: 'read_note', input: { path: 'a.md' } }, ok('text'), 'en')).toBe(false)
    expect(hasPersonOutput({ name: 'generate_image', input: {} }, ok('no picture today'), 'en')).toBe(false)
    expect(hasPersonOutput({ name: 'generate_image', input: {} }, { content: 'Image saved: out/a.png', is_error: true }, 'en')).toBe(false)
    expect(hasPersonOutput({ name: 'save_knowledge', input: {} }, undefined, 'en')).toBe(false)
    expect(hasPersonOutput({ name: 'read_email', input: {} }, ok('Read only'), 'en')).toBe(false)
  })
})

describe('dictionary (spec 040)', () => {
  it('AC-1.2 (040) the new keys exist in es and en and chat.tools.used has one and other', () => {
    for (const language of ['es', 'en'] as const) {
      for (const key of ['settings.chat.title', 'settings.chat.showTools', 'settings.chat.showToolsHint', 'chat.tools.working'] as const) {
        expect(translate(language, key), `${language} ${key}`).not.toBe(key)
      }
      expect(translate(language, 'chat.tools.used', { count: 1 })).toContain('1')
      expect(translate(language, 'chat.tools.used', { count: 12 })).toContain('12')
      expect(translate(language, 'chat.tools.used', { count: 1 })).not.toBe(translate(language, 'chat.tools.used', { count: 12 }).replace('12', '1'))
    }
    expect(translate('en', 'chat.tools.used', { count: 1 })).toBe('Used 1 tool')
    expect(translate('en', 'chat.tools.used', { count: 3 })).toBe('Used 3 tools')
    expect(translate('es', 'chat.tools.used', { count: 1 })).toBe('Usó 1 herramienta')
  })
})

describe('awaitsApproval (spec 040)', () => {
  it('AC-3.1 (040) a delegate_task subagent approval counts as pending even before the subagent run is in the thread', () => {
    const approvals = [{ toolUseId: 'sub-tool', subagentId: 'd1' }]
    expect(awaitsApproval({ id: 'd1', name: 'delegate_task' }, approvals)).toBe(true)
    expect(awaitsApproval({ id: 'd1', name: 'delegate_task' }, approvals)).toBe(true)
    expect(awaitsApproval({ id: 'd2', name: 'delegate_task' }, approvals)).toBe(false)
    expect(awaitsApproval({ id: 'd1', name: 'read_file' }, approvals)).toBe(false)
  })
})
