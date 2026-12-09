'use client'
import AddLinkOutlinedIcon from '@mui/icons-material/AddLinkOutlined'
import LinkOffOutlinedIcon from '@mui/icons-material/LinkOffOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import IconButton from '@mui/material/IconButton'
import List from '@mui/material/List'
import ListItemButton from '@mui/material/ListItemButton'
import Stack from '@mui/material/Stack'
import Tooltip from '@mui/material/Tooltip'
import Typography from '@mui/material/Typography'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'
import { useT } from '@/i18n/client'
import { routes } from '@/lib/routes'
import { linkToGoalAction } from '@/server/goals/actions'
import type { GoalLink, LinkCandidate } from '@/server/goals/goals'
import { EmptyState, PastelIcon, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { useConfirm } from '@/ui/ConfirmDialog'
import { FormDialog } from '@/ui/FormDialog'
import { Money } from '@/ui/Money'
import { goalsMessages } from './messages'
import { PortfolioSplitDialog, SplitEditButton, type SplitGoal, type SplitPortfolio } from './PortfolioSplitDialog'
import { sharePctText } from './split-bits'

const editorOf = (c: LinkCandidate): SplitPortfolio => ({ id: c.id, name: c.name, valueThb: c.valueThb, shares: c.shares.map((s) => ({ goalId: s.goalId, sharePct: s.sharePct })) })

/**
 * GOAL-02/08: portfolios / buckets that hold this goal's money — link more, unlink, and change how
 * a shared portfolio is split. A portfolio counts by the share this goal owns.
 */
export function GoalLinks({ goalId, links, candidates, goals }: { goalId: string; links: GoalLink[]; candidates: LinkCandidate[]; goals: SplitGoal[] }) {
  const t = useT(goalsMessages)
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  /** a portfolio other goals already use: linking it means choosing the split */
  const [splitting, setSplitting] = useState<SplitPortfolio | null>(null)
  const confirm = useConfirm()

  const change = async (kind: 'PORTFOLIO' | 'BUCKET', id: string, linked: boolean) => {
    setBusy(id)
    const res = await linkToGoalAction({ kind, id, goalId, linked })
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    toast.success(linked ? t.links.linked : t.links.unlinked)
    router.refresh()
  }

  const unlink = async (l: GoalLink) => {
    if (await confirm({ title: t.links.unlinkConfirm(l.name), confirmLabel: t.links.unlink })) await change(l.kind, l.id, false)
  }

  const pick = (c: LinkCandidate) => {
    if (c.kind === 'PORTFOLIO' && c.shares.length > 0) {
      setOpen(false)
      setSplitting(editorOf(c))
    } else void change(c.kind, c.id, true)
  }

  /** what a portfolio row says under its name */
  const shareLine = (l: GoalLink) => {
    if (l.kind === 'BUCKET' || l.sharePct === null) return t.links.bucket
    return l.sharePct >= 100 ? t.split.wholePortfolio : t.split.ofPortfolio(sharePctText(l.sharePct))
  }
  const candidateLine = (c: LinkCandidate, here: boolean) => {
    if (here) return t.links.linkedHere
    if (c.kind === 'BUCKET') return c.goalName ? t.links.linkedElsewhere(c.goalName) : t.links.bucket
    if (c.shares.length === 0) return t.links.portfolio
    return t.split.usedBy(c.shares.map((s) => `${s.goalName} ${sharePctText(s.sharePct)}`).join(' · '))
  }

  return (
    <SectionCard
      title={t.links.title}
      subtitle={t.links.subtitle}
      action={
        <Button size="small" variant="outlined" startIcon={<AddLinkOutlinedIcon />} onClick={() => setOpen(true)} data-testid="link-more">
          {t.links.add}
        </Button>
      }
    >
      {links.length === 0 ? (
        <EmptyState
          compact
          icon="🔗"
          title={t.links.empty}
          action={
            <Button size="small" variant="contained" startIcon={<AddLinkOutlinedIcon />} onClick={() => setOpen(true)}>
              {t.links.add}
            </Button>
          }
        />
      ) : (
        <Stack spacing={1}>
          {links.map((l) => (
            <Stack key={`${l.kind}:${l.id}`} direction="row" spacing={1.5} sx={{ alignItems: 'center' }} data-testid="goal-link">
              <PastelIcon tone={l.kind === 'BUCKET' ? 'peach' : 'sky'} size={36}>
                {l.kind === 'BUCKET' ? (l.icon ?? '🐷') : '📈'}
              </PastelIcon>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography
                  variant="body2"
                  component={Link}
                  href={l.kind === 'BUCKET' ? routes.bucket(l.id) : routes.portfolio(l.id)}
                  noWrap
                  sx={{ display: 'block', fontWeight: 600, color: 'inherit', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}
                >
                  {l.name}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  {shareLine(l)}
                </Typography>
                {l.sharedWith.length > 0 && (
                  <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                    {t.split.sharedWith(l.sharedWith.join(', '))}
                  </Typography>
                )}
              </Box>
              <Money value={l.valueThb} dp={0} sx={{ fontWeight: 600 }} />
              {l.kind === 'PORTFOLIO' &&
                (() => {
                  const c = candidates.find((x) => x.kind === 'PORTFOLIO' && x.id === l.id)
                  return c ? <SplitEditButton iconOnly portfolio={editorOf(c)} goals={goals} focusGoalId={goalId} label={t.split.edit} /> : null
                })()}
              <Tooltip title={t.links.unlink}>
                <IconButton size="small" aria-label={`${t.links.unlink} ${l.name}`} disabled={busy === l.id} onClick={() => void unlink(l)}>
                  <LinkOffOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Stack>
          ))}
        </Stack>
      )}

      <FormDialog open={open} onClose={() => setOpen(false)} title={t.links.dialogTitle} cancelLabel={t.links.done}>
        {candidates.length === 0 ? (
          <EmptyState compact icon="🗂️" title={t.links.none} />
        ) : (
          <List disablePadding>
            {candidates.map((c) => {
              const here = c.kind === 'BUCKET' ? c.goalId === goalId : c.shares.some((s) => s.goalId === goalId)
              return (
                <ListItemButton
                  key={`${c.kind}:${c.id}`}
                  disabled={here || busy === c.id}
                  onClick={() => pick(c)}
                  sx={{ borderRadius: 2, gap: 1.5, alignItems: 'center' }}
                >
                  <PastelIcon tone={c.kind === 'BUCKET' ? 'peach' : 'sky'} size={36}>
                    {c.kind === 'BUCKET' ? '🐷' : '📈'}
                  </PastelIcon>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                      {c.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {candidateLine(c, here)}
                    </Typography>
                  </Box>
                  <Stack sx={{ alignItems: 'flex-end' }} spacing={0.25}>
                    <Money value={c.valueThb} dp={0} sx={{ fontWeight: 600 }} />
                    {here && <PastelChip tone="mint">✓</PastelChip>}
                  </Stack>
                </ListItemButton>
              )
            })}
          </List>
        )}
      </FormDialog>
      {splitting && <PortfolioSplitDialog open onClose={() => setSplitting(null)} portfolio={splitting} goals={goals} focusGoalId={goalId} />}
    </SectionCard>
  )
}
