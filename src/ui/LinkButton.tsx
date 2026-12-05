'use client'
import Button, { type ButtonProps } from '@mui/material/Button'
import Link from 'next/link'

export type LinkButtonProps = Omit<ButtonProps<'a'>, 'href' | 'component' | 'ref'> & { href: string }

/** MUI button that navigates with next/link — usable from server components (which cannot pass `component={Link}`). */
export function LinkButton({ href, ...props }: LinkButtonProps) {
  return <Button component={Link} href={href} {...props} />
}
