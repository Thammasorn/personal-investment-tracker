/**
 * CSV import / export of transactions (PORT-06, D-14, RPT-04). Pure — no IO.
 *
 *   text ──parseCsvText──▶ headers + records ──detectMapping──▶ column mapping (editable, saved per broker)
 *        ──mapCsvRows──▶ typed rows with per-row errors (preview) ──▶ service resolves symbols and saves
 *
 * The central template (`TEMPLATE_HEADERS`) is also the export format, so export → import round-trips.
 * Errors are codes (not sentences) so the UI can translate them.
 */
import Papa from 'papaparse'
import { isValidISODate, type ISODate } from './dates'
import {
  CURRENCIES,
  MARKETS,
  TRANSACTION_STATUSES,
  TRANSACTION_TYPES,
  type Currency,
  type Market,
  type TransactionStatus,
  type TransactionType,
} from './enums'
import { Decimal } from './money'

/* ───────────────────────────── template ───────────────────────────── */

export const CSV_FIELDS = [
  'date',
  'portfolio',
  'type',
  'symbol',
  'market',
  'quantity',
  'price',
  'amount',
  'fee',
  'tax',
  'currency',
  'fxRate',
  'splitRatio',
  'link',
  'status',
  'note',
] as const
export type CsvField = (typeof CSV_FIELDS)[number]

/** Column headers of the central template (and of the CSV export). */
export const TEMPLATE_HEADERS: Record<CsvField, string> = {
  date: 'date',
  portfolio: 'portfolio',
  type: 'type',
  symbol: 'symbol',
  market: 'market',
  quantity: 'quantity',
  price: 'price',
  amount: 'amount',
  fee: 'fee',
  tax: 'tax',
  currency: 'currency',
  fxRate: 'fx_rate',
  splitRatio: 'split_ratio',
  link: 'link',
  status: 'status',
  note: 'note',
}

export const DATE_FORMATS = ['AUTO', 'YMD', 'DMY', 'MDY'] as const
export type DateFormat = (typeof DATE_FORMATS)[number]

/** Same shape as `CsvMapping` in the DB schema (import_mappings.mapping). */
export type CsvColumnMapping = {
  /** our field → CSV column header */
  columns: Partial<Record<CsvField, string>>
  dateFormat?: string
  /** CSV type value → our TransactionType */
  typeMap?: Record<string, TransactionType>
  defaults?: { currency?: Currency; market?: Market }
}

export type TemplateRecord = Partial<Record<CsvField, string | number | null | undefined>>

const cell = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(v))

/** Serialises records in the template format (RFC 4180 quoting, `\n` line ends). */
export function toTemplateCsv(records: TemplateRecord[]): string {
  return Papa.unparse(
    {
      fields: CSV_FIELDS.map((f) => TEMPLATE_HEADERS[f]),
      data: records.map((r) => CSV_FIELDS.map((f) => cell(r[f]))),
    },
    { newline: '\n' },
  )
}

/** The downloadable template: header + a few example rows covering the common types. */
export function buildTemplateCsv(): string {
  return toTemplateCsv([
    { date: '2026-01-15', type: 'BUY', symbol: 'AAPL', market: 'US', quantity: 10, price: 185.5, fee: 0.99, currency: 'USD', note: 'ตัวอย่าง: ซื้อหุ้น US' },
    { date: '2026-02-03', type: 'BUY', symbol: 'PTT', market: 'SET', quantity: 1000, price: 34.25, fee: 58.2, currency: 'THB' },
    { date: '2026-03-10', type: 'SELL', symbol: 'PTT', market: 'SET', quantity: 500, price: 36, fee: 30.6, currency: 'THB' },
    { date: '2026-04-30', type: 'DIVIDEND', symbol: 'PTT', market: 'SET', amount: 650, tax: 65, currency: 'THB' },
    { date: '2026-05-25', type: 'DEPOSIT', amount: 18000, currency: 'THB', note: 'โอนเงินเข้าพอร์ต' },
  ])
}

/* ───────────────────────────── reading ───────────────────────────── */

export type ParsedCsv = {
  headers: string[]
  /** one record per data line, keyed by header; all values trimmed strings */
  records: Record<string, string>[]
  /** file-level problems (malformed quotes …) — row numbers are 1-based data rows */
  problems: { row: number | null; message: string }[]
}

/** Parses CSV text (comma / semicolon / tab auto-detected, BOM stripped, blank lines skipped). */
export function parseCsvText(text: string): ParsedCsv {
  const clean = text.replace(/^﻿/, '')
  if (clean.trim() === '') return { headers: [], records: [], problems: [] }
  const res = Papa.parse<Record<string, string>>(clean, {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (h) => h.trim(),
    transform: (v) => (typeof v === 'string' ? v.trim() : v),
  })
  const headers = (res.meta.fields ?? []).filter((h) => h !== '')
  const records = res.data.map((r) => {
    const out: Record<string, string> = {}
    for (const h of headers) out[h] = typeof r[h] === 'string' ? r[h] : ''
    return out
  })
  const problems = res.errors
    // "TooFewFields"/"TooManyFields" are tolerated: missing cells are simply empty
    .filter((e) => e.type === 'Quotes')
    .map((e) => ({ row: typeof e.row === 'number' ? e.row + 1 : null, message: e.message }))
  return { headers, records, problems }
}

/* ───────────────────────────── column auto-detect ───────────────────────────── */

const normKey = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\s_\-./()#:*]+/g, '')

const HEADER_ALIASES: Record<CsvField, string[]> = {
  date: ['date', 'tradedate', 'transactiondate', 'txdate', 'วันที่', 'วันที่ทำรายการ', 'วันที่รายการ', 'วันทำรายการ', 'วันที่ซื้อขาย', 'effectivedate', 'settlementdate'],
  portfolio: ['portfolio', 'account', 'พอร์ต', 'บัญชี', 'ชื่อพอร์ต'],
  type: ['type', 'transactiontype', 'txtype', 'action', 'side', 'activity', 'ประเภท', 'ประเภทรายการ', 'รายการ', 'ฝั่ง', 'ordertype'],
  symbol: ['symbol', 'ticker', 'stock', 'security', 'instrument', 'fund', 'fundcode', 'code', 'หลักทรัพย์', 'ชื่อย่อ', 'ชื่อย่อหลักทรัพย์', 'หุ้น', 'กองทุน', 'ชื่อกองทุน', 'รหัสกองทุน', 'ชื่อหลักทรัพย์'],
  market: ['market', 'exchange', 'ตลาด'],
  quantity: ['quantity', 'qty', 'units', 'unit', 'shares', 'volume', 'vol', 'จำนวน', 'จำนวนหุ้น', 'จำนวนหน่วย', 'หน่วย', 'ปริมาณ'],
  price: ['price', 'unitprice', 'nav', 'priceperunit', 'pricepershare', 'avgprice', 'executedprice', 'ราคา', 'ราคาต่อหน่วย', 'ราคาต่อหุ้น', 'ราคาเฉลี่ย', 'มูลค่าหน่วยลงทุน'],
  amount: ['amount', 'total', 'value', 'grossamount', 'netamount', 'proceeds', 'จำนวนเงิน', 'มูลค่า', 'ยอดเงิน', 'ยอดรวม', 'เงินปันผล', 'มูลค่ารวม'],
  fee: ['fee', 'fees', 'commission', 'comm', 'brokerage', 'ค่าธรรมเนียม', 'ค่าคอม', 'ค่าคอมมิชชั่น', 'ค่านายหน้า'],
  tax: ['tax', 'vat', 'withholdingtax', 'wht', 'ภาษี', 'ภาษีหักณที่จ่าย', 'ภาษีมูลค่าเพิ่ม'],
  currency: ['currency', 'ccy', 'cur', 'สกุลเงิน'],
  fxRate: ['fxrate', 'fx', 'exchangerate', 'rate', 'usdthb', 'อัตราแลกเปลี่ยน'],
  splitRatio: ['splitratio', 'split', 'ratio', 'อัตราส่วน', 'อัตราส่วนแตกหุ้น'],
  link: ['link', 'linkgroup', 'linkid', 'switchid', 'คู่รายการ'],
  status: ['status', 'state', 'สถานะ'],
  note: ['note', 'notes', 'memo', 'remark', 'remarks', 'description', 'comment', 'หมายเหตุ', 'บันทึก', 'รายละเอียด'],
}

/** Guesses which CSV column feeds each of our fields. Each column is used at most once. */
export function detectMapping(headers: string[]): Partial<Record<CsvField, string>> {
  const out: Partial<Record<CsvField, string>> = {}
  const used = new Set<string>()
  const normalized = headers.map((h) => ({ h, k: normKey(h) }))
  // pass 1: exact alias match · pass 2: header contains an alias (longest alias first)
  for (const exact of [true, false]) {
    for (const field of CSV_FIELDS) {
      if (out[field]) continue
      const aliases = HEADER_ALIASES[field].map(normKey).sort((a, b) => b.length - a.length)
      const hit = normalized.find(
        ({ h, k }) => !used.has(h) && k !== '' && aliases.some((a) => (exact ? k === a : a.length >= 3 && k.includes(a))),
      )
      if (hit) {
        out[field] = hit.h
        used.add(hit.h)
      }
    }
  }
  return out
}

/* ───────────────────────────── cell parsers ───────────────────────────── */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12,
  'ม.ค.': 1, มค: 1, มกราคม: 1, 'ก.พ.': 2, กพ: 2, กุมภาพันธ์: 2, 'มี.ค.': 3, มีค: 3, มีนาคม: 3, 'เม.ย.': 4, เมย: 4, เมษายน: 4,
  'พ.ค.': 5, พค: 5, พฤษภาคม: 5, 'มิ.ย.': 6, มิย: 6, มิถุนายน: 6, 'ก.ค.': 7, กค: 7, กรกฎาคม: 7, 'ส.ค.': 8, สค: 8, สิงหาคม: 8,
  'ก.ย.': 9, กย: 9, กันยายน: 9, 'ต.ค.': 10, ตค: 10, ตุลาคม: 10, 'พ.ย.': 11, พย: 11, พฤศจิกายน: 11, 'ธ.ค.': 12, ธค: 12, ธันวาคม: 12,
}

/** 4-digit Buddhist years (พ.ศ.) → AD; 2-digit years: 00–40 → 20xx, 41–99 → พ.ศ. 25xx. */
function normYear(y: number, digits: number): number {
  if (digits <= 2) return y <= 40 ? 2000 + y : 2500 + y - 543
  return y > 2400 ? y - 543 : y
}

const iso = (y: number, m: number, d: number): ISODate | null => {
  const s = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return isValidISODate(s) ? s : null
}

/**
 * Parses a date cell. Understands ISO (2026-01-31, 2026/01/31, 20260131), day-first and
 * month-first numeric dates with `/ - .`, month names in English and Thai, Buddhist years
 * and a trailing time part. Ambiguous numeric dates (03/04/2026) follow `format`
 * (AUTO = day first, the Thai convention).
 */
export function parseCsvDate(raw: string | null | undefined, format: DateFormat = 'AUTO'): ISODate | null {
  if (!raw) return null
  let s = raw.trim().replace(/^["']|["']$/g, '')
  if (s === '') return null
  // drop a time part: "2026-01-31 10:22:01", "2026-01-31T03:00:00Z", "31/01/2026 10:22"
  s = s.replace(/[T\s]+\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*(am|pm|z|[+-]\d{2}:?\d{2})?$/i, '').trim()

  let m = /^(\d{4})(\d{2})(\d{2})$/.exec(s)
  if (m) return iso(normYear(Number(m[1]), 4), Number(m[2]), Number(m[3]))

  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s)
  if (m) return iso(normYear(Number(m[1]), 4), Number(m[2]), Number(m[3]))

  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s)
  if (m) {
    const a = Number(m[1])
    const b = Number(m[2])
    const y = normYear(Number(m[3]), m[3]!.length)
    if (format === 'MDY') return iso(y, a, b)
    if (format === 'DMY' || format === 'YMD') return iso(y, b, a)
    // AUTO: only one reading may be valid; otherwise day first
    if (a > 12 && b <= 12) return iso(y, b, a)
    if (b > 12 && a <= 12) return iso(y, a, b)
    return iso(y, b, a)
  }

  // 31 Jan 2026 · 31-Jan-26 · 31 ม.ค. 2569 · 31 มกราคม 2569
  m = /^(\d{1,2})[\s\-/]+([^\d\s\-/,]+)[\s\-/,]+(\d{2}|\d{4})$/.exec(s)
  if (m) {
    const month = MONTHS[m[2]!.toLowerCase()] ?? MONTHS[m[2]!.toLowerCase().replace(/\.$/, '')]
    if (month) return iso(normYear(Number(m[3]), m[3]!.length), month, Number(m[1]))
  }
  // Jan 31, 2026
  m = /^([^\d\s,]+)\s+(\d{1,2}),?\s+(\d{4})$/.exec(s)
  if (m) {
    const month = MONTHS[m[1]!.toLowerCase().replace(/\.$/, '')]
    if (month) return iso(normYear(Number(m[3]), 4), month, Number(m[2]))
  }
  return null
}

/**
 * Looks at a whole date column and decides whether ambiguous numeric dates are day-first or
 * month-first: one unambiguous cell (a part > 12) settles it for the column.
 */
export function detectDateFormat(samples: (string | null | undefined)[]): DateFormat {
  let dmy = 0
  let mdy = 0
  for (const raw of samples) {
    if (!raw) continue
    const s = raw.trim()
    if (/^\d{4}[-/.]?\d{1,2}[-/.]?\d{1,2}/.test(s)) return 'YMD'
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec(s)
    if (!m) continue
    if (Number(m[1]) > 12) dmy++
    else if (Number(m[2]) > 12) mdy++
  }
  if (mdy > 0 && dmy === 0) return 'MDY'
  return 'DMY'
}

export type NumberParse = { ok: true; value: string | null } | { ok: false }

/**
 * Parses a numeric cell into a plain decimal string. Accepts thousands separators, currency
 * symbols / codes, "(1,234.50)" and trailing "-" negatives, the Unicode minus and decimal
 * commas ("1.234,56", "12,5"). Empty / "-" → null.
 */
export function parseCsvNumber(raw: string | null | undefined): NumberParse {
  if (raw === null || raw === undefined) return { ok: true, value: null }
  let s = raw.trim()
  if (s === '' || s === '-' || s === '–' || s === '—' || /^n\/?a$/i.test(s)) return { ok: true, value: null }
  let negative = false
  if (/^\(.*\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1)
  }
  s = s
    .replace(/[฿$€£¥]/g, '')
    .replace(/thb|usd|baht/gi, '')
    .replace(/บาท|หน่วย|หุ้น/g, '')
    .replace(/[\s ']/g, '')
    .replace(/[−–]/g, '-')
  if (s.endsWith('-')) {
    negative = !negative
    s = s.slice(0, -1)
  }
  if (s.startsWith('+')) s = s.slice(1)
  if (s.startsWith('-')) {
    negative = !negative
    s = s.slice(1)
  }
  if (s === '') return { ok: false }

  const lastComma = s.lastIndexOf(',')
  const lastDot = s.lastIndexOf('.')
  if (lastComma >= 0 && lastDot >= 0) {
    // the later separator is the decimal mark
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  } else if (lastComma >= 0) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.split(',').length === 2 ? s.replace(',', '.') : s
  }
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return { ok: false }
  const d = new Decimal(s.endsWith('.') ? s.slice(0, -1) : s)
  return { ok: true, value: (negative ? d.neg() : d).toFixed() }
}

const TYPE_ALIASES: Record<TransactionType, string[]> = {
  BUY: ['buy', 'b', 'bought', 'purchase', 'subscription', 'subscribe', 'ซื้อ', 'ซื้อหุ้น', 'ซื้อกองทุน', 'ซื้อหน่วยลงทุน'],
  SELL: ['sell', 's', 'sold', 'sale', 'redemption', 'redeem', 'ขาย', 'ขายหุ้น', 'ขายคืน', 'ขายกองทุน', 'ขายคืนหน่วยลงทุน'],
  DIVIDEND: ['dividend', 'div', 'dividends', 'cashdividend', 'ปันผล', 'เงินปันผล', 'รับปันผล'],
  INTEREST: ['interest', 'int', 'ดอกเบี้ย', 'ดอกเบี้ยรับ'],
  SWITCH_IN: ['switchin', 'swi', 'สับเปลี่ยนเข้า', 'สับเปลี่ยนกองทุนเข้า'],
  SWITCH_OUT: ['switchout', 'swo', 'สับเปลี่ยนออก', 'สับเปลี่ยนกองทุนออก'],
  DEPOSIT: ['deposit', 'dep', 'cashin', 'transferin', 'ฝาก', 'ฝากเงิน', 'เงินเข้า', 'โอนเข้า', 'โอนเงินเข้า'],
  WITHDRAW: ['withdraw', 'withdrawal', 'wd', 'cashout', 'transferout', 'ถอน', 'ถอนเงิน', 'เงินออก', 'โอนออก', 'โอนเงินออก'],
  FEE: ['fee', 'fees', 'commission', 'ค่าธรรมเนียม', 'ค่าคอมมิชชั่น'],
  TAX_WITHHOLDING: ['taxwithholding', 'withholdingtax', 'wht', 'tax', 'ภาษี', 'ภาษีหักณที่จ่าย'],
  FX_CONVERT: ['fxconvert', 'fx', 'exchange', 'convert', 'currencyexchange', 'แลกเงิน', 'แลกเปลี่ยนเงิน', 'แลกเปลี่ยนเงินตรา'],
  SPLIT: ['split', 'stocksplit', 'แตกหุ้น', 'แตกพาร์'],
  ADJUSTMENT: ['adjustment', 'adjust', 'adj', 'ปรับยอด', 'ปรับปรุง', 'ปรับปรุงยอด'],
}
const TYPE_LOOKUP = new Map<string, TransactionType>()
for (const t of TRANSACTION_TYPES) {
  TYPE_LOOKUP.set(normKey(t), t)
  for (const a of TYPE_ALIASES[t]) TYPE_LOOKUP.set(normKey(a), t)
}

/** Maps a type cell (English or Thai, any case) to a TransactionType; `typeMap` (saved per broker) wins. */
export function parseCsvType(raw: string | null | undefined, typeMap?: Record<string, TransactionType>): TransactionType | null {
  if (!raw) return null
  const key = normKey(raw)
  if (key === '') return null
  if (typeMap) {
    for (const [k, v] of Object.entries(typeMap)) {
      if (normKey(k) === key && TRANSACTION_TYPES.includes(v)) return v
    }
  }
  return TYPE_LOOKUP.get(key) ?? null
}

/** alias tables are keyed by `normKey` (NFKC changes some Thai vowels, so never compare raw strings) */
const keyed = <T,>(table: Record<string, T>): Map<string, T> => new Map(Object.entries(table).map(([k, v]) => [normKey(k), v]))

const MARKET_ALIASES = keyed<Market>({
  us: 'US', usa: 'US', nasdaq: 'US', nyse: 'US', nysearca: 'US', amex: 'US',
  set: 'SET', th: 'SET', bk: 'SET', thailand: 'SET',
  mai: 'MAI',
  thfund: 'TH_FUND', fund: 'TH_FUND', mutualfund: 'TH_FUND', กองทุน: 'TH_FUND',
  cash: 'CASH', เงินสด: 'CASH',
  index: 'INDEX',
})

export function parseCsvMarket(raw: string | null | undefined): Market | null {
  if (!raw) return null
  const key = normKey(raw)
  const direct = MARKETS.find((m) => normKey(m) === key)
  return direct ?? MARKET_ALIASES.get(key) ?? null
}

const CURRENCY_ALIASES = keyed<Currency>({ thb: 'THB', baht: 'THB', บาท: 'THB', '฿': 'THB', usd: 'USD', us$: 'USD', $: 'USD', ดอลลาร์: 'USD' })
const STATUS_ALIASES = keyed<TransactionStatus>({
  confirmed: 'CONFIRMED', done: 'CONFIRMED', completed: 'CONFIRMED', ยืนยันแล้ว: 'CONFIRMED', สำเร็จ: 'CONFIRMED',
  pendingconfirm: 'PENDING_CONFIRM', pending: 'PENDING_CONFIRM', draft: 'PENDING_CONFIRM', รอยืนยัน: 'PENDING_CONFIRM',
  cancelled: 'CANCELLED', canceled: 'CANCELLED', ยกเลิก: 'CANCELLED',
})

/* ───────────────────────────── row mapping + validation ───────────────────────────── */

export const CSV_ERROR_CODES = [
  'DATE_REQUIRED',
  'DATE_INVALID',
  'DATE_FUTURE',
  'TYPE_REQUIRED',
  'TYPE_UNKNOWN',
  'SYMBOL_REQUIRED',
  'NUMBER_INVALID',
  'QUANTITY_REQUIRED',
  'PRICE_REQUIRED',
  'AMOUNT_REQUIRED',
  'SPLIT_RATIO_REQUIRED',
  'MARKET_UNKNOWN',
  'CURRENCY_UNKNOWN',
  'STATUS_UNKNOWN',
  // added by the import service (needs the database)
  'SYMBOL_NOT_FOUND',
  'CURRENCY_MISMATCH',
  'PORTFOLIO_NOT_FOUND',
  'PORTFOLIO_REQUIRED',
] as const
export type CsvErrorCode = (typeof CSV_ERROR_CODES)[number]

export type CsvRowError = { field: CsvField | 'row'; code: CsvErrorCode; value?: string }

export type CsvRow = {
  /** line number in the file (the header is line 1, so the first data row is 2) */
  line: number
  date: ISODate | null
  portfolio: string | null
  type: TransactionType | null
  symbol: string | null
  market: Market | null
  /** plain decimal strings */
  quantity: string | null
  price: string | null
  amount: string | null
  fee: string | null
  tax: string | null
  fxRate: string | null
  splitRatio: string | null
  currency: Currency | null
  link: string | null
  status: TransactionStatus
  note: string | null
  errors: CsvRowError[]
}

const TRADE_TYPES: TransactionType[] = ['BUY', 'SELL', 'SWITCH_IN', 'SWITCH_OUT']
const AMOUNT_TYPES: TransactionType[] = ['DIVIDEND', 'INTEREST', 'DEPOSIT', 'WITHDRAW', 'FEE', 'TAX_WITHHOLDING']

export type MapOptions = {
  /** rows dated after this (and CONFIRMED) are flagged DATE_FUTURE */
  today?: ISODate
}

/**
 * Applies a column mapping to parsed records and validates every row against what its
 * transaction type needs (same rules as the ledger write service, so a row without errors
 * will save). Lenient where brokers differ:
 *  - sells / fees / taxes written as negative numbers are made positive
 *  - a missing price is derived from amount ÷ quantity; a missing amount from quantity × price
 */
export function mapCsvRows(records: Record<string, string>[], mapping: CsvColumnMapping, opts: MapOptions = {}): CsvRow[] {
  const col = mapping.columns
  const get = (rec: Record<string, string>, field: CsvField): string => {
    const header = col[field]
    return header ? (rec[header] ?? '').trim() : ''
  }
  const explicit = DATE_FORMATS.includes(mapping.dateFormat as DateFormat) ? (mapping.dateFormat as DateFormat) : 'AUTO'
  const dateFormat = explicit === 'AUTO' ? detectDateFormat(records.map((r) => get(r, 'date'))) : explicit

  return records.map((rec, i) => {
    const errors: CsvRowError[] = []
    const num = (field: CsvField): Decimal | null => {
      const raw = get(rec, field)
      const r = parseCsvNumber(raw)
      if (!r.ok) {
        errors.push({ field, code: 'NUMBER_INVALID', value: raw })
        return null
      }
      return r.value === null ? null : new Decimal(r.value)
    }

    const rawDate = get(rec, 'date')
    const date = parseCsvDate(rawDate, dateFormat)
    if (!rawDate) errors.push({ field: 'date', code: 'DATE_REQUIRED' })
    else if (!date) errors.push({ field: 'date', code: 'DATE_INVALID', value: rawDate })

    const rawType = get(rec, 'type')
    const type = parseCsvType(rawType, mapping.typeMap)
    if (!rawType) errors.push({ field: 'type', code: 'TYPE_REQUIRED' })
    else if (!type) errors.push({ field: 'type', code: 'TYPE_UNKNOWN', value: rawType })

    const rawStatus = get(rec, 'status')
    let status: TransactionStatus = 'CONFIRMED'
    if (rawStatus) {
      const s = TRANSACTION_STATUSES.find((x) => normKey(x) === normKey(rawStatus)) ?? STATUS_ALIASES.get(normKey(rawStatus))
      if (s) status = s
      else errors.push({ field: 'status', code: 'STATUS_UNKNOWN', value: rawStatus })
    }
    if (date && opts.today && date > opts.today && status === 'CONFIRMED') {
      errors.push({ field: 'date', code: 'DATE_FUTURE', value: rawDate })
    }

    const rawMarket = get(rec, 'market')
    let market = parseCsvMarket(rawMarket)
    if (rawMarket && !market) errors.push({ field: 'market', code: 'MARKET_UNKNOWN', value: rawMarket })
    market ??= mapping.defaults?.market ?? null

    const rawCurrency = get(rec, 'currency')
    let currency: Currency | null = null
    if (rawCurrency) {
      currency = CURRENCIES.find((c) => c === rawCurrency.toUpperCase()) ?? CURRENCY_ALIASES.get(normKey(rawCurrency)) ?? null
      if (!currency) errors.push({ field: 'currency', code: 'CURRENCY_UNKNOWN', value: rawCurrency })
    }
    currency ??= mapping.defaults?.currency ?? null

    const symbol = get(rec, 'symbol') || null
    let quantity = num('quantity')
    let price = num('price')
    let amount = num('amount')
    let fee = num('fee')
    let tax = num('tax')
    const fxRate = num('fxRate')
    const splitRatio = num('splitRatio')
    if (fee) fee = fee.abs()
    if (tax) tax = tax.abs()

    if (type && TRADE_TYPES.includes(type)) {
      if (quantity) quantity = quantity.abs()
      if (price) price = price.abs()
      if (amount) amount = amount.abs()
      if (!symbol) errors.push({ field: 'symbol', code: 'SYMBOL_REQUIRED' })
      if (!quantity || quantity.isZero()) {
        if (!errors.some((e) => e.field === 'quantity')) errors.push({ field: 'quantity', code: 'QUANTITY_REQUIRED' })
      } else if (!price && amount) {
        price = amount.div(quantity).toDecimalPlaces(6)
      }
      if (!price && !errors.some((e) => e.field === 'price')) errors.push({ field: 'price', code: 'PRICE_REQUIRED' })
      // the ledger derives the total from quantity × price — do not store a second total
      amount = null
    } else if (type && AMOUNT_TYPES.includes(type)) {
      if (!amount && quantity && price) amount = quantity.times(price)
      if (amount) amount = amount.abs()
      if ((!amount || amount.isZero()) && !errors.some((e) => e.field === 'amount')) {
        errors.push({ field: 'amount', code: 'AMOUNT_REQUIRED' })
      }
      if (type === 'DIVIDEND' && !symbol) errors.push({ field: 'symbol', code: 'SYMBOL_REQUIRED' })
      quantity = null
      price = null
    } else if (type === 'FX_CONVERT') {
      if (amount) amount = amount.abs()
      if (quantity) quantity = quantity.abs()
      if ((!amount || amount.isZero()) && !errors.some((e) => e.field === 'amount')) errors.push({ field: 'amount', code: 'AMOUNT_REQUIRED' })
      if ((!quantity || quantity.isZero()) && !errors.some((e) => e.field === 'quantity')) errors.push({ field: 'quantity', code: 'QUANTITY_REQUIRED' })
    } else if (type === 'SPLIT') {
      if (!symbol) errors.push({ field: 'symbol', code: 'SYMBOL_REQUIRED' })
      if ((!splitRatio || splitRatio.lte(0)) && !errors.some((e) => e.field === 'splitRatio')) {
        errors.push({ field: 'splitRatio', code: 'SPLIT_RATIO_REQUIRED' })
      }
    } else if (type === 'ADJUSTMENT') {
      if (symbol) {
        if ((!quantity || quantity.isZero()) && !errors.some((e) => e.field === 'quantity')) errors.push({ field: 'quantity', code: 'QUANTITY_REQUIRED' })
        if (!price && !errors.some((e) => e.field === 'price')) errors.push({ field: 'price', code: 'PRICE_REQUIRED' })
      } else if ((!amount || amount.isZero()) && !errors.some((e) => e.field === 'amount')) {
        errors.push({ field: 'amount', code: 'AMOUNT_REQUIRED' })
      }
    }

    const str = (d: Decimal | null) => (d === null ? null : d.toFixed())
    return {
      line: i + 2,
      date,
      portfolio: get(rec, 'portfolio') || null,
      type,
      symbol,
      market,
      quantity: str(quantity),
      price: str(price),
      amount: str(amount),
      fee: str(fee),
      tax: str(tax),
      fxRate: fxRate && fxRate.gt(0) ? str(fxRate) : null,
      splitRatio: str(splitRatio),
      currency,
      link: get(rec, 'link') || null,
      status,
      note: get(rec, 'note') || null,
      errors,
    }
  })
}

/** Which of our fields must be mapped before a preview makes sense. */
export function missingRequiredColumns(columns: Partial<Record<CsvField, string>>): CsvField[] {
  return (['date', 'type'] as CsvField[]).filter((f) => !columns[f])
}
