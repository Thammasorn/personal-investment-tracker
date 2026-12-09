import Box from '@mui/material/Box'
import type { ReactNode } from 'react'

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        p: 2,
        background: 'radial-gradient(900px 520px at 12% 0%, var(--pt-accent-bg), transparent 60%), radial-gradient(800px 500px at 100% 100%, var(--pt-grey-bg), transparent 55%), var(--pt-bg)',
      }}
    >
      {children}
    </Box>
  )
}
