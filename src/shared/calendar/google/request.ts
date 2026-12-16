// What the window may send for the Google accounts (spec 053): checked at the boundary before it reaches the services.
import { z } from 'zod'

export const GoogleAccessSchema = z.enum(['read', 'edit'])

export const SaveClientRequestSchema = z.object({ clientId: z.string().max(300), clientSecret: z.string().max(2000) })
export const ConnectRequestSchema = z.object({ access: GoogleAccessSchema.optional(), account: z.string().min(1).max(200).optional() })
export const ChooseRequestSchema = z.object({
  account: z.string().min(1).max(200),
  picks: z.array(z.object({ remoteId: z.string().min(1).max(1100), label: z.string().max(200).optional() })).max(500)
})
export const AccountRequestSchema = z.object({ account: z.string().min(1).max(200) })
