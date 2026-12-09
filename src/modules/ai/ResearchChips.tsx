'use client'
/** Small shared bits of the AI-15 research UI: action chip, top-down chips, AI view chip. */
import Box from '@mui/material/Box'
import Link from 'next/link'
import type { AssetAction, FundFlow, IndustryStage, PeerPosition, RiskLevel, ValuationVsPeers } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate } from '@/lib/format'
import { PastelChip } from '@/ui'
import { ACTION_TONE, FLOW_TONE, POSITION_TONE, RISK_TONE, STAGE_TONE, VALUATION_TONE } from './labels'
import { researchMessages } from './research-messages'
import { Glyph } from '@/ui/Glyph'

const ACTION_ICON: Record<AssetAction, string> = { BUY: '🟢', ADD: '➕', HOLD: '⏸️', TRIM: '✂️', SELL: '🔻', SWITCH: '🔁', WATCH: '👀', AVOID: '✋' }

export function ActionChip({ action, size = 'small' }: { action: AssetAction; size?: 'small' | 'medium' }) {
  const t = useT(researchMessages)
  return (
    <PastelChip tone={ACTION_TONE[action]} size={size} icon={<Glyph icon={ACTION_ICON[action]} />}>
      {t.action[action]}
    </PastelChip>
  )
}

export function StageChip({ value }: { value: IndustryStage | undefined | null }) {
  const t = useT(researchMessages)
  return value ? <PastelChip tone={STAGE_TONE[value]}>{t.stage[value]}</PastelChip> : <Dash />
}

export function FlowChip({ value }: { value: FundFlow | undefined | null }) {
  const t = useT(researchMessages)
  return value ? <PastelChip tone={FLOW_TONE[value]}>{t.flow[value]}</PastelChip> : <Dash />
}

export function PositionChip({ value }: { value: PeerPosition | undefined | null }) {
  const t = useT(researchMessages)
  return value ? <PastelChip tone={POSITION_TONE[value]}>{t.position[value]}</PastelChip> : <Dash />
}

export function ValuationChip({ value }: { value: ValuationVsPeers | undefined | null }) {
  const t = useT(researchMessages)
  return value ? <PastelChip tone={VALUATION_TONE[value]}>{t.valuation[value]}</PastelChip> : <Dash />
}

export function RiskChip({ value }: { value: RiskLevel | undefined | null }) {
  const t = useT(researchMessages)
  return value ? <PastelChip tone={RISK_TONE[value]}>{t.risk[value]}</PastelChip> : <Dash />
}

export function Dash() {
  return (
    <span aria-hidden style={{ opacity: 0.45 }}>
      —
    </span>
  )
}

/** The AI view of one instrument as the server sends it (`AiView` from `@/server/ai`). */
export type AiViewData = { action: AssetAction | 'REVIEW'; counterpart: string | null; asOf: string; href: string }

/**
 * WATCH-03 / TAX-06: "what Claude says" next to a rule flag — the rule only flags, the keep /
 * merge / cut / switch call is Claude's. Links to the recommendation or the instrument research.
 */
export function AiViewChip({ view, symbol }: { view: AiViewData | undefined; symbol?: string }) {
  const t = useT(researchMessages)
  const locale = useLocale()
  if (!view) return null
  const label = view.action === 'REVIEW' ? t.aiView.review : t.action[view.action]
  const cp = view.counterpart ? ` ${view.action === 'ADD' || view.action === 'BUY' ? t.aiView.from(view.counterpart) : t.aiView.into(view.counterpart)}` : ''
  return (
    <Box component={Link} href={view.href} sx={{ textDecoration: 'none', display: 'inline-flex' }}>
      <PastelChip tone={view.action === 'REVIEW' ? 'butter' : ACTION_TONE[view.action]} icon={<Glyph icon="✨" />}>
        {symbol ? `${symbol} · ` : ''}
        {t.aiView.prefix}: {label}
        {cp} · {formatDate(view.asOf, locale, 'dayMonth')}
      </PastelChip>
    </Box>
  )
}
