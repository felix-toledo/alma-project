import { describe, expect, it } from 'vitest'
import { decideDownload, decideUpload } from '../src/shared/browser/files'

const text = (size: number): Uint8Array => new Uint8Array(size).fill(65)
const pdf = Uint8Array.from([...'%PDF-1.4 hello'].map((c) => c.charCodeAt(0)))

describe('browser files: downloads', () => {
  it('AC-5.1 decideDownload saves an allowed type by its bytes, at most 2 MiB', () => {
    expect(decideDownload({ name: 'notes.txt', bytes: text(10) })).toEqual({ save: true })
    expect(decideDownload({ name: 'a.pdf', bytes: pdf })).toEqual({ save: true })
    expect(decideDownload({ name: 'big.txt', bytes: text(2_097_152) })).toEqual({ save: true })
    expect(decideDownload({ name: 'big.txt', bytes: text(2_097_153) })).toEqual({ save: false, why: 'size' })
  })
  it('AC-5.1 a PDF renamed .txt, and a .txt renamed .pdf, are judged by their bytes', () => {
    expect(decideDownload({ name: 'a.txt', bytes: pdf })).toEqual({ save: false, why: 'type' })
    expect(decideDownload({ name: 'a.pdf', bytes: text(10) })).toEqual({ save: false, why: 'type' })
  })
  it('AC-5.1 executable names, other types and secret-looking names are refused', () => {
    for (const name of ['setup.exe', 'x.msi', 'run.bat', 'go.ps1']) expect(decideDownload({ name, bytes: text(10) }), name).toEqual({ save: false, why: 'executable' })
    expect(decideDownload({ name: 'archive.zip', bytes: text(10) })).toEqual({ save: false, why: 'type' })
    expect(decideDownload({ name: 'id_rsa.txt', bytes: text(10) })).toEqual({ save: false, why: 'secret-name' })
    expect(decideDownload({ name: 'empty.txt', bytes: text(0) })).toEqual({ save: false, why: 'type' })
  })
})

describe('browser files: uploads', () => {
  const ctx = { workspace: 'C:\\Work\\proj', attachmentIds: ['att-1'] }
  it('AC-5.2 decideUpload accepts an attachment of the conversation or a path inside the working folder', () => {
    expect(decideUpload({ attachmentId: 'att-1' }, ctx)).toEqual({ ok: true })
    expect(decideUpload({ path: 'C:\\Work\\proj\\docs\\cv.pdf' }, ctx)).toEqual({ ok: true })
    expect(decideUpload({ path: 'c:/work/PROJ/docs/cv.pdf' }, ctx)).toEqual({ ok: true })
    expect(decideUpload({ path: 'docs\\cv.pdf' }, ctx)).toEqual({ ok: true })
  })
  it('AC-5.2 an unknown id, an outside path and a dotted escape are refused', () => {
    expect(decideUpload({ attachmentId: 'nope' }, ctx)).toEqual({ ok: false, why: 'missing' })
    expect(decideUpload({}, ctx)).toEqual({ ok: false, why: 'missing' })
    expect(decideUpload({ path: 'C:\\Work\\proj\\..\\other\\a.pdf' }, ctx)).toEqual({ ok: false, why: 'outside' })
    expect(decideUpload({ path: '..\\a.pdf' }, ctx)).toEqual({ ok: false, why: 'outside' })
    expect(decideUpload({ path: 'D:\\Work\\proj\\a.pdf' }, ctx)).toEqual({ ok: false, why: 'outside' })
    expect(decideUpload({ path: 'C:\\Work\\project2\\a.pdf' }, ctx)).toEqual({ ok: false, why: 'outside' })
    // a junction: the caller resolves the real path first, which then lies outside
    expect(decideUpload({ path: 'C:\\Secret\\target.pdf' }, ctx)).toEqual({ ok: false, why: 'outside' })
  })
  it('AC-5.2 a secret-looking name and an executable are refused before any card', () => {
    expect(decideUpload({ path: 'C:\\Work\\proj\\.env' }, ctx)).toEqual({ ok: false, why: 'secret-name' })
    expect(decideUpload({ path: 'C:\\Work\\proj\\tool.exe' }, ctx)).toEqual({ ok: false, why: 'executable' })
  })
})
