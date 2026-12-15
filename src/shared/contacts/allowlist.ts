// The contact agent's tools, exactly (spec 043 AC-3.2, BR-4). Checked by exact name in code; no pattern, no prefix.
export const CONTACT_TOOLS = ['contact_faq', 'contact_leave_message', 'contact_ask_owner'] as const

export type ContactToolName = (typeof CONTACT_TOOLS)[number]

export const isContactTool = (name: string): name is ContactToolName => (CONTACT_TOOLS as readonly string[]).includes(name)

/** Cuts of what a contact's run may hand over (AC-3.1, AC-3.4). */
export const CONTACT_LIMITS = { summaryMax: 500, messageMax: 2000, faqResults: 3, faqResultChars: 2000, faqTotalChars: 6000 } as const
