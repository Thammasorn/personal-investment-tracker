'use client'
/**
 * Sub-page link card (NOTE-02). props: { pageId }. Title / icon are NOT stored in the document: renames show
 * everywhere, and trashed / missing pages show a text state (never colour only).
 */
import { createReactBlockSpec } from '@blocknote/react'
import { useRouter } from 'next/navigation'
import type { JSX } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { DEFAULT_PAGE_ICON } from '../../lib/icons'
import { notesMessages } from '../../messages'
import { subpageConfig } from '../block-configs'
import { usePageRef } from '../useNoteRef'
import { Glyph } from '@/ui/Glyph'

function SubpageCard({ pageId }: { pageId: string }): JSX.Element {
  const ref = usePageRef(pageId)
  const router = useRouter()
  const m = useT(notesMessages)
  const t = m.editor.subpage
  const ok = ref.status === 'ok'
  const label = ref.status === 'ok' ? ref.title || m.untitled : ref.status === 'deleted' ? t.deleted : ref.status === 'missing' ? t.missing : ref.status === 'creating' ? t.creating : t.loading
  const href = routes.note(pageId)
  return (
    <a
      className={`subpage-card subpage-${ref.status}`}
      data-status={ref.status}
      href={ok ? href : undefined}
      contentEditable={false}
      draggable={false}
      aria-disabled={!ok}
      onClick={(e) => {
        e.preventDefault()
        if (ok) router.push(href)
      }}
    >
      <span className="subpage-icon" aria-hidden>
        <Glyph icon={ref.status === 'ok' ? (ref.icon ?? DEFAULT_PAGE_ICON) : DEFAULT_PAGE_ICON} />
      </span>
      <span className="subpage-title">{label}</span>
    </a>
  )
}

export const createSubpageBlock = createReactBlockSpec(subpageConfig, {
  render: ({ block }) => <SubpageCard pageId={block.props.pageId} />,
  // Copy to other apps / HTML export: a plain link (hook-free). Internal copy keeps the block exactly.
  toExternalHTML: ({ block }) => <a href={routes.note(block.props.pageId)}>{routes.note(block.props.pageId)}</a>,
})
