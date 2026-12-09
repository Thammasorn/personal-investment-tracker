import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined'
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined'
import Button from '@mui/material/Button'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { InstrumentRow } from '@/server/market'
import type { SecFundFacts } from '@/server/market/providers/sec'
import { getLocale, getT } from '@/i18n/server'
import { formatDate } from '@/lib/format'
import type { PastelName } from '@/theme/tokens'
import { KeyValue, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { portfolioMessages } from './messages'

const isFacts = (v: unknown): v is SecFundFacts =>
  !!v && typeof v === 'object' && typeof (v as SecFundFacts).projId === 'string' && Array.isArray((v as SecFundFacts).specs)

const pctOrUndefined = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const textOrUndefined = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/** SEC risk levels 1–8 on the pastel scale: calm → hot. */
function riskTone(level: number): PastelName {
  if (level <= 3) return 'mint'
  if (level <= 5) return 'butter'
  if (level <= 7) return 'peach'
  return 'coral'
}

/**
 * Fund facts on the instrument page (MKT-04): risk level, tax-saving type, what it invests in,
 * fees and the fund fact sheet. Official SEC Open Data when we have it (`meta.sec`), otherwise
 * the facts Finnomena gave. Renders nothing for a fund without any facts.
 */
export async function FundFactsCard({ instrument }: { instrument: InstrumentRow }) {
  if (instrument.market !== 'TH_FUND') return null
  const [t, locale] = await Promise.all([getT(portfolioMessages), getLocale()])
  const meta = instrument.meta
  const sec = isFacts(meta.sec) ? meta.sec : null

  const riskLevel = sec?.riskLevel ?? instrument.riskLevel ?? undefined
  const feeMgmt = sec ? sec.feeMgmtPct : pctOrUndefined(meta.feeMgmtPct)
  const feeFront = sec ? sec.feeFrontPct : pctOrUndefined(meta.feeFrontPct)
  const feeBack = sec ? sec.feeBackPct : pctOrUndefined(meta.feeBackPct)
  const factSheetUrl = sec?.factSheetUrl ?? textOrUndefined(meta.factSheetUrl)
  const specs = (sec?.specs ?? []).filter((c) => t.ffSpec[c])
  // fee rates: at most two decimals, no trailing zeros (1.5, 2.68, 0.8)
  const pct = (v: number) => String(Number(v.toFixed(2)))

  const hasAnything = sec || riskLevel !== undefined || feeMgmt !== undefined || factSheetUrl
  if (!hasAnything) return null

  return (
    <SectionCard
      title={t.ffTitle}
      subtitle={sec ? t.ffFromSec(sec.asOf ? formatDate(sec.asOf, locale) : null) : t.ffFromProvider}
    >
      {riskLevel !== undefined && (
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 1.5 }}>
          <PastelChip tone={riskTone(riskLevel)} size="medium" sx={{ fontWeight: 700 }}>
            <span className="tnum">{t.ffRiskValue(riskLevel)}</span>
          </PastelChip>
          <Stack sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {t.ffRisk}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {sec?.riskDesc ?? t.ffRiskScale}
            </Typography>
          </Stack>
        </Stack>
      )}

      {specs.length > 0 && (
        <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75, mb: 1 }}>
          {specs.map((c) => (
            <PastelChip key={c} tone={c === 'FED' || c === 'MM' || c === 'GF' ? 'sky' : 'lilac'}>
              {t.ffSpec[c]}
            </PastelChip>
          ))}
        </Stack>
      )}

      {/* row rules via CSS: Stack's `divider` element prop does not survive the server → client boundary */}
      <Box sx={{ '& > *:not(:last-child)': { borderBottom: 1, borderColor: 'divider' } }}>
        {sec?.policyType && <KeyValue label={t.ffPolicy} value={sec.policyType} />}
        {sec?.feederFund && (
          <KeyValue label={t.ffFeeder} value={<Typography variant="body2" sx={{ fontWeight: 500, maxWidth: 260 }}>{sec.feederFund}</Typography>} />
        )}
        {(sec?.amcTh || instrument.amc) && <KeyValue label={t.ffAmc} value={sec?.amcTh ?? instrument.amc} />}
        {feeMgmt !== undefined && <KeyValue label={t.ffFeeMgmt} value={<span className="tnum">{t.ffPerYear(pct(feeMgmt))}</span>} />}
        {feeFront !== undefined && <KeyValue label={t.ffFeeFront} value={<span className="tnum">{t.ffOnce(pct(feeFront))}</span>} />}
        {feeBack !== undefined && <KeyValue label={t.ffFeeBack} value={<span className="tnum">{t.ffOnce(pct(feeBack))}</span>} />}
        {sec?.expenseActualPct !== undefined && (
          <KeyValue
            label={<span title={t.ffExpenseHelp}>{t.ffExpense}</span>}
            value={<span className="tnum">{t.ffOnce(pct(sec.expenseActualPct))}</span>}
          />
        )}
        {sec?.paysDividend !== undefined && <KeyValue label={t.ffDividend} value={sec.paysDividend ? t.ffPays : t.ffNoPay} />}
      </Box>

      {(factSheetUrl || sec?.prospectusUrl) && (
        <Stack direction="row" spacing={1} sx={{ mt: 2, flexWrap: 'wrap', rowGap: 1 }}>
          {factSheetUrl && (
            <Button
              href={factSheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              variant="outlined"
              size="small"
              startIcon={<DescriptionOutlinedIcon />}
              endIcon={<OpenInNewOutlinedIcon sx={{ fontSize: 14 }} />}
            >
              {t.ffFactSheet}
            </Button>
          )}
          {sec?.prospectusUrl && (
            <Button
              href={sec.prospectusUrl}
              target="_blank"
              rel="noopener noreferrer"
              size="small"
              color="inherit"
              endIcon={<OpenInNewOutlinedIcon sx={{ fontSize: 14 }} />}
            >
              {t.ffProspectus}
            </Button>
          )}
        </Stack>
      )}
    </SectionCard>
  )
}
