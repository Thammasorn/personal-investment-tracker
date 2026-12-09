import { PortfolioList } from '@/modules/portfolio/PortfolioList'
import { getPortfolioInsights } from '@/server/portfolio/insights'
import { getPortfolioListData } from '@/server/portfolio/portfolios'
import { requireUser } from '@/server/session'

export const metadata = { title: 'พอร์ตลงทุน' }

/** PORT-01: every portfolio with value, P&L, period changes, status and a sparkline — plus the overview of all of them together. */
export default async function PortfoliosPage() {
  const user = await requireUser()
  const [data, insights] = await Promise.all([getPortfolioListData(user.id), getPortfolioInsights(user.id)])
  return <PortfolioList data={data} insights={insights} />
}
