import { existsSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { sanitizeFileName } from '../../shared/attach/names'
import { ToolError } from './types'

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/** Closest existing ancestor, canonicalized, so symlinked directories can't escape the workspace. */
function realpathOfExistingAncestor(path: string): string {
  let current = path
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) return current
    current = parent
  }
  return resolve(realpathSync(current), relative(current, path))
}

/**
 * Resolves a model-supplied path against the workspace and rejects anything outside it.
 * Model output is untrusted: `..`, absolute paths elsewhere and symlinks are all checked.
 */
export function resolveInWorkspace(workspace: string, path: string): string {
  if (!workspace) throw new ToolError('tool.cwd.none')
  if (!existsSync(workspace)) throw new ToolError('tool.cwd.missing', { path: workspace })
  const root = realpathSync(workspace)
  const target = resolve(root, path || '.')
  if (!isInside(root, target) || !isInside(root, realpathOfExistingAncestor(target))) {
    throw new ToolError('tool.cwd.outside', { path })
  }
  return target
}

export function displayPath(workspace: string, absolute: string): string {
  const rel = relative(workspace, absolute)
  return (rel || '.').split(sep).join('/')
}

/** Safe stored name for a picture the user sent: unsafe runs become `_`, the last 60 characters are kept. */
export function inboxFileName(name: string): string {
  return sanitizeFileName(name)
}

// Spec 056 BR-10, AC-2.14: no agent tool writes inside the skills folder; only the skill tools do, through main.
const protectedDirs: string[] = []
/** Called once at start-up with the skills folder. */
export function protectFolder(dir: string): void {
  protectedDirs.push(dir)
}
export const protectedFolders = (): string[] => protectedDirs

/** Refuses a target that resolves (symlinks and junctions followed) inside a protected folder. */
export function denyInside(target: string): void {
  const real = realpathOfExistingAncestor(target)
  for (const dir of protectedDirs) {
    const guarded = existsSync(dir) ? realpathSync(dir) : resolve(dir)
    if (isInside(guarded, real) || isInside(resolve(dir), real)) throw new ToolError('tool.skill.protected')
  }
}

/** For the tools that write: the workspace rules, plus the protected folders. */
export function resolveForWrite(workspace: string, path: string): string {
  const target = resolveInWorkspace(workspace, path)
  denyInside(target)
  return target
}
