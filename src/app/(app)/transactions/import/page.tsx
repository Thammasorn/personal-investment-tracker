import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined'
import Box from '@mui/material/Box'
import { getT } from '@/i18n/server'
import { routes } from '@/lib/routes'
import { ImportWizard } from '@/modules/portfolio/ImportWizard'
import { portfolioMessages } from '@/modules/portfolio/messages'
import { listImportBatches, listMappings } from '@/server/portfolio/import'
import { listPortfolioOptions } from '@/server/portfolio/portfolios'
import { requireUser } from '@/server/session'
import { LinkButton, PageHeader, PastelIcon } from '@/ui'

export const metadata = { title: 'นำเข้า CSV' }

/** PORT-06: CSV import wizard + history of import batches (undo). */
export default async function ImportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser()
  const sp = await searchParams
  const wanted = Array.isArray(sp.portfolioId) ? sp.portfolioId[0] : sp.portfolioId
  const [t, portfolios, mappings, batches] = await Promise.all([
    getT(portfolioMessages),
    listPortfolioOptions(user.id),
    listMappings(user.id),
    listImportBatches(user.id),
  ])
  const defaultPortfolioId = portfolios.some((p) => p.id === wanted) ? wanted! : null
  return (
    <>
      <LinkButton
        href={defaultPortfolioId ? routes.portfolio(defaultPortfolioId) : routes.transactions()}
        size="small"
        color="inherit"
        startIcon={<ArrowBackOutlinedIcon sx={{ fontSize: 16 }} />}
        sx={{ mb: 1, ml: -1, color: 'text.secondary', fontWeight: 500 }}
      >
        {defaultPortfolioId ? portfolios.find((p) => p.id === defaultPortfolioId)?.name : t.txTitle}
      </LinkButton>
      {/* the icon sits on the title line (PageHeader centres `icon` against title + a three-line subtitle on phones) */}
      <PageHeader
        title={
          <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1.5 }}>
            <PastelIcon tone="sky" size={40}>
              📥
            </PastelIcon>
            {t.impTitle}
          </Box>
        }
        subtitle={t.impSubtitle}
      />
      <ImportWizard portfolios={portfolios} mappings={mappings} batches={batches} defaultPortfolioId={defaultPortfolioId} />
    </>
  )
}
