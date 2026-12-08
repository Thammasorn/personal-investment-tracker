/**
 * TAX rule evaluator — turns the tax planner's state into Action Inbox items.
 *
 *  TAX_ROOM       Oct–Dec: deduction room is still unused → how much, and the tax it would save
 *                 (also: the year has no rule config yet — BR-07)
 *  TAX_CHECKLIST  the user's AMC cut-off date is within 14 days and something is still missing;
 *                 Jan–Mar: last year's purchase certificates are not collected yet (TAX-07)
 *  SWITCH_FUND    TAX-06 rule-based: a held tax fund is in a deep drawdown or has trailed a
 *                 comparable fund for N months → "พิจารณาสับเปลี่ยนจากกอง A ไป B"
 *
 * Idempotent: keys carry the month ('2026-12'), so a situation is raised once per month and a
 * dismissed card comes back next month only if it is still true. Whatever is no longer true is
 * expired through `resolveActions`.
 */
import { monthKey, yearOf } from '@/domain/dates'
import type { SwitchReason } from '@/domain/tax'
import { formatDate, formatMoney, formatPct } from '@/lib/format'
import { routes } from '@/lib/routes'
import { resolveActions, upsertAction, type ActionDraft } from '@/server/core/inbox'
import type { RuleContext } from '@/server/core/rules'
import { loadTaxFacts } from './facts'
import { buildFundMonitor, type MonitorFund } from './monitor'
import { buildTaxPlanner, type TaxPlannerView } from './planner'

const baht = (v: number) => formatMoney(v, { dp: 0 })
const pct = (v: number | null | undefined) => formatPct(v ?? null, { dp: 1, sign: true })
const CUTOFF_WARN_DAYS = 14

function roomAction(view: TaxPlannerView, month: string): ActionDraft | null {
  if (view.season !== 'YEAR_END' || !view.position || !view.checklist) return null
  if (view.profile.estIncome <= 0 || view.position.totalRoom <= 0) return null
  const year = view.taxYear
  const missing = view.checklist.items.flatMap((i) => (i.kind === 'MISSING' && i.missing > 0 ? [i] : []))
  if (missing.length === 0) return null
  const planned = view.plan?.hasTargets ?? false
  const amount = planned ? view.plan!.remaining : view.position.totalRoom
  const saving = planned ? view.plan!.remainingSaving : view.position.totalSaving
  if (amount <= 0) return null
  const cutoff = view.profile.plan.cutoffDate ?? null
  const lines = missing.map(
    (i) => `• ${i.label}: ${i.goalSource === 'PLAN' ? 'ตามแผนยังขาด' : 'ซื้อได้อีก'} ${baht(i.missing)} (ประหยัดภาษีราว ${baht(i.saving)})`,
  )
  return {
    source: 'RULE',
    kind: 'TAX_ROOM',
    severity: 'NORMAL',
    dedupeKey: `tax:room:${year}:${month}`,
    title: planned
      ? `ลดหย่อนปี ${year + 543}: ตามแผนยังต้องซื้ออีก ${baht(amount)} — ประหยัดภาษีได้ราว ${baht(saving)}`
      : `ลดหย่อนปี ${year + 543}: ยังซื้อได้อีก ${baht(amount)} — ประหยัดภาษีได้ราว ${baht(saving)}`,
    body: [
      'ใกล้สิ้นปีภาษีแล้ว สิทธิ์ลดหย่อนที่ไม่ได้ใช้ภายในปีนี้ยกไปปีหน้าไม่ได้',
      ...lines,
      planned && view.position.totalRoom > amount ? `สิทธิ์เต็มตามกฎยังเหลือรวม ${baht(view.position.totalRoom)}` : '',
      cutoff ? `วันตัดรอบที่คุณตั้งไว้: ${formatDate(cutoff, 'th')}` : 'ยังไม่ได้ตั้งวันตัดรอบสุดท้ายของ บลจ. — ตั้งไว้เพื่อให้ระบบเตือนล่วงหน้า',
      view.verified ? '' : 'หมายเหตุ: กฎภาษีปีนี้ยังเป็นค่าเริ่มต้นที่ไม่ได้ตรวจสอบกับประกาศกรมสรรพากร',
    ]
      .filter(Boolean)
      .join('\n'),
    ref: { href: routes.tax(year) },
    payload: {
      taxYear: year,
      planned,
      amount,
      saving,
      totalRoom: view.position.totalRoom,
      totalSaving: view.position.totalSaving,
      rooms: missing.map((i) => ({ fundType: i.fundType, missing: i.missing, saving: i.saving, goalSource: i.goalSource })),
    },
    dueDate: cutoff ?? `${year}-12-30`,
  }
}

function cutoffAction(view: TaxPlannerView): ActionDraft | null {
  if (!view.checklist || view.profile.estIncome <= 0) return null
  const item = view.checklist.items.find((i) => i.kind === 'CUTOFF')
  if (!item || item.kind !== 'CUTOFF' || !item.date || item.daysLeft === null) return null
  if (item.daysLeft < 0 || item.daysLeft > CUTOFF_WARN_DAYS || view.checklist.totalMissing <= 0) return null
  const year = view.taxYear
  const when = item.daysLeft === 0 ? 'วันนี้' : `อีก ${item.daysLeft} วัน`
  return {
    source: 'RULE',
    kind: 'TAX_CHECKLIST',
    severity: item.daysLeft <= 3 ? 'CRITICAL' : 'NORMAL',
    dedupeKey: `tax:checklist:cutoff:${year}:${item.date}`,
    title: `${when}ถึงวันตัดรอบซื้อกองลดหย่อน — ยังขาดอีก ${baht(view.checklist.totalMissing)}`,
    body: [
      `วันตัดรอบที่คุณตั้งไว้คือ ${formatDate(item.date, 'th')} คำสั่งซื้อหลังเวลาตัดรอบของ บลจ. จะนับเป็นปีภาษีถัดไป`,
      ...view.checklist.items.flatMap((i) => (i.kind === 'MISSING' && i.missing > 0 ? [`• ${i.label}: ยังขาด ${baht(i.missing)}`] : [])),
      'ซื้อให้เสร็จก่อนวันตัดรอบ แล้วบันทึกรายการในแอป',
    ].join('\n'),
    ref: { href: `${routes.tax(year)}#checklist` },
    payload: { taxYear: year, cutoffDate: item.date, daysLeft: item.daysLeft, missing: view.checklist.totalMissing },
    dueDate: item.date,
    notify: true,
  }
}

function certificateAction(view: TaxPlannerView, month: string): ActionDraft | null {
  if (view.season !== 'FILING' || view.purchases.length === 0 || view.profile.plan.certificatesCollected) return null
  const year = view.taxYear
  const total = view.purchases.reduce((a, p) => a + p.amountThb, 0)
  const amcs = [...new Set(view.purchases.map((p) => p.amc).filter((a): a is string => !!a))]
  return {
    source: 'RULE',
    kind: 'TAX_CHECKLIST',
    severity: 'NORMAL',
    dedupeKey: `tax:checklist:cert:${year}:${month}`,
    title: `เก็บหนังสือรับรองการซื้อกองลดหย่อนปี ${year + 543} ให้ครบก่อนยื่นภาษี`,
    body: [
      `ปี ${year + 543} คุณซื้อกองลดหย่อนไว้ ${view.purchases.length} รายการ รวม ${baht(total)}${amcs.length ? ` (${amcs.join(', ')})` : ''}`,
      'ดาวน์โหลดหนังสือรับรองการซื้อจากแต่ละ บลจ. เก็บไว้เป็นหลักฐานประกอบการยื่นแบบ แล้วกด "เก็บหนังสือรับรองแล้ว" ในหน้าลดหย่อนภาษี',
    ].join('\n'),
    ref: { href: `${routes.tax(year)}#checklist` },
    payload: { taxYear: year, purchases: view.purchases.length, total },
    dueDate: `${year + 1}-03-31`,
  }
}

const SWITCH_CAUTIONS = [
  'ต้องสับเปลี่ยนภายในกองประเภทเดียวกันเท่านั้น (เช่น RMF → RMF) มิฉะนั้นถือเป็นการขายและผิดเงื่อนไขลดหย่อน',
  'ตรวจค่าธรรมเนียมสับเปลี่ยนออก/เข้า และค่าธรรมเนียมโอนย้ายถ้าข้าม บลจ.',
  'ดูเวลาตัดรอบคำสั่งของแต่ละกอง — ส่งหลังเวลาจะได้ราคาของวันทำการถัดไป',
  'เงินออกจากกองเดิมและเข้ากองใหม่ไม่พร้อมกัน ระหว่างนั้นเงินไม่ได้ลงทุนและราคาอาจเปลี่ยน',
  'ผลตอบแทนที่ผ่านมาไม่ได้ยืนยันอนาคต — ดูนโยบายและความเสี่ยงของกองปลายทางด้วย',
]

function reasonText(r: SwitchReason, fund: MonitorFund, peerSymbol: string | undefined): string {
  if (r.code === 'DRAWDOWN') {
    return `${fund.symbol} ลดลง ${formatPct(Math.abs(r.drawdownPct), { dp: 1 })} จากจุดสูงสุดตั้งแต่ซื้อ (เกินเกณฑ์ ${r.thresholdPct}% ที่ตั้งไว้)`
  }
  return `${fund.symbol} ให้ผลตอบแทนแพ้ ${peerSymbol ?? 'กองเทียบ'} ติดต่อกัน ${r.months} เดือน (${pct(r.fundReturnPct)} เทียบกับ ${pct(r.peerReturnPct)})`
}

/** short trigger for the title */
function triggerText(s: MonitorFund['signal']): string {
  const under = s.reasons.find((r) => r.code === 'UNDERPERFORM')
  const parts = [
    ...(s.reasons.some((r) => r.code === 'DRAWDOWN') ? ['ลดลงเกินเกณฑ์'] : []),
    ...(under && under.code === 'UNDERPERFORM' ? [`แพ้กองเทียบเคียง ${under.months} เดือนติด`] : []),
  ]
  return parts.join(' · ')
}

/**
 * TAX-06 rule path: flags a fund to review and lists the comparable funds that did better, as
 * data. It does not name a destination — whether to switch, into which fund and how much is an
 * investment call that Claude makes in its tax review (an AI `SWITCH_FUND` item that drafts the
 * SWITCH_OUT / SWITCH_IN pair on accept).
 */
function switchAction(fund: MonitorFund, month: string, taxYear: number): ActionDraft | null {
  const s = fund.signal
  if (!s.triggered) return null
  const peerOf = new Map(fund.peers.map((p) => [p.instrumentId, p]))
  const better = s.betterPeers.flatMap((b) => {
    const p = peerOf.get(b.peerId)
    return p ? [{ ...b, peer: p }] : []
  })
  const reasons = s.reasons.map((r) => reasonText(r, fund, r.code === 'UNDERPERFORM' ? peerOf.get(r.peerId)?.symbol : undefined))
  const numbers = [
    `${fund.symbol}: 3 เดือน ${pct(fund.perf?.ret3m)} · 6 เดือน ${pct(fund.perf?.ret6m)} · 1 ปี ${pct(fund.perf?.ret1y)} · ลดลงจากจุดสูงสุด ${formatPct(Math.abs(fund.drawdownPct), { dp: 1 })}`,
  ]
  const peerLines = better
    .slice(0, 3)
    .map(({ peer: p }) => `${p.symbol}${p.amc ? ` (${p.amc})` : ''}: 3 เดือน ${pct(p.perf?.ret3m)} · 6 เดือน ${pct(p.perf?.ret6m)} · 1 ปี ${pct(p.perf?.ret1y)}`)
  return {
    source: 'RULE',
    kind: 'SWITCH_FUND',
    severity: better.length ? 'NORMAL' : 'INFO',
    dedupeKey: `tax:switch:${fund.instrumentId}:${month}`,
    title: `ทบทวนกองลดหย่อน ${fund.symbol} — ${triggerText(s)}`,
    body: [
      'เหตุผล',
      ...reasons.map((r) => `• ${r}`),
      '',
      'ตัวเลขประกอบ',
      ...numbers.map((x) => `• ${x}`),
      '',
      ...(peerLines.length
        ? [`กองประเภทเดียวกันที่ช่วง ${s.windowMonths} เดือนนี้ทำได้ดีกว่า (ข้อมูลประกอบ ไม่ใช่คำแนะนำให้ย้าย)`, ...peerLines.map((x) => `• ${x}`)]
        : ['กองในหมวดเดียวกันที่ติดตามอยู่ไม่ได้ทำได้ดีกว่า การลดลงอาจมาจากตลาดโดยรวม — ทบทวนเหตุผลที่ถือ หรือเพิ่มกองเทียบในหน้าลดหย่อนภาษี']),
      '',
      'ข้อนี้เป็นการตรวจอัตโนมัติจากตัวเลข ไม่ได้เลือกกองปลายทางแทนคุณ — Claude จะเทียบค่าธรรมเนียม นโยบาย และความเสี่ยง แล้วเสนอว่าควรสับเปลี่ยนไหม ไปกองไหน เท่าไร ในรายงานกองลดหย่อนรอบถัดไป',
      '',
      'ข้อควรระวังถ้าจะสับเปลี่ยน',
      ...SWITCH_CAUTIONS.map((c) => `• ${c}`),
    ].join('\n'),
    ref: { instrumentId: fund.instrumentId, portfolioId: fund.portfolioIds[0], href: `${routes.tax(taxYear)}#monitor` },
    payload: {
      fundType: fund.fundType,
      fromInstrumentId: fund.instrumentId,
      fromSymbol: fund.symbol,
      reasons: s.reasons,
      reasonTexts: reasons,
      betterPeers: better.map((b) => b.peer.symbol),
      numbers: {
        windowMonths: s.windowMonths,
        fundReturnPct: s.fundReturnPct,
        drawdownPct: fund.drawdownPct,
        fund: fund.perf,
      },
      cautions: SWITCH_CAUTIONS,
    },
  }
}

export async function evaluate(ctx: RuleContext): Promise<void> {
  const { userId, today, valuation, settings } = ctx
  const year = yearOf(today)
  const month = monthKey(today)
  const facts = await loadTaxFacts(userId)
  const drafts: ActionDraft[] = []

  const holdsTaxFunds = valuation.portfolios.some((p) => p.holdings.some((h) => h.fundType && h.taxEligible))
  const current = await buildTaxPlanner(userId, year, { valuation, facts, today })

  // BR-07: someone who uses the planner needs this year's rules before anything is calculated
  if (!current.hasConfig && (holdsTaxFunds || current.profile.exists || current.profile.suggestedFrom)) {
    drafts.push({
      source: 'RULE',
      kind: 'TAX_ROOM',
      severity: 'NORMAL',
      dedupeKey: `tax:config:${year}`,
      title: `ยังไม่มีกฎภาษีของปี ${year + 543} — ระบบยังคำนวณสิทธิ์ลดหย่อนไม่ได้`,
      body: 'สร้างกฎของปีนี้จากปีก่อน (หรือค่าเริ่มต้น) แล้วตรวจกับประกาศกรมสรรพากร ระบบจึงจะคำนวณว่าซื้อกองลดหย่อนได้อีกเท่าไร',
      ref: { href: routes.tax(year) },
      payload: { taxYear: year },
    })
  }

  const room = roomAction(current, month)
  if (room) drafts.push(room)
  const cutoff = cutoffAction(current)
  if (cutoff) drafts.push(cutoff)

  // Jan–Mar: certificates of the tax year that just ended
  if (Number(today.slice(5, 7)) <= 3 && facts.boughtByYear.has(year - 1)) {
    const previous = await buildTaxPlanner(userId, year - 1, { valuation, facts, today })
    const cert = certificateAction(previous, month)
    if (cert) drafts.push(cert)
  }

  if (holdsTaxFunds) {
    const monitor = await buildFundMonitor(userId, valuation, settings)
    for (const fund of monitor.funds) {
      const draft = switchAction(fund, month, year)
      if (draft) drafts.push(draft)
    }
  }

  for (const d of drafts) await upsertAction(userId, d)
  const keys = drafts.map((d) => d.dedupeKey)
  for (const prefix of ['tax:room:', 'tax:config:', 'tax:checklist:', 'tax:switch:']) {
    await resolveActions(userId, prefix, keys.filter((k) => k.startsWith(prefix)))
  }
}
