import { AssetResearchView } from '@/modules/ai/AssetResearchView'
import { listFollowUps } from '@/server/ai/followups'
import { listAssetRows } from '@/server/ai/research'
import { requireUser } from '@/server/session'

export const metadata = { title: 'AI ไล่ดูรายตัว' }
export const dynamic = 'force-dynamic'

/** AI-15 (proposed): daily research of every holding / buy-plan instrument + the AI follow-ups. */
export default async function AiAssetsPage() {
  const user = await requireUser()
  const [{ rows, asOf }, followUps] = await Promise.all([listAssetRows(user.id), listFollowUps(user.id, { status: ['OPEN'] })])
  return <AssetResearchView rows={rows} asOf={asOf} followUps={followUps} />
}
