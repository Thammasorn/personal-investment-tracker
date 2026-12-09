'use client'
import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined'
import Button from '@mui/material/Button'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { refreshMarketNowAction } from '@/server/market/actions'
import { systemMessages } from './messages'

/** "ดึงราคาตอนนี้" — runs prices → snapshots → rules on the server and reports what happened. */
export function RefreshNowButton() {
  const t = useT(systemMessages)
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function run() {
    setBusy(true)
    try {
      const res = await refreshMarketNowAction()
      if (!res.ok) {
        toast.error(res.error || t.refreshFailed)
        return
      }
      const { instruments, pricesWritten, failed, fxError } = res.data
      if (failed.length > 0) {
        const shown = failed.slice(0, 4).join(', ') + (failed.length > 4 ? '…' : '')
        toast.warning(t.refreshPartial(failed.length, shown), { description: t.refreshDone(pricesWritten, instruments - failed.length) })
      } else {
        toast.success(t.refreshDone(pricesWritten, instruments))
      }
      if (fxError) toast.warning(t.refreshFxFailed)
      router.refresh()
    } catch {
      toast.error(t.refreshFailed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button
      variant="contained"
      startIcon={<SyncOutlinedIcon />}
      loading={busy}
      loadingPosition="start"
      onClick={run}
      data-testid="refresh-prices-now"
      sx={{ whiteSpace: 'nowrap' }}
    >
      {busy ? t.refreshing : t.refreshNow}
    </Button>
  )
}
