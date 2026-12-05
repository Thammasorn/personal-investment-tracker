'use client'
import CssBaseline from '@mui/material/CssBaseline'
import { ThemeProvider } from '@mui/material/styles'
import { AppRouterCacheProvider } from '@mui/material-nextjs/v16-appRouter'
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs'
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import 'dayjs/locale/th'
import { useState, type ReactNode } from 'react'
import { Toaster } from 'sonner'
import type { Locale } from '@/domain/enums'
import { LocaleProvider } from '@/i18n/client'
import { ServiceWorkerRegister } from '@/modules/settings/ServiceWorkerRegister'
import { theme } from '@/theme/theme'
import { ConfirmProvider } from '@/ui/ConfirmDialog'
import { PrivacyProvider } from '@/ui/PrivacyProvider'

export type ThemeMode = 'light' | 'dark' | 'system'

export function Providers({
  locale,
  mode,
  privacy,
  children,
}: {
  locale: Locale
  mode: ThemeMode
  privacy: boolean
  children: ReactNode
}) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } } }),
  )
  return (
    <AppRouterCacheProvider options={{ key: 'mui', enableCssLayer: true }}>
      <ThemeProvider theme={theme} defaultMode={mode} storageManager={null}>
        <CssBaseline />
        <QueryClientProvider client={queryClient}>
          <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale={locale}>
            <LocaleProvider locale={locale}>
              <PrivacyProvider initial={privacy}>
                <ConfirmProvider>
                  {children}
                  <ServiceWorkerRegister />
                  <Toaster position="top-center" richColors closeButton toastOptions={{ style: { borderRadius: 14 } }} />
                </ConfirmProvider>
              </PrivacyProvider>
            </LocaleProvider>
          </LocalizationProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </AppRouterCacheProvider>
  )
}
