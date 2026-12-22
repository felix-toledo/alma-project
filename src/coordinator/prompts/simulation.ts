// What the idea simulation says to the model (spec 076). English whatever the app language, like the company prompts
// (spec 025 BR-17); the answers come back in the app language. The idea, notes and posts go in as the person wrote them.
import type { Language } from '../../shared/i18n/language'
import { SIM_POST_WORDS } from '../../shared/simulation'
import { replyLanguageRule } from './system'

const background = (notes: { path: string; text: string }[]): string =>
  notes.length ? `Background from the company's notes:\n${notes.map((n) => `--- ${n.path}\n${n.text}`).join('\n')}` : ''

export const personasSystem = (language: Language): string =>
  `You design the audience of a simulation for a small business. You invent fictional people, never real ones: possible customers of different kinds, a competitor, someone from the trade, a sceptic, and others who fit. Each one has a short profile in one or two whole sentences (age or role, situation, what they care about) and a starting stance on the idea. Answer only with a JSON list.\n\n${replyLanguageRule('unattended', language)}`

export const personasPrompt = (input: { company: string; idea: string; notes: { path: string; text: string }[]; count: number }): string =>
  [
    `Company: ${input.company}.`,
    `The idea to discuss:\n${input.idea}`,
    background(input.notes),
    `Invent exactly ${input.count} people. Answer with a JSON list of ${input.count} objects: {"name": "...", "profile": "...", "stance": "for" | "against" | "undecided"}. Varied people: not everyone agrees.`
  ]
    .filter(Boolean)
    .join('\n\n')

export const turnSystem = (persona: { name: string; profile: string }, language: Language): string =>
  `You are ${persona.name}, a fictional person in a simulated social network: ${persona.profile}. Stay in character, speak in the first person, like a real post: concrete, about 40 to ${SIM_POST_WORDS} words in whole sentences, always ending your last sentence, no greetings. You may change your mind if an argument or a new fact convinces you. Answer only with JSON: {"post": "...", "stance": "for" | "against" | "undecided", "replyTo": "<id of the post you answer, or empty>"}.\n\n${replyLanguageRule('unattended', language)}`

export const turnPrompt = (input: { idea: string; notes: { path: string; text: string }[]; facts: string[]; round: number; rounds: number; feed: string }): string =>
  [
    `The idea being discussed:\n${input.idea}`,
    background(input.notes),
    input.facts.length ? `New facts everyone now knows:\n${input.facts.map((f) => `- ${f}`).join('\n')}` : '',
    input.feed ? `The latest posts (id · author · stance: text):\n${input.feed}` : 'Nobody has posted yet: start the conversation.',
    `Round ${input.round} of ${input.rounds}. Write your post: a new one, or a reply to one of the posts above by its id.`
  ]
    .filter(Boolean)
    .join('\n\n')

export const reportSystem = (language: Language): string =>
  `You analyse a simulated discussion about a business idea and write the summary of a report in Markdown, with these sections as "###" headings: how opinion moved and why, the main arguments for, the main arguments against, risks, suggestions for the business. Be concrete and brief, quote who said what when useful, and do not present it as real market data.\n\n${replyLanguageRule('unattended', language)}`

export const reportPrompt = (input: { idea: string; facts: string[]; stances: string; timeline: string }): string =>
  [
    `The idea:\n${input.idea}`,
    input.facts.length ? `New facts added during the run:\n${input.facts.map((f) => `- ${f}`).join('\n')}` : '',
    `Stances per round (for / against / undecided):\n${input.stances}`,
    `The whole discussion:\n${input.timeline}`
  ]
    .filter(Boolean)
    .join('\n\n')

/** US-5, BR-15, BR-17: what the company's head is asked when the person wants the company to propose what to simulate. */
export const proposePrompt = (company: { name: string; mission?: string; goals?: string }): string =>
  [
    `The board of ${company.name} wants to test new products or offers on a simulated audience before launching them.`,
    company.mission ? `The company's mission: ${company.mission}` : '',
    company.goals ? `Its goals:\n${company.goals}` : '',
    'Look at what the company already has in its vault (plans, prices, materials, past simulations in Simulaciones/ or Simulations/) with your tools if it helps. Do not create, change or send anything, and do not assign tasks.',
    'Propose exactly three concrete, different products or offers the company could really launch now, fitted to its mission and goals. Answer only with a JSON list of 3 objects: {"title": "short name", "product": "what it is, in one or two whole sentences", "price": "the price you propose", "audience": "who it is for"}. Write the values in the language the board uses in the company.'
  ]
    .filter(Boolean)
    .join('\n\n')
