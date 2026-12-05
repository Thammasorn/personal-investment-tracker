import type { ReactNode } from 'react'
import { SettingsFrame } from '@/modules/settings/SettingsFrame'

/** Shared frame for every /settings page (including the tokens and system pages of other modules). */
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <SettingsFrame>{children}</SettingsFrame>
}
