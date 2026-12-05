'use client'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import EditRoundedIcon from '@mui/icons-material/EditRounded'
import Button from '@mui/material/Button'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { deleteGoalAction } from '@/server/goals/actions'
import type { GoalSummary } from '@/server/goals/goals'
import { useConfirm } from '@/ui/ConfirmDialog'
import { GoalFormDialog } from './GoalFormDialog'
import { goalsMessages } from './messages'

/** "เพิ่มเป้าหมาย" button + dialog (goals page header and empty state). */
export function AddGoalButton({ variant = 'contained' }: { variant?: 'contained' | 'outlined' }) {
  const t = useT(goalsMessages)
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant={variant} startIcon={<AddRoundedIcon />} onClick={() => setOpen(true)} data-testid="add-goal">
        {t.addGoal}
      </Button>
      <GoalFormDialog open={open} onClose={() => setOpen(false)} />
    </>
  )
}

/** Edit / delete buttons on the goal page. */
export function GoalHeaderActions({ goal }: { goal: GoalSummary }) {
  const t = useT(goalsMessages)
  const router = useRouter()
  const confirm = useConfirm()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const remove = async () => {
    if (!(await confirm({ title: t.deleteConfirmTitle, message: t.deleteConfirmBody, confirmLabel: t.deleteGoal, destructive: true }))) return
    setBusy(true)
    const res = await deleteGoalAction({ id: goal.id })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.deleted)
    router.push(routes.goals())
  }

  return (
    <>
      <Button variant="outlined" startIcon={<EditRoundedIcon />} onClick={() => setOpen(true)}>
        {t.editGoal}
      </Button>
      <Button color="error" startIcon={<DeleteOutlineRoundedIcon />} onClick={remove} loading={busy}>
        {t.deleteGoal}
      </Button>
      <GoalFormDialog key={`${goal.id}:${open}`} open={open} onClose={() => setOpen(false)} goal={goal} />
    </>
  )
}
