'use client'
/** Small shared bits of the AI-15 research UI: action chip, top-down chips. */
import type { AssetAction, FundFlow, IndustryStage, PeerPosition, RiskLevel, ValuationVsPeers } from '@/domain/enums'
import { useT } from '@/i18n/client'
import { PastelChip } from '@/ui'
import { ACTION_TONE, FLOW_TONE, POSITION_TONE, RISK_TONE, STAGE_TONE, VALUATION_TONE } from './labels'
import { researchMessages } from './research-messages'

const ACTION_ICON: Record<AssetAction, string> = { BUY: '🟢', ADD: '➕', HOLD: '⏸️', TRIM: '✂️', SELL: '🔻', SWITCH: '🔁', WATCH: '👀', AVOID: '✋' }

export function ActionChip({ action, size = 'small' }: { action: AssetAction; size?: 'small' | 'medium' }) {
  const t = useT(researchMessages)
  return (
    <PastelChip tone={ACTION_TONE[action]} size={size} icon={<span aria-hidden>{ACTION_ICON[action]}</span>}>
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
