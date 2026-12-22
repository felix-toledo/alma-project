/** Whether the gamepad poll must run: only while at least one pad is connected (023 BR-19). */
export function gamepadPollNeeded(pads: readonly ({ connected: boolean } | null)[]): boolean {
  return pads.some((pad) => pad?.connected === true)
}
