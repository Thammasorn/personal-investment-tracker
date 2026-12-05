'use client'
/**
 * The page editor entry the page screen renders. BlockNote needs `window`, so PageEditor is a client-only dynamic
 * chunk (`ssr: false` is only allowed inside a Client Component). An error boundary keeps a crashing editor from
 * unmounting the page.
 */
import Skeleton from '@mui/material/Skeleton'
import Stack from '@mui/material/Stack'
import dynamic from 'next/dynamic'
import type { JSX } from 'react'
import { useT } from '@/i18n/client'
import { notesMessages } from '../messages'
import { EditorErrorBoundary } from './EditorErrorBoundary'
import type { PageEditorProps } from './PageEditor' // type-only: stays out of this chunk

const PageEditor = dynamic(() => import('./PageEditor'), {
  ssr: false,
  loading: () => (
    <Stack spacing={1.25} sx={{ px: 'var(--note-gutter, 48px)', py: 1 }} data-testid="editor-skeleton">
      <Skeleton variant="text" width="72%" height={28} />
      <Skeleton variant="text" width="94%" height={28} />
      <Skeleton variant="text" width="58%" height={28} />
    </Stack>
  ),
})

export function EditorClient(props: PageEditorProps): JSX.Element {
  const t = useT(notesMessages).editor.crashed
  // keyed by the page id: in-app navigation never reuses one page's editor state
  return (
    <EditorErrorBoundary key={props.pageId} messages={t}>
      <PageEditor {...props} />
    </EditorErrorBoundary>
  )
}
