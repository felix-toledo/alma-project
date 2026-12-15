// What the window and the coordinator agree on about the assembled prompt (spec 056).
export type SectionKind = 'profile' | 'global' | 'core' | 'skills' | 'perRun'
export interface PromptSection {
  kind: SectionKind
  text: string
}
