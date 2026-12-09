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

/** GOAL-02: portfolios / buckets linked to the goal — link more, unlink. */
export function GoalLinks({ goalId, links, candidates }: { goalId: string; links: GoalLink[]; candidates: LinkCandidate[] }) {
  const t = useT(goalsMessages)
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const confirm = useConfirm()

  const change = async (kind: 'PORTFOLIO' | 'BUCKET', id: string, target: string | null) => {
    setBusy(id)
    const res = await linkToGoalAction({ kind, id, goalId: target })
    setBusy(null)
    if (!res.ok) return void toast.error(res.error)
    toast.success(target ? t.links.linked : t.links.unlinked)
    router.refresh()
  }

  const unlink = async (l: GoalLink) => {
    if (await confirm({ title: t.links.unlinkConfirm(l.name), confirmLabel: t.links.unlink })) await change(l.kind, l.id, null)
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
                <Typography variant="caption" color="text.secondary">
                  {l.kind === 'BUCKET' ? t.links.bucket : t.links.portfolio}
                </Typography>
              </Box>
              <Money value={l.valueThb} dp={0} sx={{ fontWeight: 600 }} />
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
              const here = c.goalId === goalId
              return (
                <ListItemButton
                  key={`${c.kind}:${c.id}`}
                  disabled={here || busy === c.id}
                  onClick={() => void change(c.kind, c.id, goalId)}
                  sx={{ borderRadius: 2, gap: 1.5, alignItems: 'center' }}
                >
                  <PastelIcon tone={c.kind === 'BUCKET' ? 'peach' : 'sky'} size={36}>
                    {c.kind === 'BUCKET' ? '🐷' : '📈'}
                  </PastelIcon>
                  <Box sx={{ minWidth: 0, flex: 1 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                      {c.name}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {here ? t.links.linkedHere : c.goalName ? t.links.linkedElsewhere(c.goalName) : c.kind === 'BUCKET' ? t.links.bucket : t.links.portfolio}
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
    </SectionCard>
  )
}
