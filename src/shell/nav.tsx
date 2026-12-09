import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import BarChartOutlinedIcon from '@mui/icons-material/BarChartOutlined'
import ChecklistOutlinedIcon from '@mui/icons-material/ChecklistOutlined'
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined'
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined'
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined'
import LightbulbOutlinedIcon from '@mui/icons-material/LightbulbOutlined'
import PieChartOutlinedIcon from '@mui/icons-material/PieChartOutlined'
import QueryStatsOutlinedIcon from '@mui/icons-material/QueryStatsOutlined'
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined'
import SavingsOutlinedIcon from '@mui/icons-material/SavingsOutlined'
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined'
import SpaOutlinedIcon from '@mui/icons-material/SpaOutlined'
import TaskAltOutlinedIcon from '@mui/icons-material/TaskAltOutlined'
import type { ReactNode } from 'react'
import { routes } from '@/lib/routes'
import type { PastelName } from '@/theme/tokens'

export type NavKey =
  | 'home'
  | 'inbox'
  | 'portfolios'
  | 'transactions'
  | 'watch'
  | 'ideas'
  | 'goals'
  | 'tax'
  | 'buckets'
  | 'ai'
  | 'notes'
  | 'review'
  | 'reports'
  | 'settings'

export type NavItem = { key: NavKey; href: string; icon: ReactNode; tone: PastelName; match: string[] }
export type NavGroup = { key: 'daily' | 'invest' | 'plan' | 'think' | 'system'; items: NavItem[] }

export const NAV_GROUPS: NavGroup[] = [
  {
    key: 'daily',
    items: [
      { key: 'home', href: routes.home(), icon: <HomeOutlinedIcon />, tone: 'lavender', match: ['/'] },
      { key: 'inbox', href: routes.inbox(), icon: <TaskAltOutlinedIcon />, tone: 'coral', match: ['/inbox'] },
    ],
  },
  {
    key: 'invest',
    items: [
      { key: 'portfolios', href: routes.portfolios(), icon: <PieChartOutlinedIcon />, tone: 'sky', match: ['/portfolios', '/instruments'] },
      { key: 'transactions', href: routes.transactions(), icon: <ReceiptLongOutlinedIcon />, tone: 'grey', match: ['/transactions'] },
      { key: 'watch', href: routes.watch(), icon: <QueryStatsOutlinedIcon />, tone: 'pink', match: ['/watch'] },
      { key: 'ideas', href: routes.ideas(), icon: <LightbulbOutlinedIcon />, tone: 'butter', match: ['/ideas'] },
    ],
  },
  {
    key: 'plan',
    items: [
      { key: 'goals', href: routes.goals(), icon: <FlagOutlinedIcon />, tone: 'mint', match: ['/goals', '/strategy'] },
      { key: 'tax', href: routes.tax(), icon: <SpaOutlinedIcon />, tone: 'butter', match: ['/tax'] },
      { key: 'buckets', href: routes.buckets(), icon: <SavingsOutlinedIcon />, tone: 'peach', match: ['/buckets'] },
    ],
  },
  {
    key: 'think',
    items: [
      { key: 'ai', href: routes.ai(), icon: <AutoAwesomeOutlinedIcon />, tone: 'lilac', match: ['/ai'] },
      { key: 'notes', href: routes.notes(), icon: <EditNoteOutlinedIcon />, tone: 'butter', match: ['/notes'] },
      { key: 'review', href: routes.review(), icon: <ChecklistOutlinedIcon />, tone: 'mint', match: ['/review'] },
      { key: 'reports', href: routes.reports(), icon: <BarChartOutlinedIcon />, tone: 'sky', match: ['/reports'] },
    ],
  },
  {
    key: 'system',
    // alerts (notifications, rules, channels) are reached from the bell and from Settings
    items: [{ key: 'settings', href: routes.settings(), icon: <SettingsOutlinedIcon />, tone: 'grey', match: ['/settings', '/alerts'] }],
  },
]

/** What the phone's bottom bar shows; everything else is one tap away under "เพิ่มเติม". */
export const BOTTOM_NAV_KEYS: NavKey[] = ['home', 'inbox', 'portfolios', 'ai']

export function navItem(key: NavKey): NavItem {
  return NAV_GROUPS.flatMap((g) => g.items).find((i) => i.key === key)!
}

export function isActive(item: NavItem, pathname: string): boolean {
  return item.match.some((m) => (m === '/' ? pathname === '/' : pathname === m || pathname.startsWith(`${m}/`)))
}
