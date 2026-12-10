import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { epsSurprisePct } from '@/domain/company-events'
import { diffDays, todayBkk } from '@/domain/dates'
import { getLocale, getT } from '@/i18n/server'
import { formatDate, formatNumber } from '@/lib/format'
import type { InstrumentRow } from '@/server/market'
import { getCompanyCalendar } from '@/server/market/company-events'
import { KeyValue, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { DeltaChip } from '@/ui/Money'
import { portfolioMessages } from './messages'

const LISTED = new Set(['US', 'SET', 'MAI'])

/**
 * Next results date and the next dividend of a listed stock / ETF (MKT-03, MKT-05). Earnings
 * come from FMP (`meta.earnings`), dividends from the stored events (Yahoo + FMP pay dates).
 * Renders nothing when neither is known.
 */
export async function CompanyCalendarCard({ instrument }: { instrument: InstrumentRow }) {
  if (!LISTED.has(instrument.market)) return null
  const today = todayBkk()
  const [t, locale, cal] = await Promise.all([getT(portfolioMessages), getLocale(), getCompanyCalendar(instrument, today)])
  const { next, last, fetchedAt } = cal.earnings
  const div = cal.nextDividend
  const notCovered = instrument.market === 'US' && instrument.assetClass === 'EQUITY' && instrument.meta.fmp?.unsupported === true
  if (!next && !last && !div && !notCovered) return null

  const eps = (v: number) => formatNumber(v, 2)
  const surprise = last ? epsSurprisePct(last) : null

  return (
    <SectionCard id="company-calendar" title={t.ccTitle} subtitle={t.ccSubtitle}>
      <Box sx={{ '& > *:not(:last-child)': { borderBottom: 1, borderColor: 'divider' } }}>
        {(next || last) && (
          <KeyValue
            label={t.ccNextEarnings}
            value={
              next ? (
                <Stack sx={{ alignItems: 'flex-end' }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }} className="tnum">
                    {formatDate(next.date, locale, 'long')}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {t.ccInDays(diffDays(today, next.date))}
                    {next.epsEstimated !== null && ` · ${t.ccEpsEstimate(eps(next.epsEstimated))}`}
                  </Typography>
                </Stack>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  {t.ccNoNextEarnings}
                </Typography>
              )
            }
          />
        )}
        {last && (
          <KeyValue
            label={t.ccLastEarnings}
            value={
              <Stack sx={{ alignItems: 'flex-end' }}>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                  {surprise !== null && <PastelChip tone={surprise >= 0 ? 'mint' : 'coral'}>{surprise >= 0 ? t.ccBeat : t.ccMiss}</PastelChip>}
                  {surprise !== null && <DeltaChip value={surprise} dp={1} />}
                </Stack>
                <Typography variant="caption" color="text.secondary" className="tnum">
                  {formatDate(last.date, locale)} ·{' '}
                  {last.epsActual !== null && last.epsEstimated !== null
                    ? t.ccEpsVs(eps(last.epsActual), eps(last.epsEstimated))
                    : last.epsActual !== null
                      ? t.ccEpsOnly(eps(last.epsActual))
                      : ''}
                </Typography>
              </Stack>
            }
          />
        )}
        {div && (
          <KeyValue
            label={t.ccNextDividend}
            value={
              <Stack sx={{ alignItems: 'flex-end' }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }} className="tnum">
                  {t.ccPerShare(formatNumber(div.amount, div.amount < 1 ? 4 : 2), div.currency)}
                </Typography>
                <Typography variant="caption" color="text.secondary" className="tnum">
                  {t.ccXd(formatDate(div.xdDate, locale))} · {div.payDate ? t.ccPay(formatDate(div.payDate, locale)) : t.ccPayUnknown}
                </Typography>
              </Stack>
            }
          />
        )}
      </Box>
      {notCovered && !next && !last ? (
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5, mb: 0 }}>
          {t.ccNotCovered}
        </Typography>
      ) : (
        fetchedAt && (
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1.5, mb: 0 }}>
            {t.ccSource(formatDate(fetchedAt, locale))}
          </Typography>
        )
      )}
    </SectionCard>
  )
}
