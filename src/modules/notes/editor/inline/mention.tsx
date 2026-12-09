'use client'
/**
 * Mention chip (NOTE-15). props: { kind: 'page' | 'instrument', id }. The document stores ids only; titles and
 * symbols resolve live. Chips link to `routes.note(id)` / `routes.instrument(id)`.
 */
import { createReactInlineContentSpec } from '@blocknote/react'
import { useRouter } from 'next/navigation'
import type { JSX } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { DEFAULT_PAGE_ICON } from '../../lib/icons'
import { notesMessages } from '../../messages'
import { mentionConfig } from '../block-configs'
import { useInstrumentRef, usePageRef } from '../useNoteRef'
import { Glyph } from '@/ui/Glyph'

function Chip({ href, ok, className, children, title }: { href: string; ok: boolean; className: string; children: React.ReactNode; title?: string }): JSX.Element {
  const router = useRouter()
  return (
    <a
      className={`mention ${className}`}
      href={ok ? href : undefined}
      aria-disabled={!ok}
      title={title}
      onClick={(e) => {
        e.preventDefault()
        if (ok) router.push(href)
      }}
    >
      {children}
    </a>
  )
}

function PageChip({ id }: { id: string }): JSX.Element {
  const ref = usePageRef(id)
  const m = useT(notesMessages)
  const label = ref.status === 'ok' ? ref.title || m.untitled : ref.status === 'deleted' ? m.editor.subpage.deleted : ref.status === 'loading' ? '…' : m.editor.subpage.missing
  return (
    <Chip href={routes.note(id)} ok={ref.status === 'ok'} className="mention-page">
      <Glyph icon={ref.status === 'ok' ? (ref.icon ?? DEFAULT_PAGE_ICON) : DEFAULT_PAGE_ICON} /> {label}
    </Chip>
  )
}

function InstrumentChip({ id }: { id: string }): JSX.Element {
  const ref = useInstrumentRef(id)
  const m = useT(notesMessages)
  const label = ref.status === 'ok' ? ref.symbol : ref.status === 'loading' ? '…' : m.editor.mention.unknownInstrument
  return (
    <Chip href={routes.instrument(id)} ok={ref.status === 'ok'} className="mention-instrument" title={ref.status === 'ok' ? ref.name : undefined}>
      {label}
    </Chip>
  )
}

export const Mention = createReactInlineContentSpec(mentionConfig, {
  render: ({ inlineContent }) => (inlineContent.props.kind === 'instrument' ? <InstrumentChip id={inlineContent.props.id} /> : <PageChip id={inlineContent.props.id} />),
  // Static HTML for copy to other apps (no hooks, no names).
  toExternalHTML: ({ inlineContent }) => (
    <span data-mention-kind={inlineContent.props.kind} data-mention-id={inlineContent.props.id}>{`@${inlineContent.props.id}`}</span>
  ),
})
