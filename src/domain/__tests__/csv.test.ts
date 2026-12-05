import { describe, expect, it } from 'vitest'
import {
  CSV_FIELDS,
  TEMPLATE_HEADERS,
  buildTemplateCsv,
  detectDateFormat,
  detectMapping,
  mapCsvRows,
  missingRequiredColumns,
  parseCsvDate,
  parseCsvMarket,
  parseCsvNumber,
  parseCsvText,
  parseCsvType,
  toTemplateCsv,
  type CsvColumnMapping,
} from '../csv'

const identity: CsvColumnMapping = {
  columns: Object.fromEntries(CSV_FIELDS.map((f) => [f, TEMPLATE_HEADERS[f]])),
}
const codes = (row: { errors: { field: string; code: string }[] }) => row.errors.map((e) => `${e.field}:${e.code}`)

describe('parseCsvText (PORT-06)', () => {
  it('reads headers and trimmed records, strips the BOM and skips blank lines', () => {
    const csv = '﻿ date , type ,symbol\n2026-01-05, BUY ,AAPL\n\n , , \n2026-01-06,SELL,"PTT, PCL"\n'
    const p = parseCsvText(csv)
    expect(p.headers).toEqual(['date', 'type', 'symbol'])
    expect(p.records).toEqual([
      { date: '2026-01-05', type: 'BUY', symbol: 'AAPL' },
      { date: '2026-01-06', type: 'SELL', symbol: 'PTT, PCL' },
    ])
    expect(p.problems).toEqual([])
  })

  it('auto-detects semicolon and tab delimiters and tolerates short rows', () => {
    expect(parseCsvText('วันที่;รายการ;จำนวนเงิน\n25/01/2569;ฝากเงิน;18.000,00').records[0]).toEqual({
      วันที่: '25/01/2569',
      รายการ: 'ฝากเงิน',
      จำนวนเงิน: '18.000,00',
    })
    const tab = parseCsvText('date\ttype\tamount\n2026-01-05\tDEPOSIT')
    expect(tab.records[0]).toEqual({ date: '2026-01-05', type: 'DEPOSIT', amount: '' })
  })

  it('returns an empty result for an empty file and reports broken quotes', () => {
    expect(parseCsvText('  \n ')).toEqual({ headers: [], records: [], problems: [] })
    const bad = parseCsvText('date,note\n2026-01-05,"unterminated\n2026-01-06,x')
    expect(bad.problems.length).toBeGreaterThan(0)
  })
})

describe('detectMapping (PORT-06 / D-14)', () => {
  it('maps the central template onto itself', () => {
    const m = detectMapping(CSV_FIELDS.map((f) => TEMPLATE_HEADERS[f]))
    expect(m).toEqual(identity.columns)
    expect(missingRequiredColumns(m)).toEqual([])
  })

  it('recognises common English broker headers', () => {
    const m = detectMapping(['Trade Date', 'Action', 'Ticker', 'Shares', 'Price per share', 'Commission', 'Net Amount', 'Memo'])
    expect(m).toMatchObject({
      date: 'Trade Date',
      type: 'Action',
      symbol: 'Ticker',
      quantity: 'Shares',
      price: 'Price per share',
      fee: 'Commission',
      amount: 'Net Amount',
      note: 'Memo',
    })
  })

  it('recognises Thai headers and never uses a column twice', () => {
    const m = detectMapping(['วันที่ทำรายการ', 'ประเภทรายการ', 'ชื่อย่อหลักทรัพย์', 'จำนวนหุ้น', 'ราคาต่อหุ้น', 'ค่าธรรมเนียม', 'ภาษีมูลค่าเพิ่ม', 'จำนวนเงิน'])
    expect(m).toMatchObject({
      date: 'วันที่ทำรายการ',
      type: 'ประเภทรายการ',
      symbol: 'ชื่อย่อหลักทรัพย์',
      quantity: 'จำนวนหุ้น',
      price: 'ราคาต่อหุ้น',
      fee: 'ค่าธรรมเนียม',
      tax: 'ภาษีมูลค่าเพิ่ม',
      amount: 'จำนวนเงิน',
    })
    const used = Object.values(m)
    expect(new Set(used).size).toBe(used.length)
  })

  it('reports required columns that could not be found', () => {
    expect(missingRequiredColumns(detectMapping(['foo', 'bar']))).toEqual(['date', 'type'])
  })
})

describe('parseCsvDate (PORT-06: dates in several formats)', () => {
  it.each([
    ['2026-01-31', '2026-01-31'],
    ['2026/1/5', '2026-01-05'],
    ['2026.01.31', '2026-01-31'],
    ['20260131', '2026-01-31'],
    ['31/01/2026', '2026-01-31'],
    ['31-1-2026', '2026-01-31'],
    ['31.01.2026', '2026-01-31'],
    ['1/2/2026', '2026-02-01'], // ambiguous → day first (Thai convention)
    ['01/31/2026', '2026-01-31'], // only valid as month first
    ['31/01/2569', '2026-01-31'], // Buddhist year
    ['2569-01-31', '2026-01-31'],
    ['31/01/69', '2026-01-31'], // short Buddhist year
    ['31/01/26', '2026-01-31'],
    ['31 Jan 2026', '2026-01-31'],
    ['31-Jan-26', '2026-01-31'],
    ['5 September 2025', '2025-09-05'],
    ['Jan 31, 2026', '2026-01-31'],
    ['31 ม.ค. 2569', '2026-01-31'],
    ['5 ธันวาคม 2568', '2025-12-05'],
    ['2026-01-31 10:22:01', '2026-01-31'],
    ['2026-01-31T03:00:00Z', '2026-01-31'],
    ['31/01/2026 09:30', '2026-01-31'],
    ['"2026-01-31"', '2026-01-31'],
  ])('%s → %s', (raw, expected) => {
    expect(parseCsvDate(raw)).toBe(expected)
  })

  it('honours an explicit format for ambiguous dates', () => {
    expect(parseCsvDate('03/04/2026', 'DMY')).toBe('2026-04-03')
    expect(parseCsvDate('03/04/2026', 'MDY')).toBe('2026-03-04')
    expect(parseCsvDate('03/04/2026', 'YMD')).toBe('2026-04-03')
  })

  it.each(['', '   ', 'yesterday', '2026-02-30', '32/01/2026', '13/13/2026', '31 Foo 2026', 'Foo 31, 2026', null, undefined])(
    'rejects %j',
    (raw) => {
      expect(parseCsvDate(raw)).toBeNull()
    },
  )

  it('detectDateFormat settles ambiguous columns from one unambiguous cell', () => {
    expect(detectDateFormat(['01/02/2026', '12/25/2026'])).toBe('MDY')
    expect(detectDateFormat(['01/02/2026', '25/12/2026'])).toBe('DMY')
    expect(detectDateFormat(['01/02/2026', null, 'x'])).toBe('DMY')
    expect(detectDateFormat(['2026-01-02'])).toBe('YMD')
  })
})

describe('parseCsvNumber (PORT-06: thousands separators)', () => {
  it.each([
    ['1,234.50', '1234.5'],
    ['1234', '1234'],
    ['1,000,000', '1000000'],
    ['฿ 18,000.00', '18000'],
    ['$1,234.56', '1234.56'],
    ['1,234.56 THB', '1234.56'],
    ['1000บาท', '1000'],
    ['(1,234.50)', '-1234.5'],
    ['1,234.50-', '-1234.5'],
    ['−12.5', '-12.5'],
    ['-12.5', '-12.5'],
    ['+7', '7'],
    ['1.234,56', '1234.56'],
    ['12,5', '12.5'],
    ['1 234.5', '1234.5'],
    ['.5', '0.5'],
    ['5.', '5'],
    ['0.00000001', '0.00000001'],
  ])('%s → %s', (raw, expected) => {
    expect(parseCsvNumber(raw)).toEqual({ ok: true, value: expected })
  })

  it.each(['', '  ', '-', '—', 'N/A', null, undefined])('treats %j as empty', (raw) => {
    expect(parseCsvNumber(raw)).toEqual({ ok: true, value: null })
  })

  it.each(['abc', '12abc', '1.2.3', '1,2,3', '$', '--'])('rejects %j', (raw) => {
    expect(parseCsvNumber(raw)).toEqual({ ok: false })
  })
})

describe('parseCsvType / parseCsvMarket (PORT-06: Thai and English names)', () => {
  it.each([
    ['BUY', 'BUY'],
    ['buy', 'BUY'],
    ['ซื้อ', 'BUY'],
    ['Sell', 'SELL'],
    ['ขาย', 'SELL'],
    ['ขายคืน', 'SELL'],
    ['Dividend', 'DIVIDEND'],
    ['เงินปันผล', 'DIVIDEND'],
    ['ดอกเบี้ย', 'INTEREST'],
    ['Switch In', 'SWITCH_IN'],
    ['SWITCH_OUT', 'SWITCH_OUT'],
    ['สับเปลี่ยนออก', 'SWITCH_OUT'],
    ['ฝากเงิน', 'DEPOSIT'],
    ['Withdrawal', 'WITHDRAW'],
    ['ถอน', 'WITHDRAW'],
    ['ค่าธรรมเนียม', 'FEE'],
    ['Withholding Tax', 'TAX_WITHHOLDING'],
    ['แลกเงิน', 'FX_CONVERT'],
    ['Stock Split', 'SPLIT'],
    ['ปรับยอด', 'ADJUSTMENT'],
  ])('%s → %s', (raw, expected) => {
    expect(parseCsvType(raw)).toBe(expected)
  })

  it('returns null for unknown values and lets a saved broker typeMap win', () => {
    expect(parseCsvType('TRF')).toBeNull()
    expect(parseCsvType('')).toBeNull()
    expect(parseCsvType(' . ')).toBeNull()
    expect(parseCsvType('TRF', { trf: 'DEPOSIT' })).toBe('DEPOSIT')
    expect(parseCsvType('buy', { BUY: 'SWITCH_IN' })).toBe('SWITCH_IN')
    expect(parseCsvType('sell', { BUY: 'SWITCH_IN' })).toBe('SELL')
  })

  it('maps market names', () => {
    expect(parseCsvMarket('us')).toBe('US')
    expect(parseCsvMarket('NASDAQ')).toBe('US')
    expect(parseCsvMarket('SET')).toBe('SET')
    expect(parseCsvMarket('TH_FUND')).toBe('TH_FUND')
    expect(parseCsvMarket('กองทุน')).toBe('TH_FUND')
    expect(parseCsvMarket('LSE')).toBeNull()
    expect(parseCsvMarket('')).toBeNull()
  })
})

describe('mapCsvRows (PORT-06: preview with per-row errors)', () => {
  const run = (csv: string, mapping: CsvColumnMapping = identity, today = '2026-12-05') =>
    mapCsvRows(parseCsvText(csv).records, mapping, { today })

  it('maps every transaction type of the template without errors', () => {
    const rows = run(
      [
        'date,portfolio,type,symbol,market,quantity,price,amount,fee,tax,currency,fx_rate,split_ratio,link,status,note',
        '2026-01-15,US,BUY,AAPL,US,10,185.5,,0.99,,USD,34.5,,,,first buy',
        '2026-02-03,,SELL,AAPL,US,4,"1,190.25",,0.99,0.1,USD,,,,,',
        '2026-03-01,,DIVIDEND,AAPL,,,,14.55,,4.37,,,,,,',
        '2026-03-02,,INTEREST,,,,,12.5,,,,,,,,',
        '2026-03-03,,DEPOSIT,,,,,"18,000",,,THB,,,,,',
        '2026-03-04,,WITHDRAW,,,,,500,,,,,,,,',
        '2026-03-05,,FEE,,,,,25,,,,,,,,',
        '2026-03-06,,TAX_WITHHOLDING,,,,,3,,,,,,,,',
        '2026-03-07,,FX_CONVERT,,,1000,,34500,,,,,,,,',
        '2026-03-08,,SPLIT,AAPL,,,,,,,,,4,,,',
        '2026-03-09,,ADJUSTMENT,AAPL,,-2,180,,,,,,,,,',
        '2026-03-10,,ADJUSTMENT,,,,,-150,,,,,,,,',
        '2026-03-11,,SWITCH_OUT,FUND-A,TH_FUND,100,10,,,,,,,sw1,,',
        '2026-03-11,,SWITCH_IN,FUND-B,TH_FUND,50,20,,,,,,,sw1,PENDING_CONFIRM,',
      ].join('\n'),
    )
    expect(rows.flatMap(codes)).toEqual([])
    expect(rows[0]).toMatchObject({
      line: 2,
      date: '2026-01-15',
      portfolio: 'US',
      type: 'BUY',
      symbol: 'AAPL',
      market: 'US',
      quantity: '10',
      price: '185.5',
      amount: null,
      fee: '0.99',
      currency: 'USD',
      fxRate: '34.5',
      status: 'CONFIRMED',
      note: 'first buy',
    })
    expect(rows[1]).toMatchObject({ line: 3, price: '1190.25', tax: '0.1' })
    expect(rows[2]).toMatchObject({ type: 'DIVIDEND', amount: '14.55', tax: '4.37', quantity: null, price: null })
    expect(rows[4]).toMatchObject({ type: 'DEPOSIT', amount: '18000', currency: 'THB' })
    expect(rows[8]).toMatchObject({ type: 'FX_CONVERT', amount: '34500', quantity: '1000' })
    expect(rows[9]).toMatchObject({ type: 'SPLIT', splitRatio: '4' })
    expect(rows[10]).toMatchObject({ type: 'ADJUSTMENT', quantity: '-2', price: '180' })
    expect(rows[11]).toMatchObject({ type: 'ADJUSTMENT', amount: '-150', symbol: null })
    expect(rows[13]).toMatchObject({ type: 'SWITCH_IN', link: 'sw1', status: 'PENDING_CONFIRM' })
  })

  it('is lenient with broker conventions: negative sells / fees, derived price and amount', () => {
    const mapping: CsvColumnMapping = {
      columns: { date: 'Date', type: 'Action', symbol: 'Ticker', quantity: 'Qty', price: 'Price', amount: 'Total', fee: 'Comm' },
      defaults: { currency: 'USD', market: 'US' },
    }
    const rows = run(
      ['Date,Action,Ticker,Qty,Price,Total,Comm', '12/25/2025,Sold,AAPL,-4,,"(800.00)",-1.5', '12/26/2025,Bought,MSFT,2,400,,', '12/27/2025,Div,KO,10,1.5,,'].join('\n'),
      mapping,
    )
    expect(rows.flatMap(codes)).toEqual([])
    // month-first detected from 12/25
    expect(rows.map((r) => r.date)).toEqual(['2025-12-25', '2025-12-26', '2025-12-27'])
    expect(rows[0]).toMatchObject({ type: 'SELL', quantity: '4', price: '200', amount: null, fee: '1.5', currency: 'USD', market: 'US' })
    expect(rows[1]).toMatchObject({ type: 'BUY', quantity: '2', price: '400' })
    expect(rows[2]).toMatchObject({ type: 'DIVIDEND', amount: '15', quantity: null, price: null })
  })

  it('flags bad rows with field-level error codes and keeps the good ones', () => {
    const rows = run(
      [
        'date,type,symbol,market,quantity,price,amount,fee,currency,status,split_ratio',
        '2026-01-15,BUY,AAPL,US,10,185.5,,,USD,,', // ok
        ',BUY,AAPL,,10,185.5,,,,,', // no date
        '31/02/2026,BUY,AAPL,,10,185.5,,,,,', // impossible date
        '2026-01-15,,AAPL,,10,185.5,,,,,', // no type
        '2026-01-15,GIFT,AAPL,,10,185.5,,,,,', // unknown type
        '2026-01-15,BUY,,,10,185.5,,,,,', // no symbol
        '2026-01-15,BUY,AAPL,,abc,185.5,,,,,', // bad number
        '2026-01-15,BUY,AAPL,,0,185.5,,,,,', // zero quantity
        '2026-01-15,SELL,AAPL,,5,,,,,,', // no price, no amount
        '2026-01-15,DIVIDEND,,,,,,,,,', // no amount, no symbol
        '2026-01-15,DEPOSIT,,,,,x1,,,,', // bad amount
        '2026-01-15,FX_CONVERT,,,,,,,,,', // needs both
        '2026-01-15,SPLIT,,,,,,,,,0', // needs symbol + ratio
        '2026-01-15,ADJUSTMENT,AAPL,,,,,,,,', // instrument adjustment needs qty + price
        '2026-01-15,ADJUSTMENT,,,,,,,,,', // cash adjustment needs amount
        '2026-01-15,BUY,AAPL,LSE,1,1,,,EUR,weird,', // unknown market / currency / status
        '2027-01-15,BUY,AAPL,,1,1,,,,,', // future
        '2027-01-15,BUY,AAPL,,1,1,,,,pending,', // future draft is fine
      ].join('\n'),
    )
    expect(rows.map(codes)).toEqual([
      [],
      ['date:DATE_REQUIRED'],
      ['date:DATE_INVALID'],
      ['type:TYPE_REQUIRED'],
      ['type:TYPE_UNKNOWN'],
      ['symbol:SYMBOL_REQUIRED'],
      ['quantity:NUMBER_INVALID'],
      ['quantity:QUANTITY_REQUIRED'],
      ['price:PRICE_REQUIRED'],
      ['amount:AMOUNT_REQUIRED', 'symbol:SYMBOL_REQUIRED'],
      ['amount:NUMBER_INVALID'],
      ['amount:AMOUNT_REQUIRED', 'quantity:QUANTITY_REQUIRED'],
      ['symbol:SYMBOL_REQUIRED', 'splitRatio:SPLIT_RATIO_REQUIRED'],
      ['quantity:QUANTITY_REQUIRED', 'price:PRICE_REQUIRED'],
      ['amount:AMOUNT_REQUIRED'],
      ['status:STATUS_UNKNOWN', 'market:MARKET_UNKNOWN', 'currency:CURRENCY_UNKNOWN'],
      ['date:DATE_FUTURE'],
      [],
    ])
    expect(rows[4]!.errors[0]).toEqual({ field: 'type', code: 'TYPE_UNKNOWN', value: 'GIFT' })
    expect(rows[17]!.status).toBe('PENDING_CONFIRM')
  })

  it('reads a Thai broker statement with Buddhist dates and Thai type names', () => {
    const csv = [
      'วันที่ทำรายการ,ประเภทรายการ,ชื่อย่อหลักทรัพย์,จำนวนหุ้น,ราคาต่อหุ้น,ค่าธรรมเนียม,สกุลเงิน,หมายเหตุ',
      '05/01/2569,ซื้อ,PTT,"1,000",34.25,58.20,บาท,ซื้อรอปันผล',
      '25/03/2569,ขาย,PTT,500,36.00,30.60,THB,',
    ].join('\n')
    const parsed = parseCsvText(csv)
    const rows = mapCsvRows(parsed.records, { columns: detectMapping(parsed.headers) }, { today: '2026-12-05' })
    expect(rows.flatMap(codes)).toEqual([])
    expect(rows[0]).toMatchObject({ date: '2026-01-05', type: 'BUY', symbol: 'PTT', quantity: '1000', price: '34.25', fee: '58.2', currency: 'THB', note: 'ซื้อรอปันผล' })
    expect(rows[1]).toMatchObject({ date: '2026-03-25', type: 'SELL', quantity: '500', price: '36' })
  })

  it('uses the saved date format and type map of a broker mapping', () => {
    const mapping: CsvColumnMapping = {
      columns: { date: 'd', type: 't', amount: 'a' },
      dateFormat: 'MDY',
      typeMap: { TRF: 'DEPOSIT' },
    }
    const rows = run('d,t,a\n03/04/2026,TRF,100', mapping)
    expect(rows[0]).toMatchObject({ date: '2026-03-04', type: 'DEPOSIT', amount: '100', errors: [] })
    // an unknown dateFormat string falls back to auto-detect
    expect(run('d,t,a\n03/04/2026,TRF,100', { ...mapping, dateFormat: 'weird' })[0]!.date).toBe('2026-04-03')
  })
})

describe('template + export format (PORT-06 / RPT-04)', () => {
  it('the downloadable template parses back without errors', () => {
    const parsed = parseCsvText(buildTemplateCsv())
    expect(parsed.headers).toEqual(CSV_FIELDS.map((f) => TEMPLATE_HEADERS[f]))
    const rows = mapCsvRows(parsed.records, { columns: detectMapping(parsed.headers) }, { today: '2026-12-05' })
    expect(rows).toHaveLength(5)
    expect(rows.flatMap(codes)).toEqual([])
  })

  it('toTemplateCsv → parseCsvText → mapCsvRows round-trips values, quoting commas and quotes', () => {
    const csv = toTemplateCsv([
      { date: '2026-01-15', portfolio: 'หุ้น US, เติบโต', type: 'BUY', symbol: 'AAPL', market: 'US', quantity: '10.5', price: '185.123456', fee: 0.99, tax: null, currency: 'USD', fxRate: '34.5', note: 'he said "buy"\nline 2' },
      { date: '2026-02-01', type: 'SPLIT', symbol: 'AAPL', splitRatio: 4, status: 'CONFIRMED' },
    ])
    const rows = mapCsvRows(parseCsvText(csv).records, identity)
    expect(rows.flatMap(codes)).toEqual([])
    expect(rows[0]).toMatchObject({
      portfolio: 'หุ้น US, เติบโต',
      quantity: '10.5',
      price: '185.123456',
      fee: '0.99',
      tax: null,
      fxRate: '34.5',
      note: 'he said "buy"\nline 2',
    })
    expect(rows[1]).toMatchObject({ type: 'SPLIT', splitRatio: '4' })
  })
})
