'use client'
import TuneRoundedIcon from '@mui/icons-material/TuneRounded'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import { isVolatile } from '@/domain/sinking'
import { useLocale, useT } from '@/i18n/client'
import type { RungView } from '@/server/buckets/types'
import { pastel } from '@/theme/tokens'
import { PastelChip, SectionCard } from '@/ui'
import { rungRange } from './helpers'
import { assetClassList } from './labels'
import { LadderEditorDialog } from './LadderEditorDialog'
import { bucketMessages } from './messages'

/** SINK-03: the time-to-need ladder with the bucket's current position. */
export function LadderCard({ bucketId, ladder, activeIndex, isDefault }: { bucketId: string; ladder: RungView[]; activeIndex: number; isDefault: boolean }) {
  const t = useT(bucketMessages)
  const locale = useLocale()
  const [editing, setEditing] = useState(false)
  // far → near, so the eye travels towards the due date
  const rungs = [...ladder].reverse()
  return (
    <SectionCard
      title={t.ladderTitle}
      subtitle={t.ladderSub}
      sx={{ height: '100%' }}
      action={
        <Button size="small" startIcon={<TuneRoundedIcon />} onClick={() => setEditing(true)}>
          {t.ladderEdit}
        </Button>
      }
    >
      <Stack spacing={1}>
        {rungs.map((r) => {
          const here = r.index === activeIndex
          // BR-06: the nearest rung never shows volatile classes, whatever is stored
          const classes = r.index === 0 || r.maxRiskyPct <= 0 ? r.allowedAssetClasses.filter((c) => !isVolatile(c)) : r.allowedAssetClasses
          const risky = r.index !== 0 && r.maxRiskyPct > 0 && classes.some(isVolatile)
          return (
            <Box
              key={r.index}
              sx={{
                p: 1.5,
                borderRadius: 3,
                border: '2px solid',
                borderColor: here ? pastel.lavender.main : 'transparent',
                bgcolor: here ? pastel.lavender.bg : pastel.grey.bg,
              }}
            >
              <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 0.5 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {rungRange(t, r)}
                  </Typography>
                  {here && <PastelChip tone="lavender">{t.ladderHere}</PastelChip>}
                </Stack>
                <PastelChip tone={risky ? 'peach' : 'sky'}>{risky ? t.rungRiskyUpTo(r.maxRiskyPct) : t.rungSafeOnly}</PastelChip>
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                {t.ladderAllowed} {assetClassList(classes, locale)}
              </Typography>
            </Box>
          )
        })}
        <Typography variant="caption" color="text.secondary">
          {isDefault ? t.ladderDefault : t.ladderCustom}
        </Typography>
      </Stack>
      {editing && <LadderEditorDialog open onClose={() => setEditing(false)} bucketId={bucketId} ladder={ladder} />}
    </SectionCard>
  )
}
