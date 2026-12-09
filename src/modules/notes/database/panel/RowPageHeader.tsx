'use client'
/**
 * The top of a row body opened as a full note page (NOTE-17): "แถวในฐานข้อมูล …" with a link back to the block, the
 * row title (edited through the database, so the table shows it too) and every property. When the row was deleted
 * or its block removed, a note says so and nothing can be edited.
 */
import ArrowBackOutlined from '@mui/icons-material/ArrowBackOutlined'
import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Skeleton from '@mui/material/Skeleton'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { type JSX, useCallback } from 'react'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import type { DbRowRef } from '../../lib/types'
import { useDbApi } from '../data/api'
import { DbApiProvider } from '../data/DbApiProvider'
import { findById } from '../data/optimistic'
import { dbMessages } from '../messages'
import { PanelTitle } from './RowPanel'
import { RowProperties } from './RowProperties'

export function RowPageHeader({ dbRow, canEdit, pageTitle }: { dbRow: DbRowRef; canEdit: boolean; pageTitle: string }): JSX.Element {
  const t = useT(dbMessages)
  const back = `${routes.note(dbRow.hostPageId)}?db=${dbRow.databaseId}&row=${dbRow.rowId}`
  const noop = useCallback(() => {}, [])
  return (
    <Box data-testid="db-row-page">
      <Box
        component={Link}
        href={back}
        sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, mb: 1.5, color: 'text.secondary', textDecoration: 'none', fontSize: '0.875rem', '&:hover': { textDecoration: 'underline' } }}
      >
        <ArrowBackOutlined sx={{ fontSize: 16 }} />
        {t.rowPage.inDatabase(dbRow.databaseTitle || t.untitled)} · {dbRow.hostIcon ? `${dbRow.hostIcon} ` : ''}
        {dbRow.hostTitle}
      </Box>
      {dbRow.gone ? (
        <>
          <Typography component="h1" sx={{ fontSize: '1.75rem', fontWeight: 700, mb: 1 }}>
            {pageTitle || t.table.untitledRow}
          </Typography>
          <Alert severity="info">{t.rowPage.gone}</Alert>
        </>
      ) : (
        <DbApiProvider
          pageId={dbRow.hostPageId}
          databaseId={dbRow.databaseId}
          editable={canEdit}
          onOpenRow={noop}
          loading={<Skeleton variant="rounded" height={120} />}
          notFound={() => <Alert severity="info">{t.rowPage.gone}</Alert>}
        >
          <RowHeaderBody rowId={dbRow.rowId} />
        </DbApiProvider>
      )}
    </Box>
  )
}

function RowHeaderBody({ rowId }: { rowId: string }): JSX.Element {
  const api = useDbApi()
  const t = useT(dbMessages)
  const row = findById(api.db.rows, rowId)
  if (!row) return <Alert severity="info">{t.rowPage.gone}</Alert>
  return (
    <>
      <PanelTitle row={row} />
      <RowProperties row={row} />
    </>
  )
}
