// What the window may send for the Spotify account (spec 046): checked at the boundary before it reaches the service.
import * as z from 'zod/v4'

export const SpotifySaveClientRequestSchema = z.object({ clientId: z.string().max(300) })
