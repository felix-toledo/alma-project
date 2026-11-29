// Unattended approvals (spec 035 group 5): one that nobody answers for 24 hours is denied (Q15).

export const APPROVAL_TIMEOUT_MS = 24 * 3_600_000

/** AC-5.2, AC-5.3. A clock moved backwards (`now` before the request) never expires anything. */
export function approvalExpired(input: { requestedAt: number; now: number; unattended: boolean }): boolean {
  return input.unattended && input.now >= input.requestedAt && input.now - input.requestedAt >= APPROVAL_TIMEOUT_MS
}
