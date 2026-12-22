import { type BrowserRunFacts, offersBrowser } from '../browser/offers'

/** Spec 046 Q5, AC-3.9, AC-4.8: every agent outside companies, on every channel, never the contact agent of spec 043. */
export function musicToolsAllowed(ctx: { companyAgent: boolean; contactConversation: boolean }): boolean {
  return !ctx.companyAgent && !ctx.contactConversation
}

/**
 * Spec 046 Q31, AC-4.8: the YouTube tool goes where Alma's browser goes (036 BR-11), minus every unattended run (a run with no panel
 * ends its browser with it and the music would stop at once), and the Settings → Browser switch never takes it away (AC-7.11).
 */
export function youtubeToolAllowed(run: BrowserRunFacts): boolean {
  return offersBrowser({ ...run, switchOn: true }) && !run.unattended && !run.doRun
}
