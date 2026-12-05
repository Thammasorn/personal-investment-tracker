'use client'
import { useRouter } from 'next/navigation'
import { useCallback, useRef, useState } from 'react'
import { toast } from 'sonner'
import { finishReviewAction, saveReviewProgress } from '@/server/review/actions'
import type { WizardKind } from '@/server/review/periods'
import type { ReviewState } from '@/server/review/state'

/**
 * Wizard state kept in `review_sessions.state` (resume later): every step change saves the
 * current state; `finish` creates the REVIEW note page and refreshes the page.
 */
export function useReviewSession(kind: WizardKind, periodKey: string, initial: ReviewState | undefined, stepCount: number) {
  const router = useRouter()
  const [state, setState] = useState<ReviewState>(() => ({
    ...(initial ?? { step: 0 }),
    step: Math.min(initial?.step ?? 0, stepCount - 1),
  }))
  const [finishing, setFinishing] = useState(false)
  // every change goes through `update`, which keeps this in step with `state`
  const latest = useRef(state)

  const save = useCallback(
    async (next: ReviewState) => {
      const res = await saveReviewProgress({ kind, periodKey, state: next })
      if (!res.ok) toast.error(res.error)
    },
    [kind, periodKey],
  )

  /** Merge a patch locally; `persist` also writes it to the server. */
  const update = useCallback(
    (patch: Partial<ReviewState>, persist = false) => {
      const next = { ...latest.current, ...patch }
      latest.current = next
      setState(next)
      if (persist) void save(next)
    },
    [save],
  )

  const goTo = useCallback(
    (step: number) => {
      const s = Math.max(0, Math.min(stepCount - 1, step))
      update({ step: s }, true)
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    [stepCount, update],
  )

  const finish = useCallback(
    async (okMessage: string) => {
      setFinishing(true)
      const res = await finishReviewAction({ kind, periodKey, state: latest.current })
      setFinishing(false)
      if (!res.ok) {
        toast.error(res.error)
        return
      }
      toast.success(okMessage)
      router.refresh()
    },
    [kind, periodKey, router],
  )

  return { state, update, goTo, finish, finishing }
}
