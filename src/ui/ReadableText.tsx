import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography, { type TypographyProps } from '@mui/material/Typography'
import { readableBlocks } from '@/domain/ai-text'

/**
 * Long free text from an AI report or an action item (rationale, risks, findings …) laid out for
 * scanning: lines starting with "- " / "•" / "1)" become a list with a bold lead ("ภาพใหญ่: …"),
 * everything else stays a paragraph with its line breaks. Colour is inherited unless given.
 */
export function ReadableText({ text, variant = 'body2', color }: { text: string | null | undefined; variant?: TypographyProps['variant']; color?: TypographyProps['color'] }) {
  const blocks = readableBlocks(text)
  if (blocks.length === 0) return null
  return (
    <Stack spacing={1} sx={{ overflowWrap: 'anywhere' }} data-testid="readable-text">
      {blocks.map((b, i) =>
        b.type === 'paragraph' ? (
          <Typography key={i} variant={variant} color={color} sx={{ whiteSpace: 'pre-line', lineHeight: 1.65 }}>
            {b.text}
          </Typography>
        ) : (
          <Box key={i} component={b.ordered ? 'ol' : 'ul'} sx={{ m: 0, pl: 2.5, display: 'grid', rowGap: 0.75, '& li::marker': { color: 'text.secondary' } }}>
            {b.items.map((it, k) => (
              <Typography key={k} component="li" variant={variant} color={color} sx={{ lineHeight: 1.65, pl: 0.25 }}>
                {it.label && (
                  <Box component="span" sx={{ fontWeight: 700 }}>
                    {it.label}:{' '}
                  </Box>
                )}
                {it.text}
              </Typography>
            ))}
          </Box>
        ),
      )}
    </Stack>
  )
}
