'use client'
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined'
import Button from '@mui/material/Button'
import GlobalStyles from '@mui/material/GlobalStyles'
import { useT } from '@/i18n/client'
import { reportsMessages } from './messages'

/**
 * RPT-03 (§16): the browser's print dialog is the PDF export ("Save as PDF"). The print
 * stylesheet keeps only the report (`.rpt-print`), in black on white, one card per block.
 */
export function PrintButton() {
  const t = useT(reportsMessages)
  return (
    <>
      <GlobalStyles
        styles={{
          '@media print': {
            '@page': { size: 'A4', margin: '14mm' },
            html: { colorScheme: 'light' },
            'body, main': { background: 'white !important' },
            main: { padding: '0 !important', maxWidth: 'none !important' },
            '.rpt-print, .rpt-print *': { color: 'black !important', boxShadow: 'none !important' },
            '.rpt-print .MuiPaper-root': {
              background: 'white !important',
              border: '1px solid silver !important',
              breakInside: 'avoid',
            },
            '.rpt-print .MuiTableCell-root': { borderColor: 'silver !important', padding: '4px 8px' },
            '.rpt-print .MuiGrid-root': { breakInside: 'avoid' },
            '.rpt-only-print': { display: 'block !important' },
          },
        }}
      />
      <Button variant="contained" className="no-print" startIcon={<PrintOutlinedIcon />} onClick={() => window.print()} data-testid="print-report" sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
        {t.print}
      </Button>
    </>
  )
}
