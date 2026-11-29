// When the morning greeting is delivered (spec 033 BR-26, BR-27, BR-32). Pure; the text lives in its conversation.
import * as z from 'zod/v4'
import { dayKey } from '../presence'
import { DaySchema } from './schedule'

/** The day's greeting: its conversation, never its text. */
export const GreetingStateSchema = z.object({
  /** The day (dayKey) the greeting belongs to. */
  day: DaySchema,
  threadId: z.string(),
  deliveredAt: z.number().optional(),
  capped: z.boolean()
})
export type GreetingState = z.infer<typeof GreetingStateSchema>

/**
 * deliver: today's greeting is written and not delivered; wait: none is written for today and a catch-up dream is
 * running (BR-26); none otherwise. A greeting of an earlier day is never delivered: the day turns at 02:00 (AC-7.12).
 */
export function greetingDue(input: { now: Date; enabled: boolean; greeting?: GreetingState; catchUpRunning: boolean }): 'deliver' | 'wait' | 'none' {
  const { now, enabled, greeting, catchUpRunning } = input
  if (!enabled) return 'none'
  const today = greeting?.day === dayKey(now) ? greeting : undefined
  if (today) return today.deliveredAt === undefined ? 'deliver' : 'none'
  return catchUpRunning ? 'wait' : 'none'
}

/** Whether a wake signal is of use to the greeting now; an early one is not used up (BR-26, Q32; 034 BR-12). */
export function canUseWake(greeting: GreetingState | undefined, now: Date, catchUpRunning: boolean): boolean {
  return greetingDue({ now, enabled: true, greeting, catchUpRunning }) !== 'none'
}

export type DayPart = 'morning' | 'afternoon' | 'evening'
/** Greetings per part of the day (dictionary keys `dream.hello.<part>.<n>`). */
export const HELLO_VARIANTS = 4

/**
 * The part of the day a greeting written now belongs to. A greeting made in the small hours is for the morning it will
 * be delivered in, so only 12:00-19:59 is afternoon and 20:00-21:59 evening.
 * ponytail: judged when the greeting is written, not when it is opened; a night dream opened in the afternoon still says "buen día".
 */
export function dayPart(hour: number): DayPart {
  return hour >= 12 && hour < 20 ? 'afternoon' : hour >= 20 && hour < 22 ? 'evening' : 'morning'
}

/** Which variant of the day's salutation: it changes every day and never repeats on two days in a row. */
export function helloVariant(at: Date): number {
  return Math.floor((at.getTime() - at.getTimezoneOffset() * 60_000) / 86_400_000) % HELLO_VARIANTS
}

/** The model's greeting, with the fixed line of a dream stopped at the cap appended (AC-7.11, Q34). */
export function greetingBody(modelText: string, cappedLine: string | null): string {
  return cappedLine ? `${modelText}\n\n${cappedLine}` : modelText
}
