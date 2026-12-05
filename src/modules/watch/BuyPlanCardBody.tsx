'use client'
import { useCallback, useState } from 'react'
import type { BuyPlanView } from '@/server/watch/buy-plans'
import { BuyPlanEditor } from './BuyPlanEditor'
import { BuyPlanItem } from './BuyPlanItem'

/** Client body of the instrument-page slot: the plan card + its editor. */
export function BuyPlanCardBody({ plan }: { plan: BuyPlanView }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <BuyPlanItem plan={plan} hideHeader onEdit={() => setOpen(true)} />
      {open && <BuyPlanEditor query={{ planId: plan.id }} onClose={close} />}
    </>
  )
}
