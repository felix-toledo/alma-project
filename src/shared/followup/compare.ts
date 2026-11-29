// The cheap tests of a check (spec 035 AC-8.4, BR-14): plain code, no model, no cost.

const BOUNCE = /mailer-daemon|postmaster|mail delivery/i

/** The address inside "Name <a@b.c>", or the whole text; lower case. */
const addressOf = (from: string): string => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase()

/** The mails from the addressee received after ours was sent. A mailer's bounce is not the addressee (plan §10 G14). */
export function repliesFrom<T extends { date: number; from: string }>(headers: readonly T[], target: { to: string; sentAt: number }): T[] {
  const to = addressOf(target.to)
  return headers.filter((header) => header.date > target.sentAt && !BOUNCE.test(header.from) && addressOf(header.from) === to)
}

export const replyArrived = (headers: readonly { date: number; from: string }[], target: { to: string; sentAt: number }): boolean => repliesFrom(headers, target).length > 0

/** The URLs never seen before, in the order found, each once (plan §11 R-1: a URL is new only the first time). */
export function newUrls(seen: readonly string[], found: readonly string[]): string[] {
  const known = new Set(seen)
  return found.filter((url) => (known.has(url) ? false : (known.add(url), true)))
}
