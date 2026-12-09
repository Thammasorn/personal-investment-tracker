'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useState } from 'react'
import { useT } from '@/i18n/client'
import { formatMoney, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import type { ThesisView } from '@/server/watch/thesis'
import { pastel } from '@/theme/tokens'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { watchMessages, type WatchMessages } from './messages'
import { ThesisButtons } from './ThesisButtons'
import { ThesisDialog } from './ThesisDialog'
import { ROLE_TONE, ThesisStatusChip, ThesisSummary } from './ThesisSummary'

function Header({ v, t }: { v: ThesisView; t: WatchMessages }) {
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.75 }}>
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Typography component={Link} href={routes.instrument(v.instrumentId)} sx={{ fontWeight: 700, color: 'text.primary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>
            {v.symbol}
          </Typography>
          {v.thesis && <PastelChip tone={ROLE_TONE[v.thesis.role]}>{t.thesis.roleShort[v.thesis.role]}</PastelChip>}
          {!v.held && <PastelChip tone="grey">{t.thesis.notHeld}</PastelChip>}
          {!v.thesis && v.note && <PastelChip tone="lavender">{t.thesis.note.has}</PastelChip>}
        </Stack>
        <Typography variant="caption" color="text.secondary" noWrap component="div">
          {v.name}
        </Typography>
      </Box>
      <Box sx={{ textAlign: 'right' }}>
        <Typography className="tnum" variant="body2" sx={{ fontWeight: 600 }}>
          {v.price !== null ? formatMoney(v.price, { currency: v.currency }) : '–'}
        </Typography>
        {v.held && (
          <Typography className="tnum" variant="caption" color="text.secondary">
            {t.weight} {formatPct(v.weightOfTotalPct, { dp: 1 })}
          </Typography>
        )}
      </Box>
    </Stack>
  )
}

/** WATCH-01: every held stock / ETF with its short thesis; due reviews first. */
export function ThesisTab({ theses }: { theses: ThesisView[] }) {
  const t = useT(watchMessages)
  const [adding, setAdding] = useState(false)
  const withThesis = theses.filter((v) => v.thesis)
  const without = theses.filter((v) => !v.thesis)

  const addButton = (
    <Button variant="outlined" size="small" startIcon={<AddOutlinedIcon />} onClick={() => setAdding(true)} data-testid="thesis-new">
      {t.thesis.add}
    </Button>
  )

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ justifyContent: 'space-between', alignItems: { xs: 'flex-start', sm: 'center' } }}>
        <Typography variant="body2" color="text.secondary">
          {t.thesis.intro}
        </Typography>
        {addButton}
      </Stack>

      {theses.length === 0 && (
        <SectionCard>
          <EmptyState
            icon="🧭"
            title={t.thesis.emptyTitle}
            description={t.thesis.emptyBody}
            action={
              <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setAdding(true)}>
                {t.thesis.add}
              </Button>
            }
          />
        </SectionCard>
      )}

      {withThesis.length > 0 && (
        <SectionCard title={t.thesis.withThesis} dense>
          {withThesis.map((v) => (
            <Box
              key={v.instrumentId}
              sx={{ px: 2.5, py: 2, borderTop: '1px solid', borderColor: 'divider', ...(v.reviewDue ? { borderLeft: '4px solid', borderLeftColor: pastel.coral.main } : {}) }}
              data-testid="thesis-row"
            >
              <Header v={v} t={t} />
              <Box sx={{ mt: 0.75, mb: 1.5 }}>
                <ThesisStatusChip view={v} t={t} />
              </Box>
              <ThesisSummary view={v} />
              {v.note?.excerpt && (
                <Stack direction="row" spacing={0.75} sx={{ mt: 1.25, color: 'text.secondary' }} data-testid="thesis-note-excerpt">
                  <ArticleOutlinedIcon sx={{ fontSize: 16, mt: '3px', flexShrink: 0 }} />
                  <Typography variant="body2" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>
                    {v.note.excerpt}
                  </Typography>
                </Stack>
              )}
              <Box sx={{ mt: 1.5 }}>
                <ThesisButtons view={v} />
              </Box>
            </Box>
          ))}
        </SectionCard>
      )}
      {without.length > 0 && (
        <SectionCard title={t.thesis.withoutThesis} subtitle={t.thesis.withoutHelp} tone="butter">
          <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: '1fr 1fr 1fr' } }}>
            {without.map((v) => (
              <Paper key={v.instrumentId} variant="outlined" sx={{ p: 1.75, display: 'flex', flexDirection: 'column', gap: 1.25 }} data-testid="thesis-missing">
                <Header v={v} t={t} />
                <Box>
                  <ThesisButtons view={v} addVariant="outlined" />
                </Box>
              </Paper>
            ))}
          </Box>
        </SectionCard>
      )}

      {adding && <ThesisDialog open onClose={() => setAdding(false)} target={null} thesis={null} />}
    </Stack>
  )
}
