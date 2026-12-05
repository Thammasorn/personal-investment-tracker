'use client'
/**
 * Renders an action item's `payload` (module-specific supporting numbers). Known shapes get
 * a proper layout — a list of suggested trades, long texts such as rationale / risks — and
 * everything else falls back to a tidy label / value list with sensible formatting.
 */
import Box from '@mui/material/Box'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import type { ReactNode } from 'react'
import type { Currency, Locale } from '@/domain/enums'
import { useLocale, useT } from '@/i18n/client'
import { formatDate, formatNumber, formatPct } from '@/lib/format'
import { KeyValue } from '@/ui/Cards'
import { PastelChip } from '@/ui/Chips'
import { Money } from '@/ui/Money'
import { dashboardMessages, type DashboardMessages } from '../messages'

const TRADE_KEYS = ['trades', 'suggestedTrades', 'orders', 'drafts', 'legs', 'suggestions']
const LONG_TEXT_KEYS = ['rationale', 'risks', 'reason', 'explanation', 'summary', 'note']
/** bookkeeping keys that mean nothing to the user */
const HIDDEN = /^_|^(ruleId|ruleType|currency|kind|type|source|version)$|Ids?$/

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isIsoDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)
const asNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null)
const asCurrency = (v: unknown): Currency => (v === 'USD' ? 'USD' : 'THB')
/** internal codes such as `MIN_RUNG` mean nothing to the user */
const isCode = (v: unknown) => typeof v === 'string' && /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)+$/.test(v)

/** camelCase / snake_case → "Camel case" for keys we have no translation for */
function humanize(key: string): string {
  const s = key
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\b(thb|pct)\b/gi, '')
    .trim()
    .toLowerCase()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function labelOf(t: DashboardMessages, key: string): string {
  return (t.payload.label as Record<string, string>)[key] ?? humanize(key)
}

function formatScalar(key: string, value: unknown, ctx: { currency: Currency; locale: Locale; t: DashboardMessages }): ReactNode {
  if (value === null || value === undefined || value === '') return '–'
  if (typeof value === 'boolean') return value ? ctx.t.payload.yes : ctx.t.payload.no
  if (/date/i.test(key) && isIsoDate(value)) return formatDate(value.slice(0, 10), ctx.locale)
  const n = asNumber(value)
  if (n !== null && typeof value !== 'string') {
    if (key === 'confidence') return formatPct(n <= 1 ? n * 100 : n, { dp: 0 })
    if (/pct$|percent/i.test(key)) return <span className="tnum">{formatPct(n, { dp: Math.abs(n) < 10 ? 2 : 1, sign: /change|drift/i.test(key) })}</span>
    if (/price|perUnit/i.test(key)) return <Money value={n} currency={ctx.currency} dp={n < 10 ? 4 : 2} private={false} />
    if (/thb$/i.test(key)) return <Money value={n} dp={Math.abs(n) >= 1000 ? 0 : 2} sign={/change/i.test(key)} colored={/change/i.test(key)} />
    if (/amount|shortfall|value|cost|room|balance|target|cash|placed|saving|projected|planned|extraPer|^move$/i.test(key) && !/day|month|year|count|remaining/i.test(key))
      return <Money value={n} currency={ctx.currency} dp={Math.abs(n) >= 1000 ? 0 : 2} />
    return <span className="tnum">{formatNumber(n, 4)}</span>
  }
  return String(value)
}

type Trade = { side: string | null; symbol: string; amount: number | null; quantity: number | null; pct: number | null; note: string | null; currency: Currency }

function parseTrades(list: unknown, fallbackCurrency: Currency): Trade[] {
  if (!Array.isArray(list)) return []
  return list.filter(isObj).map((x) => {
    const amountThb = asNumber(x.amountThb ?? x.valueThb)
    return {
      side: typeof (x.side ?? x.action ?? x.type) === 'string' ? String(x.side ?? x.action ?? x.type).toUpperCase() : null,
      symbol: String(x.symbol ?? x.instrument ?? x.name ?? x.label ?? x.key ?? '—'),
      amount: amountThb ?? asNumber(x.amount ?? x.value),
      quantity: asNumber(x.quantity ?? x.units),
      pct: asNumber(x.pct ?? x.weightPct),
      note: typeof (x.note ?? x.reason) === 'string' ? String(x.note ?? x.reason) : null,
      currency: amountThb !== null ? 'THB' : asCurrency(x.currency ?? fallbackCurrency),
    }
  })
}

const SIDE_TONE: Record<string, 'mint' | 'coral' | 'sky' | 'grey' | 'lavender'> = {
  BUY: 'mint',
  ADD: 'mint',
  SWITCH_IN: 'mint',
  DEPOSIT: 'mint',
  SELL: 'coral',
  TRIM: 'coral',
  SWITCH_OUT: 'coral',
  WITHDRAW: 'coral',
  HOLD: 'grey',
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Typography variant="overline" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
      {children}
    </Typography>
  )
}

export function PayloadView({ payload }: { payload: Record<string, unknown> }) {
  const t = useT(dashboardMessages)
  const locale = useLocale()
  const currency = asCurrency(payload.currency)
  const ctx = { currency, locale, t }

  const tradeKey = TRADE_KEYS.find((k) => Array.isArray(payload[k]) && (payload[k] as unknown[]).some(isObj))
  const trades = tradeKey ? parseTrades(payload[tradeKey], currency) : []

  const texts: [string, string][] = []
  const rows: [string, ReactNode][] = []
  const lists: [string, ReactNode][] = []

  for (const [key, value] of Object.entries(payload)) {
    if (key === tradeKey || HIDDEN.test(key) || value === null || value === undefined || value === '' || isCode(value)) continue
    // a list of codes that has a readable twin (`reasons` → `reasonTexts`) shows only the twin
    if (payload[`${key.replace(/s$/, '')}Texts`] !== undefined) continue
    if (typeof value === 'string' && (LONG_TEXT_KEYS.includes(key) || value.length > 60)) {
      texts.push([key, value])
    } else if (Array.isArray(value)) {
      if (value.length === 0) continue
      if (value.every((v) => !isObj(v) && !Array.isArray(v))) {
        if (value.every(isCode)) continue
        lists.push([
          key,
          <Stack key={key} spacing={0.25}>
            {value.map((v, i) => (
              <Typography key={i} variant="body2" sx={{ wordBreak: 'break-word' }}>
                • {String(v)}
              </Typography>
            ))}
          </Stack>,
        ])
      } else {
        lists.push([
          key,
          <Stack key={key} spacing={0.75}>
            {value.filter(isObj).map((item, i) => (
              <Box key={i} sx={{ px: 1.5, py: 1, borderRadius: '12px', bgcolor: 'var(--pt-surface-2)', border: '1px solid var(--pt-border)' }}>
                {Object.entries(item)
                  .filter(([k, v]) => !HIDDEN.test(k) && !isObj(v) && !Array.isArray(v) && v !== null && v !== '' && !isCode(v))
                  .map(([k, v]) => (
                    <KeyValue key={k} label={labelOf(t, k)} value={formatScalar(k, v, { ...ctx, currency: asCurrency(item.currency ?? currency) })} />
                  ))}
              </Box>
            ))}
          </Stack>,
        ])
      }
    } else if (isObj(value)) {
      for (const [k, v] of Object.entries(value)) {
        if (HIDDEN.test(k) || isObj(v) || Array.isArray(v) || v === null || v === '' || isCode(v)) continue
        rows.push([`${labelOf(t, key)} · ${labelOf(t, k)}`, formatScalar(k, v, ctx)])
      }
    } else {
      rows.push([labelOf(t, key), formatScalar(key, value, ctx)])
    }
  }

  if (trades.length === 0 && texts.length === 0 && rows.length === 0 && lists.length === 0) return null

  return (
    <Stack spacing={2.5} data-testid="payload-view">
      {trades.length > 0 && (
        <Box>
          <SectionTitle>{t.inbox.detail.trades}</SectionTitle>
          <Stack spacing={0.75}>
            {trades.map((tr, i) => (
              <Stack
                key={i}
                direction="row"
                spacing={1.25}
                sx={{ alignItems: 'center', px: 1.5, py: 1, borderRadius: '12px', bgcolor: 'var(--pt-surface-2)', border: '1px solid var(--pt-border)' }}
              >
                {tr.side && (
                  <PastelChip tone={SIDE_TONE[tr.side] ?? 'lavender'}>{(t.payload.side as Record<string, string>)[tr.side] ?? tr.side}</PastelChip>
                )}
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: '0.9rem', wordBreak: 'break-word' }}>{tr.symbol}</Typography>
                  {tr.note && (
                    <Typography variant="caption" color="text.secondary">
                      {tr.note}
                    </Typography>
                  )}
                </Box>
                <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                  {tr.amount !== null && <Money value={tr.amount} currency={tr.currency} dp={Math.abs(tr.amount) >= 1000 ? 0 : 2} sx={{ fontWeight: 600 }} component="div" />}
                  {tr.quantity !== null && (
                    <Typography variant="caption" color="text.secondary" className="tnum">
                      {formatNumber(tr.quantity, 4)} {t.payload.units}
                    </Typography>
                  )}
                  {tr.amount === null && tr.quantity === null && tr.pct !== null && (
                    <Typography className="tnum" sx={{ fontWeight: 600 }}>
                      {formatPct(tr.pct, { dp: 1 })}
                    </Typography>
                  )}
                </Box>
              </Stack>
            ))}
          </Stack>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
            {t.inbox.detail.tradesHint}
          </Typography>
        </Box>
      )}

      {texts.map(([key, value]) => (
        <Box key={key}>
          <SectionTitle>{labelOf(t, key)}</SectionTitle>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
            {value}
          </Typography>
        </Box>
      ))}

      {rows.length > 0 && (
        <Box>
          <SectionTitle>{t.inbox.detail.numbers}</SectionTitle>
          <Box sx={{ px: 1.75, py: 0.5, borderRadius: '14px', bgcolor: 'var(--pt-surface-2)', border: '1px solid var(--pt-border)' }}>
            {rows.map(([label, value], i) => (
              <Box key={`${label}-${i}`} sx={{ borderTop: i ? '1px solid var(--pt-border)' : 'none' }}>
                <KeyValue label={label} value={value} />
              </Box>
            ))}
          </Box>
        </Box>
      )}

      {lists.map(([key, node]) => (
        <Box key={key}>
          <SectionTitle>{labelOf(t, key)}</SectionTitle>
          {node}
        </Box>
      ))}
    </Stack>
  )
}
