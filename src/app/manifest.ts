import type { MetadataRoute } from 'next'
import { routes } from '@/lib/routes'

/**
 * Web app manifest (D-02) — served as /manifest.webmanifest. Thai-first like the app; colours
 * are the light pastel surface so the splash screen matches the first paint.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Portracker — วางแผนและติดตามการลงทุน',
    short_name: 'Portracker',
    description: 'วางแผน ติดตาม และทบทวนการลงทุนส่วนตัวในที่เดียว',
    lang: 'th',
    dir: 'ltr',
    start_url: routes.home(),
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#F7F7FB',
    theme_color: '#F7F7FB',
    categories: ['finance', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
    ],
    shortcuts: [
      { name: 'ภาพรวม', short_name: 'ภาพรวม', description: 'สถานะทุกพอร์ตในหน้าเดียว', url: routes.home(), icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
      { name: 'สิ่งที่ต้องทำ', short_name: 'ต้องทำ', description: 'เรื่องที่รอการตัดสินใจ', url: routes.inbox(), icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
      { name: 'โน้ต', short_name: 'โน้ต', description: 'สมุดโน้ตและไอเดียลงทุน', url: routes.notes(), icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] },
    ],
  }
}
