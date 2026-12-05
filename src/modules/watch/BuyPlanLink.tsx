'use client'
import Box, { type BoxProps } from '@mui/material/Box'
import NextLink from 'next/link'

/** Client-side link box for server components (a component cannot be passed as `component` from the server). */
export function BuyPlanLink({ href, children, sx }: { href: string; children: React.ReactNode; sx?: BoxProps['sx'] }) {
  return (
    <Box component={NextLink} href={href} sx={sx}>
      {children}
    </Box>
  )
}
