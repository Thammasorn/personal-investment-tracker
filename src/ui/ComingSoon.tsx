import { EmptyState, PageHeader } from './Cards'

/** Placeholder page body — replaced by the owning module. */
export function ComingSoon({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState icon="🚧" title="กำลังสร้าง" description="หน้านี้อยู่ระหว่างการพัฒนา" />
    </>
  )
}
