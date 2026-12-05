import { PortfolioList } from '@/modules/portfolio/PortfolioList'
import { getPortfolioListData } from '@/server/portfolio/portfolios'
import { requireUser } from '@/server/session'

export const metadata = { title: 'พอร์ตลงทุน' }

/** PORT-01: every portfolio with value, P&L, period changes, status and a sparkline. */
export default async function PortfoliosPage() {
  const user = await requireUser()
  const data = await getPortfolioListData(user.id)
  return <PortfolioList data={data} />
}
