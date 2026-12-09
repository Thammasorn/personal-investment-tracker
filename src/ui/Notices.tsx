import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import ScheduleIcon from '@mui/icons-material/ScheduleOutlined'
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { Locale } from '@/domain/enums'
import { formatDate } from '@/lib/format'

const DISCLAIMER = {
  th: 'ข้อมูลจาก AI เป็นข้อมูลประกอบการตัดสินใจเท่านั้น ไม่ใช่คำแนะนำการลงทุนจากผู้ได้รับอนุญาต — คุณเป็นผู้ตัดสินใจเอง',
  en: 'AI output is supporting information only, not licensed investment advice — the decision is yours.',
}

/** AI-08: must be shown on every screen that displays AI output. */
export function AiDisclaimer({ locale = 'th', dense }: { locale?: Locale; dense?: boolean }) {
  return (
    <Stack
      direction="row"
      spacing={1}
      sx={{
        alignItems: 'flex-start',
        p: dense ? 1 : 1.5,
        borderRadius: 3,
        bgcolor: 'var(--pt-lilac-bg)',
        color: 'var(--pt-lilac-fg)',
      }}
    >
      <InfoOutlinedIcon sx={{ fontSize: 18, mt: '2px' }} />
      <Typography variant="caption" sx={{ lineHeight: 1.5 }}>
        {DISCLAIMER[locale]}
      </Typography>
    </Stack>
  )
}

const AS_OF = { th: 'ข้อมูล ณ วันที่', en: 'Data as of' }
const NO_DATA = { th: 'ยังไม่มีข้อมูลราคา', en: 'No price data yet' }

/** MKT-07: always tell the user how fresh the prices are. */
export function DataAsOf({ date, locale = 'th', stale }: { date: string | null | undefined; locale?: Locale; stale?: boolean }) {
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.5,
        fontSize: '0.75rem',
        color: stale ? 'var(--pt-butter-fg)' : 'text.secondary',
        bgcolor: stale ? 'var(--pt-butter-bg)' : 'transparent',
        px: stale ? 1 : 0,
        py: stale ? 0.25 : 0,
        borderRadius: 999,
      }}
    >
      <ScheduleIcon sx={{ fontSize: 14 }} />
      {date ? `${AS_OF[locale]} ${formatDate(date, locale)}` : NO_DATA[locale]}
    </Box>
  )
}
