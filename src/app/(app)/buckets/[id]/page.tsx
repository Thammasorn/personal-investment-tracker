import { notFound } from 'next/navigation'
import { getT } from '@/i18n/server'
import AskAiCard from '@/modules/ai/AskAiCard'
import { BucketDetailView } from '@/modules/buckets/BucketDetailView'
import { bucketMessages } from '@/modules/buckets/messages'
import RelatedNotes from '@/modules/notes/RelatedNotes'
import { getBucketDetail } from '@/server/buckets'
import { AppError } from '@/server/errors'
import { requireUser } from '@/server/session'

/** SINK-02 … SINK-08: one bucket — schedule, placement plan, glide-down, ladder, links. */
export default async function BucketPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ confirm?: string; pay?: string }>
}) {
  const user = await requireUser()
  const [{ id }, query, t] = await Promise.all([params, searchParams, getT(bucketMessages)])
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const detail = await getBucketDetail(user.id, id).catch((err) => {
    if (err instanceof AppError && err.code === 'NOT_FOUND') notFound()
    throw err
  })
  return (
    <BucketDetailView
      detail={detail}
      initialDialog={detail.summary.archived ? null : query.confirm ? 'confirm' : query.pay ? 'pay' : null}
      notes={<RelatedNotes entityType="BUCKET" entityId={id} title={t.notesTitle} />}
      askAi={detail.summary.archived ? null : <AskAiCard scope="BUCKET" scopeId={id} />}
    />
  )
}
