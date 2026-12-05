import { OfflineScreen } from '@/modules/settings/OfflineScreen'

export const metadata = { title: 'ออฟไลน์' }

/**
 * NFR-02: fallback the service worker serves when a page is not in the offline cache. Public
 * (no session needed) and free of user data, so it is safe to precache at install time.
 */
export default function OfflinePage() {
  return <OfflineScreen />
}
