import * as z from 'zod/v4'
import { SkillEditInput, SkillProposalInput } from './skills'

/** What crosses a process boundary as a `SkillChange` is checked with this, never trusted by its type. */
export const SkillChange = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('put'), skill: SkillProposalInput, mode: z.enum(['create', 'replace']) }),
  z.object({ kind: z.literal('edit'), edit: SkillEditInput }),
  z.object({ kind: z.literal('delete'), name: z.string() })
])
