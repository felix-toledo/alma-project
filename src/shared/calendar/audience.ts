/** BR-12, BR-17: only the owner's own agent in the owner's conversation. A caller that cannot prove it passes `false` for the flags it cannot rule out. */
export function calendarToolsAllowed(ctx: { companyAgent: boolean; subagent: boolean; contactConversation: boolean }): boolean {
  return !ctx.companyAgent && !ctx.subagent && !ctx.contactConversation
}
