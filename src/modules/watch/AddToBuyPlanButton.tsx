'use client'
import AddShoppingCartOutlinedIcon from '@mui/icons-material/AddShoppingCartOutlined'
import Button from '@mui/material/Button'
import { useCallback, useState } from 'react'
import { useT } from '@/i18n/client'
import { BuyPlanEditor } from './BuyPlanEditor'
import { watchMessages } from './messages'

/**
 * WATCH-16: "เพิ่มลงแผนซื้อ" — opens the buy-plan editor prefilled with an instrument and/or an
 * IDEA note (the plan links back to the note). When a plan already exists for the instrument /
 * note, the editor opens that plan instead.
 */
export function AddToBuyPlanButton({
  instrumentId,
  notePageId,
  size = 'small',
  label,
  variant = 'outlined',
}: {
  instrumentId?: string
  notePageId?: string
  size?: 'small' | 'medium'
  label?: string
  variant?: 'text' | 'outlined' | 'contained'
}) {
  const t = useT(watchMessages)
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <Button size={size} variant={variant} startIcon={<AddShoppingCartOutlinedIcon />} onClick={() => setOpen(true)} data-testid="add-to-buy-plan">
        {label ?? t.plan.addToPlan}
      </Button>
      {open && <BuyPlanEditor query={{ instrumentId: instrumentId ?? null, notePageId: notePageId ?? null }} onClose={close} />}
    </>
  )
}
