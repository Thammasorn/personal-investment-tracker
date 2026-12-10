import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import { todayBkk } from '@/domain/dates'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { AddYearButton, GeneralRulesCard, VerifyCard } from '@/modules/tax/ConfigEditor'
import { NoConfigCard } from '@/modules/tax/ConfigNotices'
import { FundRulesEditor } from '@/modules/tax/FundRulesEditor'
import { parseTaxYear } from '@/modules/tax/labels'
import { taxMessages } from '@/modules/tax/messages'
import { YearSwitcher } from '@/modules/tax/YearSwitcher'
import { requireUser } from '@/server/session'
import { getTaxConfig, listTaxYears, toConfigView } from '@/server/tax/config'
import { LinkButton, PageHeader } from '@/ui'

/** TAX-01: the per-tax-year rule editor (`?year=`). Changes take effect on the next read (§13 TAX-02). */
export default async function TaxConfigPage({ searchParams }: { searchParams: Promise<{ year?: string | string[] }> }) {
  const user = await requireUser()
  const currentYear = Number(todayBkk().slice(0, 4))
  const year = parseTaxYear((await searchParams).year, currentYear)
  const [t, cfg, years] = await Promise.all([getT(taxMessages), getTaxConfig(user.id, year), listTaxYears(user.id)])
  const view = cfg ? toConfigView(cfg) : null
  const suggested = Math.max(currentYear, ...years.map((y) => y.taxYear)) + 1

  return (
    <>
      <LinkButton href={routes.tax(year)} size="small" color="inherit" startIcon={<ArrowBackOutlinedIcon />} sx={{ mb: 1, color: 'text.secondary' }} className="no-print">
        {t.backToPlanner}
      </LinkButton>
      <PageHeader
        title={t.cfgTitle(year)}
        subtitle={t.cfgSubtitle}
        actions={
          <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <YearSwitcher year={year} years={years} currentYear={currentYear} target="config" />
            <AddYearButton suggested={suggested} />
          </Stack>
        }
      />
      {!view ? (
        <NoConfigCard year={year} stay="config" />
      ) : (
        <>
          <Grid container spacing={2}>
            <Grid size={12}>
              <VerifyCard view={view} />
            </Grid>
            <Grid size={{ xs: 12, lg: 6 }}>
              <GeneralRulesCard key={`${view.taxYear}:${view.updatedAt}`} view={view} />
            </Grid>
            <Grid size={{ xs: 12, lg: 6 }}>
              <FundRulesEditor view={view} />
            </Grid>
          </Grid>
        </>
      )}
    </>
  )
}
