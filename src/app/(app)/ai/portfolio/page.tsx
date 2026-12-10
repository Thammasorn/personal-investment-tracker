import { portfolioRefs } from '@/domain/ai-report'
import AskAiCard from '@/modules/ai/AskAiCard'
import { PortfolioLevelsView } from '@/modules/ai/PortfolioLevelsView'
import { getLatestAllocationReview } from '@/server/ai/reports'
import { getValuation } from '@/server/core/valuation'
import { requireUser } from '@/server/session'
import { getExposure } from '@/server/watch/exposure'

export const metadata = { title: 'ภาพรวมพอร์ตทีละชั้น' }
export const dynamic = 'force-dynamic'

/** AI-15 (proposed) / WATCH-04: exposure level by level (`?pf=<portfolioId>`), the AI's view and the rotation plan. */
export default async function AiPortfolioPage({ searchParams }: { searchParams: Promise<{ pf?: string }> }) {
  const user = await requireUser()
  const { pf } = await searchParams
  const valuation = await getValuation(user.id)
  const [overview, review] = await Promise.all([getExposure(user.id, { valuation }), getLatestAllocationReview(user.id)])
  const refs = Object.fromEntries(portfolioRefs(valuation.portfolios))
  const selected = pf && overview.portfolios.some((p) => p.id === pf) ? pf : null
  // AI-18: a question here is about every portfolio together, or about the one that is selected
  const askAi = selected ? <AskAiCard scope="PORTFOLIO" scopeId={selected} disclaimer={false} /> : <AskAiCard scope="ALLOCATION" disclaimer={false} />
  return <PortfolioLevelsView overview={overview} review={review} selected={selected} refs={refs} askAi={askAi} />
}
