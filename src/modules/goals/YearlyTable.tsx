'use client'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import Box from '@mui/material/Box'
import Collapse from '@mui/material/Collapse'
import Button from '@mui/material/Button'
import Table from '@mui/material/Table'
import TableBody from '@mui/material/TableBody'
import TableCell from '@mui/material/TableCell'
import TableHead from '@mui/material/TableHead'
import TableRow from '@mui/material/TableRow'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import type { PlanYear } from '@/domain/goal-plan'
import { toNum } from '@/domain/money'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { SectionCard } from '@/ui/Cards'
import { Money } from '@/ui/Money'
import { goalsMessages } from './messages'

const COLLAPSED_ROWS = 8

/** GOAL-07: the projection year by year — what goes in, what the events move, the return and the balance. */
export function YearlyTable({
  years,
  real,
  birthYear,
}: {
  years: PlanYear[]
  real: boolean
  birthYear: number | null
}) {
  const t = useT(goalsMessages)
  const locale = useLocale()
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState(false)
  if (years.length === 0) return null
  const rows = all ? years : years.slice(0, COLLAPSED_ROWS)
  return (
    <SectionCard
      title={t.yearly.title}
      subtitle={t.yearly.subtitle}
      sx={{ height: '100%' }}
      action={
        <Button
          size="small"
          color="inherit"
          onClick={() => setOpen((v) => !v)}
          endIcon={
            <ExpandMoreOutlinedIcon
              sx={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform .2s' }}
            />
          }
          data-testid="yearly-open"
        >
          {open ? t.yearly.hide : t.yearly.show}
        </Button>
      }
    >
      <Collapse in={open} unmountOnExit>
        <Box data-private sx={{ overflowX: 'auto', mx: -1 }} data-testid="goal-yearly">
          <Table size="small" sx={{ minWidth: 500 }}>
            <TableHead>
              <TableRow>
                <TableCell>{t.yearly.year}</TableCell>
                <TableCell align="right">{t.yearly.contribution}</TableCell>
                <TableCell align="right">{t.yearly.events}</TableCell>
                <TableCell align="right">{t.yearly.growth}</TableCell>
                <TableCell align="right">
                  {real ? t.yearly.endBalanceReal : t.yearly.endBalance}
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((y) => {
                const events = toNum(y.eventIn.minus(y.eventOut), 0)
                return (
                  <TableRow key={y.year}>
                    <TableCell>
                      <span className="tnum">{formatDate(`${y.year}-06-15`, locale, 'year')}</span>
                      {birthYear !== null && (
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ display: 'block' }}
                        >
                          {t.yearly.age(y.year - birthYear)}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell align="right">
                      <Money value={toNum(y.contribution, 0)} dp={0} />
                    </TableCell>
                    <TableCell align="right">
                      {events === 0 ? (
                        <Typography color="text.secondary">–</Typography>
                      ) : (
                        <Money value={events} dp={0} sign colored />
                      )}
                    </TableCell>
                    <TableCell align="right">
                      <Money value={toNum(y.growth, 0)} dp={0} />
                    </TableCell>
                    <TableCell align="right">
                      <Money
                        value={toNum(real ? y.endBalanceReal : y.endBalance, 0)}
                        dp={0}
                        sx={{ fontWeight: 700 }}
                      />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </Box>
        {years.length > COLLAPSED_ROWS && (
          <Button
            size="small"
            onClick={() => setAll((v) => !v)}
            sx={{ mt: 1 }}
            data-testid="yearly-toggle"
          >
            {all ? t.yearly.showLess : t.yearly.showAll(years.length)}
          </Button>
        )}
      </Collapse>
    </SectionCard>
  )
}
