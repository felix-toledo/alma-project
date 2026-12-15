import { SKILL_LIMITS, skillsBlock, type SkillEntry } from '../../../shared/skills'

/** AC-2.11: the enabled skills no longer fit the prompt's budget, so some are not listed. */
export const SKILLS_BUDGET_WARNING = (entries: readonly SkillEntry[]): boolean =>
  skillsBlock(entries.filter((e) => e.enabled && e.problems.length === 0), SKILL_LIMITS.blockBudget).omitted > 0
