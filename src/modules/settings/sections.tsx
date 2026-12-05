import AutoAwesomeRoundedIcon from '@mui/icons-material/AutoAwesomeRounded'
import DnsRoundedIcon from '@mui/icons-material/DnsRounded'
import FolderSharedRoundedIcon from '@mui/icons-material/FolderSharedRounded'
import InfoRoundedIcon from '@mui/icons-material/InfoRounded'
import LockRoundedIcon from '@mui/icons-material/LockRounded'
import NotificationsRoundedIcon from '@mui/icons-material/NotificationsRounded'
import PersonRoundedIcon from '@mui/icons-material/PersonRounded'
import SpaRoundedIcon from '@mui/icons-material/SpaRounded'
import SpeedRoundedIcon from '@mui/icons-material/SpeedRounded'
import TuneRoundedIcon from '@mui/icons-material/TuneRounded'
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
  { key: 'profile', group: 'you', href: routes.settingsProfile(), icon: <PersonRoundedIcon />, tone: 'lavender' },
  { key: 'risk', group: 'you', href: routes.settingsRisk(), icon: <SpeedRoundedIcon />, tone: 'pink' },
  { key: 'security', group: 'you', href: routes.settingsSecurity(), icon: <LockRoundedIcon />, tone: 'mint' },
  { key: 'thresholds', group: 'rules', href: routes.settingsThresholds(), icon: <TuneRoundedIcon />, tone: 'sky' },
  { key: 'alerts', group: 'rules', href: routes.alerts(), icon: <NotificationsRoundedIcon />, tone: 'peach', external: true },
  { key: 'taxConfig', group: 'rules', href: routes.taxConfig(), icon: <SpaRoundedIcon />, tone: 'butter', external: true },
  { key: 'tokens', group: 'connections', href: routes.settingsTokens(), icon: <AutoAwesomeRoundedIcon />, tone: 'lilac' },
  { key: 'system', group: 'connections', href: routes.settingsSystem(), icon: <DnsRoundedIcon />, tone: 'grey' },
  { key: 'data', group: 'app', href: routes.settingsData(), icon: <FolderSharedRoundedIcon />, tone: 'coral' },
  { key: 'about', group: 'app', href: routes.settingsAbout(), icon: <InfoRoundedIcon />, tone: 'lavender' },
]

export const SETTINGS_GROUPS: readonly SettingsGroupKey[] = ['you', 'rules', 'connections', 'app']
