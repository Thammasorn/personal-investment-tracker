'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import ToggleButton from '@mui/material/ToggleButton'
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup'
import Typography from '@mui/material/Typography'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useT } from '@/i18n/client'
import type { WatchItemView } from '@/server/watch/watchlist'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { BuyPlanEditor, type BuyPlanQuery } from './BuyPlanEditor'
import { BuyPlanItem } from './BuyPlanItem'
import { watchMessages } from './messages'

const isActive = (p: WatchItemView) => p.status === 'WATCHING' || p.status === 'READY' || p.status === 'PAUSED'

/** "แผนซื้อ" tab (WATCH-05, 07…16): conditional buy plans; `?plan=<id>` opens one (link of the WATCHLIST_HIT action). */
export function WatchlistTab({ items }: { items: WatchItemView[] }) {
  const t = useT(watchMessages)
  const params = useSearchParams()
  const focus = params.get('plan')
  const [editing, setEditing] = useState<BuyPlanQuery | null>(null)
  const [view, setView] = useState<'active' | 'closed'>(() => {
    const p = focus ? items.find((x) => x.id === focus) : undefined
    return p && !isActive(p) ? 'closed' : 'active'
  })
  const active = items.filter(isActive)
  const closed = items.filter((p) => !isActive(p))
  const shown = view === 'active' ? active : closed

  useEffect(() => {
    if (!focus) return
    const el = document.getElementById(`plan-${focus}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [focus])

  const add = (
    <Button variant="contained" size="small" startIcon={<AddOutlinedIcon />} onClick={() => setEditing({})} data-testid="watch-add">
      {t.plan.add}
    </Button>
  )

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}>
        <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 720 }}>
          {t.plan.intro}
        </Typography>
        {items.length > 0 && <Box sx={{ flexShrink: 0 }}>{add}</Box>}
      </Stack>
      {items.length === 0 ? (
        <SectionCard>
          <EmptyState icon="🛒" title={t.plan.emptyTitle} description={t.plan.emptyBody} action={add} />
        </SectionCard>
      ) : (
        <>
          {closed.length > 0 && (
            <ToggleButtonGroup size="small" exclusive value={view} onChange={(_e, v) => v && setView(v)}>
              <ToggleButton value="active">{t.plan.active(active.length)}</ToggleButton>
              <ToggleButton value="closed">{t.plan.closed(closed.length)}</ToggleButton>
            </ToggleButtonGroup>
          )}
          {shown.length === 0 ? (
            <SectionCard>
              <EmptyState compact icon="🗂️" title={view === 'active' ? t.plan.emptyTitle : t.plan.noneClosed} action={view === 'active' ? add : undefined} />
            </SectionCard>
          ) : (
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: 'repeat(2, minmax(0, 1fr))' }, alignItems: 'start' }}>
              {shown.map((p) => (
                <BuyPlanItem key={p.id} plan={p} highlight={p.id === focus} onEdit={() => setEditing({ planId: p.id })} />
              ))}
            </Box>
          )}
        </>
      )}
      {editing && <BuyPlanEditor key={editing.planId ?? 'new'} query={editing} onClose={() => setEditing(null)} />}
    </Stack>
  )
}
