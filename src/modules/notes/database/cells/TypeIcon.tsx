'use client'
/** The column type icon (decorative — the type name is always given as text or as the accessible name next to it). */
import ArrowDropDownCircleOutlined from '@mui/icons-material/ArrowDropDownCircleOutlined'
import BoltOutlined from '@mui/icons-material/BoltOutlined'
import CalendarTodayOutlined from '@mui/icons-material/CalendarTodayOutlined'
import CheckBoxOutlined from '@mui/icons-material/CheckBoxOutlined'
import ChecklistOutlined from '@mui/icons-material/ChecklistOutlined'
import LinkOutlined from '@mui/icons-material/LinkOutlined'
import Notes from '@mui/icons-material/Notes'
import Numbers from '@mui/icons-material/Numbers'
import ShowChartOutlined from '@mui/icons-material/ShowChartOutlined'
import TextFields from '@mui/icons-material/TextFields'
import type { SvgIconComponent } from '@mui/icons-material'
import type { JSX } from 'react'
import type { DbColumnType } from '@/domain/note-db/types'

const ICONS: Record<DbColumnType, SvgIconComponent> = {
  TITLE: TextFields,
  TEXT: Notes,
  NUMBER: Numbers,
  SELECT: ArrowDropDownCircleOutlined,
  MULTI_SELECT: ChecklistOutlined,
  DATE: CalendarTodayOutlined,
  CHECKBOX: CheckBoxOutlined,
  URL: LinkOutlined,
  INSTRUMENT: ShowChartOutlined,
  LIVE: BoltOutlined,
}

/** Types offered by "+ column" and "เปลี่ยนชนิด" (TITLE is fixed; LIVE has its own "add live data" item). */
export const USER_COLUMN_TYPES: readonly Exclude<DbColumnType, 'TITLE' | 'LIVE'>[] = [
  'TEXT',
  'NUMBER',
  'SELECT',
  'MULTI_SELECT',
  'DATE',
  'CHECKBOX',
  'URL',
  'INSTRUMENT',
]

export function TypeIcon({ type }: { type: DbColumnType }): JSX.Element {
  const Icon = ICONS[type]
  return <Icon aria-hidden="true" fontSize="inherit" data-type-icon={type} />
}
