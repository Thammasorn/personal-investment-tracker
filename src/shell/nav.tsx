import AutoAwesomeRoundedIcon from '@mui/icons-material/AutoAwesomeRounded'
import BarChartRoundedIcon from '@mui/icons-material/BarChartRounded'
import ChecklistRoundedIcon from '@mui/icons-material/ChecklistRounded'
import EditNoteRoundedIcon from '@mui/icons-material/EditNoteRounded'
import FlagRoundedIcon from '@mui/icons-material/FlagRounded'
import HomeRoundedIcon from '@mui/icons-material/HomeRounded'
import NotificationsRoundedIcon from '@mui/icons-material/NotificationsRounded'
import PieChartRoundedIcon from '@mui/icons-material/PieChartRounded'
import ReceiptLongRoundedIcon from '@mui/icons-material/ReceiptLongRounded'
import SavingsRoundedIcon from '@mui/icons-material/SavingsRounded'
import SettingsRoundedIcon from '@mui/icons-material/SettingsRounded'
import SpaRoundedIcon from '@mui/icons-material/SpaRounded'
import TaskAltRoundedIcon from '@mui/icons-material/TaskAltRounded'
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded'
import type { ReactNode } from 'react'
import { routes } from '@/lib/routes'
import type { PastelName } from '@/theme/tokens'

export type NavKey =
  | 'home'
  | 'inbox'
  | 'portfolios'
  | 'transactions'
  | 'watch'
  | 'goals'
  | 'tax'
  | 'buckets'
  | 'ai'
  | 'notes'
  | 'review'
  | 'reports'
  | 'alerts'
  | 'settings'

export type NavItem = { key: NavKey; href: string; icon: ReactNode; tone: PastelName; match: string[] }
export type NavGroup = { key: 'daily' | 'invest' | 'plan' | 'think' | 'system'; items: NavItem[] }

export const NAV_GROUPS: NavGroup[] = [
  {
    key: 'daily',
    items: [
      { key: 'home', href: routes.home(), icon: <HomeRoundedIcon />, tone: 'lavender', match: ['/'] },
      { key: 'inbox', href: routes.inbox(), icon: <TaskAltRoundedIcon />, tone: 'coral', match: ['/inbox'] },
    ],
  },
  {
    key: 'invest',
    items: [
      { key: 'portfolios', href: routes.portfolios(), icon: <PieChartRoundedIcon />, tone: 'sky', match: ['/portfolios', '/instruments'] },
      { key: 'transactions', href: routes.transactions(), icon: <ReceiptLongRoundedIcon />, tone: 'grey', match: ['/transactions'] },
      { key: 'watch', href: routes.watch(), icon: <VisibilityRoundedIcon />, tone: 'pink', match: ['/watch'] },
    ],
  },
  {
    key: 'plan',
    items: [
      { key: 'goals', href: routes.goals(), icon: <FlagRoundedIcon />, tone: 'mint', match: ['/goals', '/strategy'] },
      { key: 'tax', href: routes.tax(), icon: <SpaRoundedIcon />, tone: 'butter', match: ['/tax'] },
      { key: 'buckets', href: routes.buckets(), icon: <SavingsRoundedIcon />, tone: 'peach', match: ['/buckets'] },
    ],
  },
  {
    key: 'think',
    items: [
      { key: 'ai', href: routes.ai(), icon: <AutoAwesomeRoundedIcon />, tone: 'lilac', match: ['/ai'] },
      { key: 'notes', href: routes.notes(), icon: <EditNoteRoundedIcon />, tone: 'butter', match: ['/notes'] },
      { key: 'review', href: routes.review(), icon: <ChecklistRoundedIcon />, tone: 'mint', match: ['/review'] },
      { key: 'reports', href: routes.reports(), icon: <BarChartRoundedIcon />, tone: 'sky', match: ['/reports'] },
    ],
  },
  {
    key: 'system',
    items: [
      { key: 'alerts', href: routes.alerts(), icon: <NotificationsRoundedIcon />, tone: 'peach', match: ['/alerts'] },
      { key: 'settings', href: routes.settings(), icon: <SettingsRoundedIcon />, tone: 'grey', match: ['/settings'] },
    ],
  },
]

export function isActive(item: NavItem, pathname: string): boolean {
  return item.match.some((m) => (m === '/' ? pathname === '/' : pathname === m || pathname.startsWith(`${m}/`)))
}
