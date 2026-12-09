'use client'
import BookmarkAddOutlinedIcon from '@mui/icons-material/BookmarkAddOutlined'
import BookmarkAddedOutlinedIcon from '@mui/icons-material/BookmarkAddedOutlined'
import Button from '@mui/material/Button'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { unfollowInstrumentAction } from '@/server/watch/actions'
import { useConfirm } from '@/ui/ConfirmDialog'
import { FollowDialog } from './FollowDialog'
import { watchMessages } from './messages'

/** "ติดตาม" / "กำลังติดตาม" toggle for one instrument (instrument page). */
export function FollowButton({ instrumentId, symbol, following, size = 'small' }: { instrumentId: string; symbol: string; following: boolean; size?: 'small' | 'medium' }) {
  const t = useT(watchMessages)
  const router = useRouter()
  const confirm = useConfirm()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const unfollow = async () => {
    if (!(await confirm({ title: t.follow.unfollowTitle(symbol), message: t.follow.unfollowBody, confirmLabel: t.follow.unfollow }))) return
    setBusy(true)
    const res = await unfollowInstrumentAction({ instrumentId })
    setBusy(false)
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.follow.unfollowed(symbol))
    router.refresh()
  }

  return (
    <>
      <Button
        size={size}
        variant={following ? 'contained' : 'outlined'}
        color={following ? 'secondary' : 'primary'}
        startIcon={following ? <BookmarkAddedOutlinedIcon /> : <BookmarkAddOutlinedIcon />}
        onClick={following ? unfollow : () => setOpen(true)}
        loading={busy}
        data-testid="follow-toggle"
      >
        {following ? t.follow.following : t.follow.follow}
      </Button>
      {open && <FollowDialog target={{ instrumentId, symbol }} onClose={() => setOpen(false)} />}
    </>
  )
}
