/**
 * Stock ideas proposed by Claude's weekly scout (IDEA-06 proposed) and the owner's idea settings
 * (IDEA-05 proposed). Pure — no IO.
 *
 * `ideas[]` travels inside a `STOCK_IDEAS` report. The report schema is a loose object, so the
 * list is read from the raw body here, item by item: one malformed idea never hides the rest.
 */
import { z } from 'zod'
import { DEFAULT_LENS_THRESHOLDS, type LensThresholds } from './defaults'
import { LENSES, type Lens } from './lenses'

export const STOCK_IDEA_STATUSES = ['NEW', 'FOLLOWED', 'NOTED', 'DISMISSED'] as const
export type StockIdeaStatus = (typeof STOCK_IDEA_STATUSES)[number]

/** Markets an idea may come from — the ones the app can price. */
export const IDEA_MARKETS = ['US', 'SET', 'MAI'] as const
export type IdeaMarket = (typeof IDEA_MARKETS)[number]

/** "สไตล์ของฉัน": how many lenses the owner may pick. */
export const MAX_STYLES = 3
/** Ideas kept from one report; the prompt asks for fewer. */
export const MAX_IDEAS_PER_REPORT = 8
/** A dismissed symbol is not proposed again for this long. */
export const DISMISS_QUIET_DAYS = 90

/* ───────────────────────────── schema ───────────────────────────── */

const upper = (v: unknown) => (typeof v === 'string' ? v.trim().toUpperCase().replace(/[\s-]+/g, '_') : v)
const optText = (max: number) =>
  z.preprocess((v) => (v === null ? undefined : typeof v === 'number' ? String(v) : v), z.string().trim().max(max).optional()).catch(undefined)
const optNum = z
  .preprocess((v) => {
    if (v === null || v === '') return undefined
    if (typeof v === 'string') {
      const n = Number(v.replace(/[,%\s]/g, ''))
      return Number.isFinite(n) ? n : undefined
    }
    return v
  }, z.number().finite().optional())
  .catch(undefined)

/** enum with aliases; an unknown value becomes undefined instead of failing the idea */
function softEnum<const T extends readonly [string, ...string[]]>(values: T, aliases: Record<string, T[number]> = {}) {
  return z
    .preprocess((v) => {
      const u = upper(v)
      return typeof u === 'string' && aliases[u] ? aliases[u] : u
    }, z.enum(values).optional())
    .catch(undefined)
}

const MARKET_ALIASES: Record<string, IdeaMarket> = {
  NASDAQ: 'US',
  NYSE: 'US',
  AMEX: 'US',
  USA: 'US',
  TH: 'SET',
  THAILAND: 'SET',
  BK: 'SET',
}
const LENS_ALIASES: Record<string, Lens> = {
  INCOME: 'DIVIDEND',
  DIVIDENDS: 'DIVIDEND',
  DIVIDEND_GROWTH: 'DIVIDEND',
  TREND: 'MOMENTUM',
  CAN_SLIM: 'CANSLIM',
  PEG: 'GARP',
  MOAT: 'QUALITY',
  PROFITABILITY: 'QUALITY',
  F_SCORE: 'FSCORE',
  PIOTROSKI: 'FSCORE',
  LOW_VOLATILITY: 'LOW_VOL',
  LOWVOL: 'LOW_VOL',
  LOW_BETA: 'LOW_VOL',
  DEFENSIVE: 'LOW_VOL',
}

export const stockIdeaSchema = z.looseObject({
  symbol: z.string().trim().min(1).max(32),
  market: softEnum(IDEA_MARKETS, MARKET_ALIASES),
  name: optText(200),
  lenses: z.array(softEnum(LENSES, LENS_ALIASES)).max(10).optional().catch(undefined),
  headline: z.string().trim().min(1).max(300),
  why: optText(5000),
  risks: optText(5000),
  what_to_check: optText(3000),
  entry_note: optText(2000),
  conviction: optNum,
  price: optNum,
  sources: z.array(z.string().trim().max(2000)).max(30).optional().catch(undefined),
})

export type StockIdea = {
  symbol: string
  market: IdeaMarket
  name: string | null
  lenses: Lens[]
  headline: string
  why: string | null
  risks: string | null
  whatToCheck: string | null
  entryNote: string | null
  /** 1 (a hunch) … 5 (strong case) */
  conviction: number | null
  /** price Claude quoted, in the trading currency */
  price: number | null
  sources: string[]
}

/** 1–5; also accepts 0–1 and 0–100 scales, which models sometimes use. */
export function normaliseConviction(v: number | null | undefined): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null
  const scaled = v <= 1 ? v * 5 : v <= 5 ? v : v <= 10 ? v / 2 : v / 20
  return Math.min(5, Math.max(1, Math.round(scaled)))
}

/** "ptt.bk" → PTT on SET; "BRK-B" stays as written (upper-cased). */
export function normaliseSymbol(raw: string, market: IdeaMarket | undefined): { symbol: string; market: IdeaMarket } {
  const s = raw.trim().toUpperCase().replace(/^\$/, '')
  if (s.endsWith('.BK')) return { symbol: s.slice(0, -3), market: market === 'MAI' ? 'MAI' : 'SET' }
  return { symbol: s, market: market ?? 'US' }
}

export const ideaKey = (symbol: string, market: string): string => `${market}:${symbol}`

/**
 * Reads `ideas` from a raw report body. Invalid rows and repeats are skipped with a reason; at
 * most `MAX_IDEAS_PER_REPORT` are kept, in the order Claude ranked them.
 */
export function parseStockIdeas(raw: unknown): { ideas: StockIdea[]; ignored: { symbol: string; reason: string }[] } {
  const list = raw && typeof raw === 'object' ? (raw as { ideas?: unknown }).ideas : undefined
  const ideas: StockIdea[] = []
  const ignored: { symbol: string; reason: string }[] = []
  if (!Array.isArray(list)) return { ideas, ignored }
  const seen = new Set<string>()
  for (const item of list) {
    const label = item && typeof item === 'object' && typeof (item as { symbol?: unknown }).symbol === 'string' ? (item as { symbol: string }).symbol : '?'
    const r = stockIdeaSchema.safeParse(item)
    if (!r.success) {
      ignored.push({ symbol: label, reason: 'INVALID' })
      continue
    }
    const { symbol, market } = normaliseSymbol(r.data.symbol, r.data.market)
    const key = ideaKey(symbol, market)
    if (seen.has(key)) {
      ignored.push({ symbol, reason: 'DUPLICATE' })
      continue
    }
    if (ideas.length >= MAX_IDEAS_PER_REPORT) {
      ignored.push({ symbol, reason: 'TOO_MANY' })
      continue
    }
    seen.add(key)
    ideas.push({
      symbol,
      market,
      name: r.data.name ?? null,
      lenses: [...new Set((r.data.lenses ?? []).filter((l): l is Lens => !!l))],
      headline: r.data.headline,
      why: r.data.why ?? null,
      risks: r.data.risks ?? null,
      whatToCheck: r.data.what_to_check ?? null,
      entryNote: r.data.entry_note ?? null,
      conviction: normaliseConviction(r.data.conviction),
      price: typeof r.data.price === 'number' && r.data.price > 0 ? r.data.price : null,
      sources: (r.data.sources ?? []).filter((s) => s.length > 0),
    })
  }
  return { ideas, ignored }
}

/* ───────────────────────────── settings ───────────────────────────── */

/** Stored shape (`user_settings.idea_settings`) — everything optional, unknown keys ignored. */
export type IdeaSettings = {
  styles?: string[]
  thresholds?: Record<string, unknown>
  /** free text for Claude: what the owner looks for / avoids */
  note?: string | null
}

export type IdeaSettingsResolved = { styles: Lens[]; thresholds: Partial<LensThresholds>; note: string | null }

export const IDEA_NOTE_MAX = 500

export function resolveIdeaSettings(raw: IdeaSettings | null | undefined): IdeaSettingsResolved {
  const styles = [...new Set((raw?.styles ?? []).filter((s): s is Lens => (LENSES as readonly string[]).includes(s)))].slice(0, MAX_STYLES)
  const thresholds: Partial<LensThresholds> = {}
  for (const k of Object.keys(DEFAULT_LENS_THRESHOLDS) as (keyof LensThresholds)[]) {
    const v = raw?.thresholds?.[k]
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) thresholds[k] = v
  }
  const note = typeof raw?.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, IDEA_NOTE_MAX) : null
  return { styles, thresholds, note }
}

/* ───────────────────────────── note ───────────────────────────── */

const LENS_NAME: Record<Lens, string> = {
  MOMENTUM: 'Momentum',
  GROWTH: 'Growth',
  GARP: 'GARP',
  VALUE: 'Value',
  QUALITY: 'Quality',
  FSCORE: 'F-Score',
  DIVIDEND: 'ปันผล',
  LOW_VOL: 'ผันผวนต่ำ',
  CANSLIM: 'CANSLIM',
}

/** Body of the IDEA note created from an idea ("เก็บเป็นโน้ตไอเดีย", NOTE-06). */
export function ideaNoteMarkdown(idea: Pick<StockIdea, 'symbol' | 'headline' | 'why' | 'risks' | 'whatToCheck' | 'entryNote' | 'lenses' | 'sources'>, asOf: string): string {
  const parts = [
    `> ไอเดียจาก Claude เมื่อ ${asOf} — เป็นข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน`,
    `## ทำไมถึงน่าสนใจ: ${idea.symbol}`,
    idea.headline,
    ...(idea.why ? [idea.why] : []),
    ...(idea.lenses.length ? [`แนวที่เข้าข่าย: ${idea.lenses.map((l) => LENS_NAME[l]).join(' · ')}`] : []),
    '## ความเสี่ยง / อะไรที่จะทำให้เปลี่ยนใจ',
    idea.risks || '- ',
    '## ข้อมูลที่ต้องหาเพิ่ม',
    idea.whatToCheck || '- ',
    ...(idea.entryNote ? ['## จังหวะ / ราคาที่ Claude ชี้ไว้', idea.entryNote] : []),
    ...(idea.sources.length ? ['## แหล่งข้อมูล', idea.sources.map((s) => `- ${s}`).join('\n')] : []),
    '## ความเห็นของฉัน',
    '- ',
  ]
  return parts.join('\n\n')
}
