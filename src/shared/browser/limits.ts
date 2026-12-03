// BR-10: the limits of Alma's browser (spec 036).
export const BROWSER_LIMITS = { pages: 40, loadMs: 30_000, settleMs: 10_000, idleMs: 300_000, outline: 15_000, outlineMin: 1_000, outlineMax: 60_000, screensMin: 1, screensMax: 10 } as const
