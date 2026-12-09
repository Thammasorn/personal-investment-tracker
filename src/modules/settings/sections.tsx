import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import DnsOutlinedIcon from '@mui/icons-material/DnsOutlined'
import FolderSharedOutlinedIcon from '@mui/icons-material/FolderSharedOutlined'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import NotificationsOutlinedIcon from '@mui/icons-material/NotificationsOutlined'
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined'
import SpaOutlinedIcon from '@mui/icons-material/SpaOutlined'
import SpeedOutlinedIcon from '@mui/icons-material/SpeedOutlined'
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined'
import type { ReactNode } from 'react'
import { routes } from '@/lib/routes'
import type { PastelName } from '@/theme/tokens'
import type { SettingsSectionKey } from './messages'

export type SettingsGroupKey = 'you' | 'rules' | 'connections' | 'app'

export type SettingsSection = {
  key: SettingsSectionKey
  group: SettingsGroupKey
  href: string
  icon: ReactNode
  tone: PastelName
  /** lives outside /settings (another module's page) */
  external?: boolean
}

/** The settings map: one entry per sub-page, used by the hub cards and the desktop sub-nav. */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { key: 'profile', group: 'you', href: routes.settingsProfile(), icon: <PersonOutlinedIcon />, tone: 'lavender' },
  { key: 'risk', group: 'you', href: routes.settingsRisk(), icon: <SpeedOutlinedIcon />, tone: 'pink' },
  { key: 'security', group: 'you', href: routes.settingsSecurity(), icon: <LockOutlinedIcon />, tone: 'mint' },
  { key: 'thresholds', group: 'rules', href: routes.settingsThresholds(), icon: <TuneOutlinedIcon />, tone: 'sky' },
  { key: 'alerts', group: 'rules', href: routes.alerts(), icon: <NotificationsOutlinedIcon />, tone: 'peach', external: true },
  { key: 'taxConfig', group: 'rules', href: routes.taxConfig(), icon: <SpaOutlinedIcon />, tone: 'butter', external: true },
  { key: 'tokens', group: 'connections', href: routes.settingsTokens(), icon: <AutoAwesomeOutlinedIcon />, tone: 'lilac' },
  { key: 'system', group: 'connections', href: routes.settingsSystem(), icon: <DnsOutlinedIcon />, tone: 'grey' },
  { key: 'data', group: 'app', href: routes.settingsData(), icon: <FolderSharedOutlinedIcon />, tone: 'coral' },
  { key: 'about', group: 'app', href: routes.settingsAbout(), icon: <InfoOutlinedIcon />, tone: 'lavender' },
]

export const SETTINGS_GROUPS: readonly SettingsGroupKey[] = ['you', 'rules', 'connections', 'app']
