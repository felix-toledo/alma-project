// BR-10: the limits of Alma's browser (spec 036).
export const BROWSER_LIMITS = { pages: 40, loadMs: 30_000, settleMs: 10_000, idleMs: 300_000, audiblePollMs: 15_000, outline: 15_000, outlineMin: 1_000, outlineMax: 60_000, screensMin: 1, screensMax: 10 } as const

// Spec 037 BR-10: 150 actions per run, a 10 minute hand-over, and enough model turns for 150 actions with a read after each (every other run keeps 80, 004 BR-12).
export const ACTIONS_PER_RUN = 150
export const HANDOFF_WAIT_MS = 600_000
export const BROWSER_MAX_TURNS = 300
