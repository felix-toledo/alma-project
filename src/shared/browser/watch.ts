// Watch Mode (spec 037 AC-1.11, BR-16): nothing acts on a page the person cannot see. Pure; the window facts come from the engine.
export function actionsAllowed(window: { visible: boolean; minimized: boolean }): boolean {
  return window.visible && !window.minimized
}
