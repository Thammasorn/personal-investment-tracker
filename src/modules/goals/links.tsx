'use client'
import Box, { type BoxProps } from '@mui/material/Box'
import Paper, { type PaperProps } from '@mui/material/Paper'
import Typography, { type TypographyProps } from '@mui/material/Typography'
import Link from 'next/link'

/*
 * MUI components are client components, so a server component cannot pass `component={Link}`
 * to them. These thin wrappers do it on the client side.
 */
type Href = { href: string }

export function LinkBox({ href, ...props }: Omit<BoxProps<'a'>, 'component' | 'ref'> & Href) {
  return <Box component={Link} href={href} {...props} />
}

export function LinkPaper({ href, ...props }: Omit<PaperProps<'a'>, 'component' | 'ref'> & Href) {
  return <Paper component={Link} href={href} {...props} />
}

export function LinkText({ href, ...props }: Omit<TypographyProps<'a'>, 'component' | 'ref'> & Href) {
  return <Typography component={Link} href={href} {...props} />
}
