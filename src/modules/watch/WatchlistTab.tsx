'use client'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import EditRoundedIcon from '@mui/icons-material/EditRounded'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import LinearProgress from '@mui/material/LinearProgress'
import Stack from '@mui/material/Stack'
import TextField from '@mui/material/TextField'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { formatMoney, formatPct } from '@/lib/format'
import { addWatchlistItemAction, removeWatchlistItemAction, updateWatchlistItemAction } from '@/server/watch/actions'
import type { WatchItemView } from '@/server/watch/watchlist'
import { pastel } from '@/theme/tokens'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { useConfirm } from '@/ui/ConfirmDialog'
import { FormDialog } from '@/ui/FormDialog'
import { InstrumentPicker, type InstrumentOption } from '@/ui/InstrumentPicker'
import { DeltaChip } from '@/ui/Money'
import { NumberField } from '@/ui/NumberField'
import { watchMessages, type WatchMessages } from './messages'

function WatchDialog({ item, onClose }: { item: WatchItemView | null; onClose: () => void }) {
  const t = useT(watchMessages)
  const router = useRouter()
  const [picked, setPicked] = useState<InstrumentOption | null>(null)
  const [price, setPrice] = useState(item?.targetBuyPrice ? String(item.targetBuyPrice) : '')
  const [note, setNote] = useState(item?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const currency = item?.currency ?? picked?.currency ?? ''

  const submit = async () => {
    const patch = { targetBuyPrice: price ? Number(price) : null, note: note.trim() || null }
    if (!item && !picked) return void toast.error(t.watchlist.pickFirst)
    setBusy(true)
    const res = item ? await updateWatchlistItemAction({ id: item.id, ...patch }) : await addWatchlistItemAction({ instrumentId: picked!.id, ...patch })
    setBusy(false)
    if (!res.ok) {
      setErrors(res.fieldErrors ?? {})
      return void toast.error(res.error)
    }
    toast.success(t.saved)
    onClose()
    router.refresh()
  }

  return (
    <FormDialog open onClose={onClose} title={item ? t.watchlist.editTitle(item.symbol) : t.watchlist.add} onSubmit={submit} busy={busy} submitLabel={t.save} cancelLabel={t.cancel}>
      {!item && <InstrumentPicker value={picked} onChange={setPicked} label={t.watchlist.instrument} autoFocus />}
      <NumberField
        label={t.watchlist.targetBuy}
        value={price}
        onValueChange={setPrice}
        unit={currency}
        helperText={errors.targetBuyPrice ?? t.watchlist.targetBuyHelp}
        error={!!errors.targetBuyPrice}
        fullWidth
        autoFocus={!!item}
      />
      <TextField label={t.watchlist.note} placeholder={t.watchlist.notePlaceholder} value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={2} fullWidth />
    </FormDialog>
  )
}

function Distance({ item, t }: { item: WatchItemView; t: WatchMessages }) {
  if (item.targetBuyPrice === null) return <PastelChip tone="grey">{t.watchlist.noTarget}</PastelChip>
  if (item.hit) return <PastelChip tone="mint">🎯 {t.watchlist.hit}</PastelChip>
  if (item.distancePct === null) return <Typography variant="caption">–</Typography>
  // how close: 0 % away → full bar, 30 % or more away → empty
  const closeness = Math.max(0, Math.min(100, 100 - (item.distancePct / 30) * 100))
  return (
    <Box sx={{ minWidth: 120 }}>
      <Typography className="tnum" variant="body2" sx={{ fontWeight: 600, textAlign: 'right' }}>
        {t.watchlist.toGo(formatPct(item.distancePct, { dp: 1 }))}
      </Typography>
      <LinearProgress variant="determinate" value={closeness} sx={{ mt: 0.5, height: 5, bgcolor: pastel.sky.bg, '& .MuiLinearProgress-bar': { bgcolor: pastel.sky.main } }} />
    </Box>
  )
}

/** WATCH-05: stocks not held yet with a target buy price — alerted when the price gets there. */
export function WatchlistTab({ items }: { items: WatchItemView[] }) {
  const t = useT(watchMessages)
  const router = useRouter()
  const confirm = useConfirm()
  const [editing, setEditing] = useState<WatchItemView | null | undefined>(undefined)

  const remove = async (item: WatchItemView) => {
    if (!(await confirm({ title: t.watchlist.removeTitle, message: `${item.symbol} — ${item.name}`, confirmLabel: t.delete, destructive: true }))) return
    const res = await removeWatchlistItemAction({ id: item.id })
    if (!res.ok) return void toast.error(res.error)
    toast.success(t.removed)
    router.refresh()
  }

  const add = (
    <Button variant="contained" size="small" startIcon={<AddRoundedIcon />} onClick={() => setEditing(null)} data-testid="watch-add">
      {t.watchlist.add}
    </Button>
  )

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}>
        <Typography variant="body2" color="text.secondary">
          {t.watchlist.intro}
        </Typography>
        {items.length > 0 && add}
      </Stack>
      {items.length === 0 ? (
        <SectionCard>
          <EmptyState icon="👀" title={t.watchlist.emptyTitle} description={t.watchlist.emptyBody} action={add} />
        </SectionCard>
      ) : (
        <SectionCard dense>
          {items.map((item, i) => (
            <Stack
              key={item.id}
              direction="row"
              spacing={1.5}
              data-testid="watch-row"
              sx={{
                px: 2.5,
                py: 1.5,
                alignItems: 'center',
                flexWrap: { xs: 'wrap', sm: 'nowrap' },
                rowGap: 1,
                borderTop: i ? '1px solid' : 'none',
                borderColor: 'divider',
                ...(item.hit ? { bgcolor: pastel.mint.bg } : {}),
              }}
            >
              <Box sx={{ minWidth: 0, flex: { xs: '1 1 100%', sm: 1 } }}>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                  <Typography sx={{ fontWeight: 700 }}>{item.symbol}</Typography>
                  {item.held && <PastelChip tone="sky">{t.watchlist.held}</PastelChip>}
                </Stack>
                <Typography variant="caption" color="text.secondary" noWrap component="div">
                  {item.name}
                </Typography>
                {item.note && (
                  <Typography variant="caption" color="text.secondary" component="div" sx={{ fontStyle: 'italic', overflowWrap: 'anywhere' }}>
                    “{item.note}”
                  </Typography>
                )}
              </Box>
              <Box sx={{ textAlign: { xs: 'left', sm: 'right' }, minWidth: 96, ml: { xs: '0 !important', sm: 1.5 } }}>
                <Typography className="tnum" variant="body2" sx={{ fontWeight: 600 }}>
                  {item.price !== null ? formatMoney(item.price, { currency: item.currency }) : t.noPrice}
                </Typography>
                {item.dayChangePct !== null && <DeltaChip value={item.dayChangePct} />}
              </Box>
              <Box sx={{ textAlign: 'right', minWidth: 96 }}>
                <Typography variant="caption" color="text.secondary" component="div">
                  {t.watchlist.targetBuy}
                </Typography>
                <Typography className="tnum" variant="body2" sx={{ fontWeight: 600 }}>
                  {item.targetBuyPrice !== null ? formatMoney(item.targetBuyPrice, { currency: item.currency }) : '–'}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'flex-end', flex: { xs: '1 1 auto', sm: '0 0 auto' }, minWidth: { sm: 140 } }}>
                <Distance item={item} t={t} />
              </Box>
              <Stack direction="row">
                <Tooltip title={t.edit}>
                  <IconButton size="small" aria-label={`${t.edit} ${item.symbol}`} onClick={() => setEditing(item)}>
                    <EditRoundedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
                <Tooltip title={t.delete}>
                  <IconButton size="small" aria-label={`${t.delete} ${item.symbol}`} onClick={() => remove(item)}>
                    <DeleteOutlineRoundedIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              </Stack>
            </Stack>
          ))}
        </SectionCard>
      )}
      {editing !== undefined && <WatchDialog key={editing?.id ?? 'new'} item={editing} onClose={() => setEditing(undefined)} />}
    </Stack>
  )
}
