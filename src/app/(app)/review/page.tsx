import { ReviewHub } from '@/modules/review/ReviewHub'
import { getReviewStatus, listJournalView, listReviewHistory } from '@/server/review'
import { requireUser } from '@/server/session'

/** Review hub (REV-01 / REV-02 / REV-04): this week's and month's review status, journal, history. */
export default async function ReviewPage() {
  const user = await requireUser()
  const [status, history, journal] = await Promise.all([
    getReviewStatus(user.id),
    listReviewHistory(user.id, 20),
    listJournalView(user.id, {}, 4),
  ])
  return <ReviewHub status={status} history={history} journal={journal} />
}
