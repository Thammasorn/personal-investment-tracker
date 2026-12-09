import { getAiViewsFor } from '@/server/ai'
import { getIdeasBoard, listStockIdeas } from '@/server/ideas'
import { requireUser } from '@/server/session'
import AskAiCard from '@/modules/ai/AskAiCard'
import { IdeasView } from '@/modules/ideas/IdeasView'

export const dynamic = 'force-dynamic'

/** Stock ideas (IDEA-01…08): market regime · Claude's ideas · strategy lenses (`?lens=`). */
export default async function IdeasPage() {
  const user = await requireUser()
  const [board, ideas] = await Promise.all([getIdeasBoard(user.id), listStockIdeas(user.id)])
  // facts on the board, Claude's latest call next to them
  const aiViews = Object.fromEntries(await getAiViewsFor(user.id, board.rows.map((r) => ({ instrumentId: r.instrumentId, symbol: r.symbol }))))
  return <IdeasView board={board} ideas={ideas} aiViews={aiViews} askAi={<AskAiCard scope="IDEAS" />} />
}
