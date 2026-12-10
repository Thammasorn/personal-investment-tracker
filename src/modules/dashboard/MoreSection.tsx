'use client'
/**
 * The lower half of the home: secondary cards (movers, allocation, buy plans, AI research, notes)
 * folded behind one "ดูเพิ่ม" pill so the first screen answers only: how much, what to do, what's coming.
 * Children stay mounted (server-rendered); the open/closed choice is remembered per browser.
 */
import ExpandLessOutlinedIcon from '@mui/icons-material/ExpandLessOutlined'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useEffect, useState, type ReactNode } from 'react'
import { useT } from '@/i18n/client'
import { dashboardMessages } from './messages'

const KEY = 'pt.home.more'

export function MoreSection({ children }: { children: ReactNode }) {
  const t = useT(dashboardMessages)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    try {
      if (window.localStorage.getItem(KEY) === '1') setOpen(true)
    } catch {
      /* storage blocked — stay folded */
    }
  }, [])

  const toggle = () => {
    setOpen((v) => {
      try {
        window.localStorage.setItem(KEY, v ? '0' : '1')
      } catch {
        /* ignore */
      }
      return !v
    })
  }

  return (
    <Box component="section" data-testid="dashboard-more">
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5, px: 0.5 }}>
        <Button
          variant="outlined"
          onClick={toggle}
          aria-expanded={open}
          aria-controls="dashboard-more-body"
          endIcon={open ? <ExpandLessOutlinedIcon /> : <ExpandMoreOutlinedIcon />}
          data-testid="dashboard-more-toggle"
        >
          {open ? t.more.hide : t.more.show}
        </Button>
        {!open && (
          <Typography variant="body2" color="text.secondary">
            {t.more.hint}
          </Typography>
        )}
      </Stack>
      <Collapse in={open} id="dashboard-more-body">
        <Box sx={{ pt: { xs: 2, md: 2.5 } }}>{children}</Box>
      </Collapse>
    </Box>
  )
}
