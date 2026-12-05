/** Shape of `review_sessions.state` for the weekly / monthly wizards (validated on save). */
import { z } from 'zod'

export const HYGIENE_DECISIONS = ['KEEP', 'ADD', 'TRIM'] as const
export type HygieneDecision = (typeof HYGIENE_DECISIONS)[number]

export const INBOX_DECISIONS = ['ACCEPT', 'REJECT', 'SNOOZE', 'DONE'] as const

export const hygieneEntry = z.object({
  instrumentId: z.uuid(),
  portfolioId: z.uuid(),
  symbol: z.string().max(40),
  decision: z.enum(HYGIENE_DECISIONS),
  note: z.string().trim().max(500).optional(),
})
export type HygieneEntry = z.output<typeof hygieneEntry>

export const reviewState = z.object({
  /** index of the wizard step to resume at */
  step: z.number().int().min(0).max(20).default(0),
  /** free-text reflection written on the note step */
  note: z.string().max(5000).optional(),
  /** WEEKLY: inbox items decided during the review (for the summary) */
  decided: z
    .array(z.object({ id: z.uuid(), title: z.string().max(300), decision: z.enum(INBOX_DECISIONS) }))
    .max(200)
    .optional(),
  /** MONTHLY: keep / add / trim per flagged holding (WATCH-03, Flow D) */
  hygiene: z.array(hygieneEntry).max(200).optional(),
  /** MONTHLY: the user says the IPS needs a change */
  ipsChange: z.boolean().optional(),
})
export type ReviewState = z.output<typeof reviewState>

export function parseState(raw: unknown): ReviewState {
  const r = reviewState.safeParse(raw ?? {})
  return r.success ? r.data : { step: 0 }
}
