'use client'
import Box from '@mui/material/Box'
import Tooltip from '@mui/material/Tooltip'
import type { ReactNode } from 'react'
import { useT } from '@/i18n/client'
import { uiMessages, type GlossaryKey } from './messages'

/**
 * A finance term the reader may not know: dotted underline, and a one-sentence plain explanation
 * on hover / tap (the glossary lives in `uiMessages.glossary`). Wrap the word where it first
 * appears on a screen — headings and labels, not every mention.
 */
export function Term({ k, children }: { k: GlossaryKey; children: ReactNode }) {
  const t = useT(uiMessages)
  return (
    <Tooltip title={t.glossary[k]} placement="bottom-start" enterTouchDelay={0} leaveTouchDelay={6000}>
      <Box
        component="span"
        tabIndex={0}
        sx={{ textDecoration: 'underline dotted', textUnderlineOffset: '3px', textDecorationColor: 'var(--pt-text-secondary, currentColor)', cursor: 'help' }}
        data-testid={`term-${k}`}
      >
        {children}
      </Box>
    </Tooltip>
  )
}
