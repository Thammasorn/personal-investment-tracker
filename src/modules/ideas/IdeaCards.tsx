'use client'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import ArrowForwardOutlinedIcon from '@mui/icons-material/ArrowForwardOutlined'
import BookmarkAddOutlinedIcon from '@mui/icons-material/BookmarkAddOutlined'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Collapse from '@mui/material/Collapse'
import Link from '@mui/material/Link'
import Paper from '@mui/material/Paper'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import NextLink from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import type { Currency } from '@/domain/enums'
import type { StockIdeaStatus } from '@/domain/stock-ideas'
import { useLocale, useT } from '@/i18n/client'
import type { ActionResult } from '@/lib/action-result'
import { formatDate, formatMoney } from '@/lib/format'
import { routes } from '@/lib/routes'
import { dismissIdeaAction, followIdeaAction, reopenIdeaAction, saveIdeaNoteAction } from '@/server/ideas/actions'
import type { IdeaView } from '@/server/ideas/store'
import type { PastelName } from '@/theme/tokens'
import { EmptyState, SectionCard } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { LinkButton } from '@/ui/LinkButton'
import { AiDisclaimer } from '@/ui/Notices'
import { ReadableText } from '@/ui/ReadableText'
import { LENS_TONE } from './LensChecklist'
import { ideasMessages, type IdeasMessages } from './messages'

const STATUS_TONE: Record<StockIdeaStatus, PastelName> = { NEW: 'accent', FOLLOWED: 'mint', NOTED: 'butter', DISMISSED: 'grey' }
const currencyOf = (market: string): Currency => (market === 'US' ? 'USD' : 'THB')

function Section({ title, text }: { title: string; text: string | null }) {
  if (!text) return null
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
        {title}
      </Typography>
      <ReadableText text={text} />
    </Box>
  )
}

function IdeaCard({ idea, t }: { idea: IdeaView; t: IdeasMessages }) {
  const locale = useLocale()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [, start] = useTransition()
  const dismissed = idea.status === 'DISMISSED'
  const followed = idea.status === 'FOLLOWED' || idea.following

  const run = (key: string, fn: () => Promise<ActionResult<unknown>>, done: string) => {
    setBusy(key)
    start(async () => {
      const res = await fn()
      setBusy(null)
      if (!res.ok) return void toast.error(res.error)
      toast.success(done)
      router.refresh()
    })
  }

  return (
    <Paper variant="outlined" sx={{ p: 2, opacity: dismissed ? 0.7 : 1 }} data-testid="idea-card" data-symbol={idea.symbol} data-status={idea.status}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Box sx={{ minWidth: 0 }}>
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
            {idea.instrumentId ? (
              <Link component={NextLink} href={routes.instrument(idea.instrumentId)} underline="hover" color="inherit" sx={{ fontWeight: 700, fontSize: '1.05rem' }}>
                {idea.symbol}
              </Link>
            ) : (
              <Typography component="span" sx={{ fontWeight: 700, fontSize: '1.05rem' }}>
                {idea.symbol}
              </Typography>
            )}
            <PastelChip tone="grey">{t.ai.market[idea.market]}</PastelChip>
            {idea.lenses.map((l) => (
              <PastelChip key={l} tone={LENS_TONE[l]}>
                {t.lens.name[l]}
              </PastelChip>
            ))}
          </Stack>
          {idea.name && (
            <Typography variant="caption" color="text.secondary" noWrap component="div">
              {idea.name}
            </Typography>
          )}
        </Box>
        {idea.status !== 'NEW' && <PastelChip tone={STATUS_TONE[idea.status]}>{t.ai.status[idea.status]}</PastelChip>}
      </Stack>

      <Typography sx={{ mt: 1, fontWeight: 600, lineHeight: 1.5 }}>{idea.headline}</Typography>
      <Typography variant="caption" color="text.secondary" component="div" className="tnum" sx={{ mt: 0.25 }}>
        {[
          idea.conviction ? t.ai.conviction(idea.conviction) : null,
          idea.priceAtIdea !== null ? t.ai.priceAt(formatMoney(idea.priceAtIdea, { currency: currencyOf(idea.market) }), formatDate(idea.asOf, locale)) : formatDate(idea.asOf, locale),
        ]
          .filter(Boolean)
          .join(' · ')}
      </Typography>

      <Collapse in={open} unmountOnExit>
        <Stack spacing={1.5} sx={{ mt: 1.5 }}>
          <Section title={t.ai.why} text={idea.why} />
          <Section title={t.ai.risks} text={idea.risks} />
          <Section title={t.ai.check} text={idea.whatToCheck} />
          <Section title={t.ai.entry} text={idea.entryNote} />
          {idea.sources.length > 0 && (
            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                {t.ai.sources}
              </Typography>
              <Stack spacing={0.25}>
                {idea.sources.map((s) => (
                  <Link key={s} href={s} target="_blank" rel="noopener noreferrer" variant="caption" sx={{ overflowWrap: 'anywhere' }}>
                    {s}
                  </Link>
                ))}
              </Stack>
            </Box>
          )}
        </Stack>
      </Collapse>

      <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 1, alignItems: 'center' }}>
        {dismissed ? (
          <Button size="small" variant="outlined" loading={busy === 'reopen'} onClick={() => run('reopen', () => reopenIdeaAction({ id: idea.id }), t.ai.reopened)}>
            {t.ai.reopen}
          </Button>
        ) : (
          <>
            {followed ? (
              idea.instrumentId && (
                <LinkButton size="small" variant="outlined" href={routes.instrument(idea.instrumentId)}>
                  {t.ai.viewPage}
                </LinkButton>
              )
            ) : (
              <Button
                size="small"
                variant="contained"
                startIcon={<AddOutlinedIcon />}
                loading={busy === 'follow'}
                data-testid="idea-follow"
                onClick={() => run('follow', () => followIdeaAction({ id: idea.id }), t.ai.followed(idea.symbol))}
              >
                {t.ai.follow}
              </Button>
            )}
            {idea.notePageId ? (
              <LinkButton size="small" href={routes.note(idea.notePageId)}>
                {t.ai.openNote}
              </LinkButton>
            ) : (
              <Button size="small" startIcon={<BookmarkAddOutlinedIcon />} loading={busy === 'note'} data-testid="idea-note" onClick={() => run('note', () => saveIdeaNoteAction({ id: idea.id }), t.ai.noted)}>
                {t.ai.note}
              </Button>
            )}
            {idea.status === 'NEW' && (
              <Button size="small" color="inherit" loading={busy === 'dismiss'} data-testid="idea-dismiss" onClick={() => run('dismiss', () => dismissIdeaAction({ id: idea.id }), t.ai.dismissed(idea.symbol))}>
                {t.ai.dismiss}
              </Button>
            )}
          </>
        )}
        <Box sx={{ flex: 1 }} />
        <Button size="small" color="inherit" onClick={() => setOpen((v) => !v)} aria-expanded={open} data-testid="idea-more">
          {open ? t.ai.less : t.ai.more}
        </Button>
      </Stack>
    </Paper>
  )
}

/** IDEA-06 / IDEA-07: Claude's ideas — new ones first, decided ones folded away. */
export function IdeasPanel({ ideas }: { ideas: IdeaView[] }) {
  const t = useT(ideasMessages)
  const locale = useLocale()
  const [showDecided, setShowDecided] = useState(false)
  const fresh = ideas.filter((i) => i.status === 'NEW')
  const decided = ideas.filter((i) => i.status !== 'NEW')
  return (
    <SectionCard
      title={t.ai.title}
      subtitle={t.ai.subtitle}
      id="claude-ideas"
      action={
        <LinkButton size="small" href={routes.noteIdeas()} endIcon={<ArrowForwardOutlinedIcon sx={{ fontSize: 16 }} />} title={t.ai.boardHint} data-testid="ideas-board-link">
          {t.ai.board}
        </LinkButton>
      }
    >
      <Stack spacing={1.5}>
        {ideas.length === 0 ? (
          <EmptyState icon="💡" title={t.ai.empty} description={t.ai.emptyHint} action={<LinkButton href={routes.aiPrompts()} variant="contained">{t.ai.emptyCta}</LinkButton>} compact />
        ) : (
          <>
            <AiDisclaimer locale={locale} dense />
            {fresh.length === 0 && (
              <Typography variant="body2" color="text.secondary">
                {t.ai.allDecided}
              </Typography>
            )}
            {fresh.map((i) => (
              <IdeaCard key={i.id} idea={i} t={t} />
            ))}
            {decided.length > 0 && (
              <Box>
                <Button size="small" color="inherit" onClick={() => setShowDecided((v) => !v)} aria-expanded={showDecided} data-testid="ideas-decided-toggle">
                  {t.ai.decided(decided.length)}
                </Button>
                <Collapse in={showDecided} unmountOnExit>
                  <Stack spacing={1.5} sx={{ mt: 1 }}>
                    {decided.map((i) => (
                      <IdeaCard key={i.id} idea={i} t={t} />
                    ))}
                  </Stack>
                </Collapse>
              </Box>
            )}
          </>
        )}
      </Stack>
    </SectionCard>
  )
}
