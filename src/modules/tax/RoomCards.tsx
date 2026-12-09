import Box from '@mui/material/Box'
import Divider from '@mui/material/Divider'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import type { RoomView } from '@/server/tax'
import { pastel } from '@/theme/tokens'
import { EmptyState, KeyValue, LinkButton, Money, PastelChip, SectionCard } from '@/ui'
import { fundTypeTone, groupLabel, holdingRuleText } from './labels'
import { taxMessages } from './messages'
import { Glyph } from '@/ui/Glyph'

/** Two-part bar: what is already bought against the cap, with an optional plan marker. */
function RoomBar({ usedPct, planPct, tone }: { usedPct: number; planPct: number | null; tone: keyof typeof pastel }) {
  const clamp = (v: number) => Math.max(0, Math.min(100, v))
  return (
    <Box sx={{ position: 'relative', height: 10, borderRadius: 999, bgcolor: pastel[tone].bg, overflow: 'visible' }} aria-hidden>
      <Box sx={{ width: `${clamp(usedPct)}%`, height: '100%', borderRadius: 999, bgcolor: pastel[tone].main, minWidth: usedPct > 0 ? 6 : 0 }} />
      {planPct !== null && planPct > 0 && (
        <Box
          sx={{
            position: 'absolute',
            top: -3,
            left: `calc(${clamp(planPct)}% - 1px)`,
            width: 2,
            height: 16,
            borderRadius: 1,
            bgcolor: pastel[tone].fg,
          }}
        />
      )}
    </Box>
  )
}

/** TAX-02: "ซื้อได้อีก X บาท ประหยัดภาษีได้ประมาณ Y บาท" per fund type. */
export async function RoomCards({ rooms }: { rooms: RoomView[] }) {
  const t = await getT(taxMessages)
  if (rooms.length === 0) {
    return (
      <SectionCard>
        <EmptyState
          compact
          icon="🗂️"
          title={t.roomsEmpty}
          action={
            <LinkButton href={routes.taxConfig()} variant="outlined" size="small">
              {t.roomsEmptyCta}
            </LinkButton>
          }
        />
      </SectionCard>
    )
  }
  const order = rooms.map((r) => r.fundType)
  return (
    <Grid container spacing={2}>
      {rooms.map((r) => {
        const tone = fundTypeTone(r.fundType, order)
        const total = r.deductible + r.room
        const planPct = r.planTarget > 0 && total > 0 ? (Math.min(r.planTarget, total) / total) * 100 : null
        const planMissing = Math.max(0, Math.min(r.planTarget, r.bought + r.room) - r.bought)
        return (
          <Grid key={r.fundType} size={{ xs: 12, md: rooms.length === 1 ? 12 : 6 }}>
            <SectionCard sx={{ height: '100%' }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
                <Typography variant="h6" component="h3" sx={{ minWidth: 0 }}>
                  {r.label}
                </Typography>
                {r.groupCapKey && <PastelChip tone="lilac">{groupLabel(r.groupCapKey, t)}</PastelChip>}
              </Stack>

              <Typography variant="caption" color="text.secondary">
                {r.room > 0 ? t.roomBuyMore : t.roomFull}
              </Typography>
              <Typography component="div" sx={{ fontSize: '1.9rem', fontWeight: 700, lineHeight: 1.2 }}>
                <Money value={r.room} dp={0} />
              </Typography>
              {r.room > 0 && (
                <Typography variant="body2" sx={{ color: 'var(--pt-gain)', fontWeight: 600, mt: 0.25 }}>
                  {t.roomSaving} <Money value={r.saving} dp={0} />
                </Typography>
              )}

              <Box sx={{ mt: 2 }}>
                <RoomBar usedPct={r.usedPct} planPct={planPct} tone={tone} />
                <Stack direction="row" sx={{ justifyContent: 'space-between', mt: 0.75 }}>
                  <Typography variant="caption" color="text.secondary">
                    {t.roomBoughtOf} <Money value={r.bought} dp={0} />
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {t.roomCap} <Money value={total} dp={0} />
                  </Typography>
                </Stack>
              </Box>

              <Divider sx={{ my: 1.5 }} />
              <KeyValue
                label={t.roomCap}
                value={
                  r.pctCap === null && r.thbCap === null ? (
                    t.roomNoCap
                  ) : (
                    <>
                      {r.pctCap !== null && (
                        <>
                          {t.roomCapPct(r.pctCap)} = <Money value={r.pctCapAmount} dp={0} />
                        </>
                      )}
                      {r.pctCap !== null && r.thbCap !== null && ' · '}
                      {r.thbCap !== null && (
                        <>
                          {t.roomCapThb} <Money value={r.thbCap} dp={0} private={false} />
                        </>
                      )}
                    </>
                  )
                }
              />
              {r.groupCapKey && r.groupCap !== null && (
                <KeyValue
                  label={t.roomGroup(groupLabel(r.groupCapKey, t))}
                  value={
                    <>
                      {t.roomGroupUsed} <Money value={r.groupUsed} dp={0} /> / <Money value={r.groupCap} dp={0} private={false} />
                    </>
                  }
                />
              )}
              {r.room > 0 && <KeyValue label={t.roomLimit} value={t[`limit${r.limitedBy}`]} />}
              {r.planTarget > 0 && (
                <KeyValue
                  label={t.roomPlan}
                  value={
                    <>
                      <Money value={r.planTarget} dp={0} />{' '}
                      {planMissing > 0 ? (
                        <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400 }}>
                          ({t.roomPlanMissing} <Money value={planMissing} dp={0} />)
                        </Box>
                      ) : (
                        <PastelChip tone="mint">{t.roomPlanDone}</PastelChip>
                      )}
                    </>
                  }
                />
              )}
              {r.excess > 0 && <KeyValue label={t.roomExcess} value={<Money value={r.excess} dp={0} />} />}
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                <Glyph icon="🔒" /> {t.roomHolding}: {holdingRuleText(r.holdingRule, t)}
                {r.continuityNote ? ` · ${r.continuityNote}` : ''}
              </Typography>
            </SectionCard>
          </Grid>
        )
      })}
    </Grid>
  )
}
