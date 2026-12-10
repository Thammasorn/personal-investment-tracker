/**
 * Demo data for the report types that do not run every week, so every AI feature has a result to
 * show: the year-end tax fund review (TAX-06), the sinking-fund plan, an earnings digest and one
 * ad-hoc research answer asked through the MCP server (AI-16 proposed) — all posted through the
 * real ingest service. Amounts that depend on prices are read from the valuation, so the text
 * agrees with the pages. Idempotent: report ids carry the week / month / date.
 * Called from ./ai.ts.
 */
import { asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { buckets } from '@/db/schema'
import { parseAiReport } from '@/domain/ai-report'
import { addDays, diffDays, isoWeekKey, monthKey } from '@/domain/dates'
import { ingestReport } from '@/server/ai/ingest'
import { computeValuation } from '@/server/core/valuation'
import type { SeedContext } from '../seed-demo'

const baht = (n: number) => Math.round(n).toLocaleString('th-TH')
const DISCLAIMER = 'ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน ผู้ใช้เป็นผู้ตัดสินใจเอง'

export async function seedOccasionalReports(ctx: SeedContext) {
  const { userId, today } = ctx
  const valuation = await computeValuation(userId, { today })
  const pf = (key: Parameters<SeedContext['portfolioId']>[0]) => valuation.portfolios.find((p) => p.id === ctx.portfolioId(key))
  const bucketRows = await db.select().from(buckets).where(eq(buckets.userId, userId)).orderBy(asc(buckets.dueDate))
  const taxBucket = bucketRows.find((b) => b.portfolioId === ctx.portfolioId('bucketTax'))
  const insBucket = bucketRows.find((b) => b.portfolioId === ctx.portfolioId('bucketInsurance'))
  const taxPf = pf('bucketTax')
  const year = today.slice(0, 4)
  const cutoff = `${year}-12-26`

  const send = async (raw: Record<string, unknown>) => {
    const parsed = parseAiReport(raw)
    if (!parsed.ok) throw new Error(`seed/ai-occasional: invalid ${String(raw.type)} — ${parsed.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`)
    await ingestReport(userId, parsed.data, raw, { valuation, notify: false })
  }

  /* ── TAX_FUND_SWITCH_REVIEW: how to use this year's room with the money that is there ── */
  const inBucket = taxPf?.valueThb ?? 204_000
  const esgBuy = 120_000
  const rmfBuy = Math.max(0, Math.floor((inBucket - esgBuy) / 1000) * 1000)
  const rmfGap = Math.max(0, 120_000 - rmfBuy)
  await send({
    report_id: `${today}-tax`,
    type: 'TAX_FUND_SWITCH_REVIEW',
    period: { start: `${year}-01-01`, end: today },
    generated_at: `${today}T08:05:00+07:00`,
    summary: [
      `ปีภาษี ${year} ยังซื้อไม่ครบตามแผน — RMF ขาด 120,000 บาท ThaiESG ขาด 120,000 บาท และ บลจ. ส่วนใหญ่ตัดรอบ 26 ธ.ค.`,
      `เงินพัก "ลดหย่อนปลายปี" มีราว ${baht(inBucket)} บาท พอซื้อ ThaiESG ครบและ RMF ได้ ${baht(rmfBuy)} บาท`,
      'เงินใหม่ของ ThaiESG ควรเข้า B-TOP-THAIESG ไม่ใช่กองเดิมที่แพ้กลุ่มมา 6 เดือน',
    ],
    market_context: 'หุ้นไทยขนาดใหญ่แกว่งในกรอบแคบช่วงปลายปี กองลดหย่อนกลุ่มหุ้นไทยให้ผลตอบแทนต่างกันมากตามน้ำหนักหุ้นพลังงานและธนาคาร',
    body_markdown: [
      '## สิทธิที่เหลือกับเงินที่มี',
      '',
      '| ประเภท | เป้าตามแผน | ซื้อแล้ว | ยังขาด | เสนอให้ซื้อรอบนี้ |',
      '|---|---:|---:|---:|---:|',
      `| RMF | 150,000 | 30,000 | 120,000 | ${baht(rmfBuy)} |`,
      `| ThaiESG | 120,000 | 0 | 120,000 | ${baht(esgBuy)} |`,
      '',
      `เงินในเงินพักมีราว **${baht(inBucket)} บาท** จึงซื้อ ThaiESG ได้ครบก่อน แล้วใช้ส่วนที่เหลือซื้อ RMF${rmfGap > 0 ? ` ส่วน RMF ที่ยังขาดราว ${baht(rmfGap)} บาท เติมจากเงินเดือนธันวาคมได้ถ้าต้องการใช้สิทธิเต็มแผน` : ''}`,
      '',
      '## ทำไมซื้อ ThaiESG ก่อน',
      '',
      '- ระยะถือสั้นกว่า: ThaiESG ถือ 5 ปีนับจากวันที่ซื้อ ส่วน RMF ต้องถือถึงอายุ 55',
      '- สิทธิแยกจากกลุ่มเกษียณ: ไม่กินเพดานรวม 500,000 บาทของ RMF + กองทุนสำรองเลี้ยงชีพ',
      '- ประหยัดภาษีเท่ากันต่อบาทที่ซื้อ เพราะอยู่ฐานภาษีเดียวกัน',
      '',
      '## เลือกกองไหน',
      '',
      '| กอง | ประเภท | 6 เดือน | ค่าธรรมเนียมรวม | ความเห็น |',
      '|---|---|---:|---:|---|',
      '| B-TOP-THAIESG | ThaiESG | +2.4% | ต่ำกว่า | กองปลายทางของเงินใหม่ |',
      '| K-TNZ-ThaiESG | ThaiESG | −7.9% | สูงกว่า | ไม่เติมเงินใหม่ — มีคำแนะนำสับเปลี่ยนแยกไว้แล้ว |',
      '| SCBRMS&P500 | RMF | ตามดัชนี | ต่ำ | กระจายกว่ากอง Nasdaq ที่ซ้ำกับ QQQ ในพอร์ต US |',
      '| K-USXNDQRMF | RMF | ตามดัชนี | ต่ำ | ไม่เติมเพิ่ม เพราะถือดัชนีเดียวกับ QQQ อยู่แล้ว |',
      '',
      '> กฎลดหย่อนของปีนี้ในแอปยังเป็นค่าเริ่มต้น ตรวจกับประกาศกรมสรรพากรก่อนซื้อจริง',
    ].join('\n'),
    portfolio_findings: [
      { portfolio_ref: ctx.portfolioId('tax'), status: 'YELLOW', finding: 'ใช้สิทธิไปเพียง 30,000 จากแผน 270,000 บาท และเหลือเวลาไม่ถึง 3 สัปดาห์ก่อนวันตัดรอบ', metrics: { bought_thb: 30000, plan_thb: 270000 } },
    ],
    recommendations: [
      {
        kind: 'ADD',
        severity: 'CRITICAL',
        target: { symbol: 'B-TOP-THAIESG', market: 'TH_FUND', amount_thb: esgBuy, portfolio_ref: ctx.portfolioId('tax') },
        rationale: `- สรุป: ซื้อ B-TOP-THAIESG ${baht(esgBuy)} บาท ให้ครบแผน ThaiESG ของปีนี้\n- ภาษี: ประหยัดได้ราว 20% ของยอดซื้อตามฐานภาษีของคุณ\n- เงิน: ใช้จากเงินพัก "ลดหย่อนปลายปี" ที่เก็บมาทั้งปี\n- เวลา: ส่งคำสั่งก่อนวันตัดรอบ 26 ธ.ค.`,
        risks: '- ราคา: เป็นกองหุ้นไทย ราคาขึ้นลงได้ระหว่างถือ 5 ปี\n- สภาพคล่อง: ขายก่อนครบเงื่อนไขต้องคืนภาษีที่ได้ลดหย่อน',
        confidence: 0.8,
        sources: ['https://www.rd.go.th/', 'https://www.sec.or.th/'],
      },
      ...(rmfBuy > 0
        ? [
            {
              kind: 'ADD',
              severity: 'NORMAL',
              target: { symbol: 'SCBRMS&P500', market: 'TH_FUND', amount_thb: rmfBuy, portfolio_ref: ctx.portfolioId('tax') },
              rationale: `- สรุป: ซื้อ SCBRMS&P500 ${baht(rmfBuy)} บาท จากเงินพักส่วนที่เหลือ\n- ทำไมกองนี้: กระจายทั้งตลาดสหรัฐ ไม่ซ้ำกับ QQQ เท่ากอง Nasdaq\n- แผน: RMF จะยังต่ำกว่าเป้า ${baht(rmfGap)} บาท เติมได้จากเงินเดือนธันวาคม`,
              risks: '- เงื่อนไข: ต้องถือถึงอายุ 55 และซื้อต่อเนื่องอย่างน้อยปีเว้นปี\n- ค่าเงิน: กองไม่ป้องกันความเสี่ยงค่าเงินทั้งหมด',
              confidence: 0.7,
              sources: ['https://www.sec.or.th/'],
            },
          ]
        : []),
    ],
    follow_ups: [{ key: `tax-cutoff-${year}`, due_date: addDays(cutoff, -3), task: 'เช็คว่าซื้อกองลดหย่อนครบตามแผนแล้วหรือยัง และ บลจ. ไหนเลื่อนวันตัดรอบ', reason: 'สิทธิที่ไม่ได้ใช้ยกไปปีหน้าไม่ได้' }],
    disclaimer: DISCLAIMER,
  })

  /* ── SINKING_FUND_PLAN: where each bucket's money should sit until it is needed ── */
  const taxDays = taxBucket ? diffDays(today, taxBucket.dueDate) : 10
  const insMonths = insBucket ? Math.max(1, Math.round(diffDays(today, insBucket.dueDate) / 30)) : 11
  const volatile = taxPf?.holdings.filter((h) => h.assetClass === 'EQUITY').reduce((a, h) => a + h.valueThb, 0) ?? 0
  await send({
    report_id: `${monthKey(today)}-sinking`,
    type: 'SINKING_FUND_PLAN',
    period: { start: addDays(today, -30), end: today },
    generated_at: `${today}T08:20:00+07:00`,
    summary: [
      `"ลดหย่อนปลายปี" ต้องใช้เงินในอีก ${taxDays} วัน — ทุกบาทควรเป็นเงินสดหรือกองตลาดเงิน${volatile > 0 ? ` แต่ยังมีหุ้น TISCO ราว ${baht(volatile)} บาท` : ''}`,
      `"ประกันชีวิต + สุขภาพ" เพิ่งเริ่มรอบใหม่ เหลือ ${insMonths} เดือน — พักในตราสารหนี้ระยะสั้นได้ แล้วย้ายเข้ากองตลาดเงินเมื่อเหลือไม่ถึง 6 เดือน`,
      'เงินสดที่นอนเฉย ๆ ในบัญชีออมทรัพย์ได้ดอกเบี้ยต่ำกว่ากองตลาดเงินราว 1% ต่อปี',
    ],
    body_markdown: [
      '## แผนวางเงินตามเวลาที่เหลือ',
      '',
      '| เงินพัก | ใช้เงินอีก | ตอนนี้อยู่ใน | ควรอยู่ใน |',
      '|---|---|---|---|',
      `| ลดหย่อนปลายปี | ${taxDays} วัน | เงินสด, KFCASH-A${volatile > 0 ? ', หุ้น TISCO' : ''} | เงินสด / KFCASH-A เท่านั้น |`,
      `| ประกันชีวิต + สุขภาพ | ${insMonths} เดือน | เงินสด | SCBSFF ช่วงแรก → KFCASH-A เมื่อเหลือ < 6 เดือน |`,
      '',
      '## ลดหย่อนปลายปี',
      '',
      volatile > 0
        ? `หุ้น TISCO ราว ${baht(volatile)} บาทเป็นส่วนเดียวที่ราคาลงได้ก่อนวันใช้เงิน ถ้าราคาลง 15% เงินจะหายไปราว ${baht(volatile * 0.15)} บาท ซึ่งมากกว่าปันผลที่จะได้จากการถือต่อ — ขายแล้วพักเป็นเงินสดจนถึงวันซื้อกองลดหย่อน`
        : 'เงินทั้งก้อนอยู่ในที่ปลอดภัยแล้ว ไม่ต้องทำอะไรเพิ่มจนถึงวันซื้อกองลดหย่อน',
      '',
      '## ประกันชีวิต + สุขภาพ',
      '',
      '- เดือนที่ 1–5: ซื้อ SCBSFF ทุกครั้งที่เงินเข้า 3,000 บาท',
      '- เดือนที่ 6 เป็นต้นไป: หยุดซื้อ SCBSFF เงินใหม่เข้า KFCASH-A',
      '- 1 เดือนก่อนจ่าย: ขายทุกกองกลับเป็นเงินสด',
      '',
      '> ผลตอบแทนของกองตลาดเงินและตราสารหนี้ระยะสั้นเปลี่ยนตามดอกเบี้ยนโยบาย ตัวเลขข้างต้นเป็นค่าประมาณ',
    ].join('\n'),
    portfolio_findings: [
      { portfolio_ref: ctx.portfolioId('bucketTax'), status: volatile > 0 ? 'RED' : 'GREEN', finding: volatile > 0 ? `ยังมีสินทรัพย์ที่ราคาลงได้ราว ${baht(volatile)} บาท ทั้งที่ต้องใช้เงินในอีก ${taxDays} วัน` : 'เงินอยู่ในที่ปลอดภัยครบแล้ว', metrics: { days_left: taxDays } },
      { portfolio_ref: ctx.portfolioId('bucketInsurance'), status: 'GREEN', finding: `เก็บได้ตามแผน เหลือ ${insMonths} เดือน มีเวลาพอให้พักในตราสารหนี้ระยะสั้น`, metrics: { months_left: insMonths } },
    ],
    recommendations: [],
    follow_ups: [{ key: `sinking-tax-safe-${monthKey(today)}`, due_date: addDays(today, 3), task: 'เช็คว่าเงินพัก "ลดหย่อนปลายปี" ไม่มีสินทรัพย์ผันผวนเหลืออยู่แล้ว', reason: 'ใกล้วันใช้เงิน' }],
    disclaimer: DISCLAIMER,
  })

  /* ── EARNINGS_DIGEST: the latest results of what the owner holds, against expectations ── */
  await send({
    report_id: `${isoWeekKey(today)}-earnings`,
    type: 'EARNINGS_DIGEST',
    period: { start: addDays(today, -35), end: today },
    generated_at: `${today}T07:40:00+07:00`,
    summary: [
      'งบไตรมาสล่าสุดของหุ้นที่ถือ 7 ตัว: ดีกว่าคาด 4 ตามคาด 2 ต่ำกว่าคาด 1 (TSLA)',
      'ไม่มีตัวไหนที่งบทำให้เหตุผลที่ถือเปลี่ยน ยกเว้น TSLA ที่มีคำแนะนำให้ทบทวนอยู่แล้ว',
      'รอบถัดไปที่ต้องดู: AVGO (อยู่ในแผนซื้อ) และ COST ภายในสองสัปดาห์นี้',
    ],
    body_markdown: [
      '## ผลเทียบกับที่ตลาดคาด',
      '',
      '| หุ้น | รายได้ | กำไร | แนวโน้มที่บริษัทให้ | เหตุผลที่ถือ |',
      '|---|---|---|---|---|',
      '| NVDA | สูงกว่าคาด | สูงกว่าคาด | ปรับขึ้น | ยังจริง |',
      '| MSFT | สูงกว่าคาด | สูงกว่าคาด | คงเดิม | ยังจริง |',
      '| AAPL | ตามคาด | สูงกว่าคาด | คงเดิม | ยังจริง |',
      '| GOOGL | สูงกว่าคาด | สูงกว่าคาด | คงเดิม | ยังจริง |',
      '| KO | ตามคาด | ตามคาด | คงเดิม | ยังจริง — ถือรับปันผล |',
      '| KBANK | ตามคาด | ตามคาด | ระวังหนี้เสีย | ยังจริง — ถือรับปันผล |',
      '| TSLA | ต่ำกว่าคาด | ต่ำกว่าคาด | ไม่ให้ตัวเลข | อ่อนลง |',
      '',
      '## สิ่งที่ควรรู้',
      '',
      '- **หุ้นเทคขนาดใหญ่**: รายจ่ายลงทุนด้าน AI ยังเพิ่มขึ้น เป็นบวกต่อ NVDA แต่กดกระแสเงินสดอิสระของผู้ซื้อชิป',
      '- **ธนาคารไทย**: ส่วนต่างดอกเบี้ยเริ่มแคบลงตามดอกเบี้ยนโยบาย ปันผลยังจ่ายได้ตามเดิม',
      '- **TSLA**: อัตรากำไรธุรกิจรถยนต์ลดลงต่อเนื่อง ธุรกิจกักเก็บพลังงานโตแต่ยังเล็กเมื่อเทียบทั้งบริษัท',
      '',
      '> ตารางนี้เทียบกับค่าเฉลี่ยที่นักวิเคราะห์คาด ไม่ใช่การประเมินมูลค่าหุ้น',
    ].join('\n'),
    holding_findings: [
      { symbol: 'NVDA', market: 'US', signal: 'HOLD', finding: 'รายได้และกำไรสูงกว่าคาด บริษัทปรับแนวโน้มไตรมาสถัดไปขึ้น', sources: ['https://investor.nvidia.com/'] },
      { symbol: 'MSFT', market: 'US', signal: 'HOLD', finding: 'ธุรกิจคลาวด์โตเร็วกว่าคาด รายจ่ายลงทุนสูงขึ้นตามแผน', sources: ['https://www.microsoft.com/en-us/investor'] },
      { symbol: 'KBANK', market: 'SET', signal: 'HOLD', finding: 'กำไรตามคาด ตั้งสำรองหนี้เสียเพิ่มเล็กน้อย ปันผลไม่น่าเปลี่ยน', sources: ['https://www.set.or.th/'] },
      { symbol: 'TSLA', market: 'US', signal: 'REVIEW_THESIS', finding: 'รายได้และอัตรากำไรต่ำกว่าคาด และไม่ให้เป้าการส่งมอบปีหน้า', sources: ['https://ir.tesla.com/'] },
    ],
    recommendations: [],
    upcoming_events: [
      { kind: 'EARNINGS', date: addDays(today, 4), symbol: 'AVGO', market: 'US', importance: 'MEDIUM', note: 'อยู่ในแผนซื้อ — ถ้าราคาลงหลังงบอาจเข้าเงื่อนไขราคาที่ตั้งไว้', sources: ['https://investors.broadcom.com/'] },
      { kind: 'EARNINGS', date: addDays(today, 7), symbol: 'COST', market: 'US', importance: 'LOW', note: 'ถืออยู่ในพอร์ต US ดูยอดขายสาขาเดิมและรายได้ค่าสมาชิก', sources: ['https://investor.costco.com/'] },
    ],
    follow_ups: [{ key: `avgo-earnings-${monthKey(today)}`, symbol: 'AVGO', market: 'US', due_date: addDays(today, 5), task: 'อ่านงบ AVGO แล้วเช็คเงื่อนไขพื้นฐานของแผนซื้ออีกครั้ง', check_depth: 'FULL' }],
    disclaimer: DISCLAIMER,
  })

  /* ── AD_HOC: a one-off question asked from Claude Code through the MCP server ── */
  const us = pf('us')
  const rmf = pf('tax')
  const usValue = us?.valueThb ?? 0
  const rmfUsd = rmf?.holdings.filter((h) => h.symbol === 'SCBRMS&P500' || h.symbol === 'K-USXNDQRMF').reduce((a, h) => a + h.valueThb, 0) ?? 0
  const total = valuation.total.valueThb
  const exposed = usValue + rmfUsd
  const hit = exposed * 0.05
  await send({
    report_id: `adhoc-${today}-thb-strength`,
    type: 'AD_HOC',
    period: { start: today, end: today },
    generated_at: `${today}T21:15:00+07:00`,
    summary: [
      `ถ้าเงินบาทแข็งค่า 5% พอร์ตรวมจะลดราว ${baht(hit)} บาท (${((hit / total) * 100).toFixed(1)}%) โดยที่ราคาหุ้นไม่ได้เปลี่ยนเลย`,
      `เงินที่ผูกกับดอลลาร์มีราว ${baht(exposed)} บาท หรือ ${Math.round((exposed / total) * 100)}% ของทั้งหมด — พอร์ตหุ้น US บวกกอง RMF หุ้นสหรัฐ`,
      'ยังไม่จำเป็นต้องป้องกันความเสี่ยงค่าเงิน เพราะเป้าหมายหลักคือเกษียณที่อีกนานกว่า 20 ปี',
    ],
    market_context: `คำถามที่ถามผ่าน Claude Code: "ถ้าบาทแข็ง 5% พอร์ตฉันกระทบเท่าไร และควรป้องกันความเสี่ยงค่าเงินไหม" — คิดจากมูลค่าวันนี้ที่ USD/THB ${valuation.usdThb.toFixed(2)}`,
    body_markdown: [
      '## เงินส่วนไหนผูกกับดอลลาร์',
      '',
      '| ที่อยู่ของเงิน | มูลค่า (บาท) | ถ้าบาทแข็ง 5% |',
      '|---|---:|---:|',
      `| พอร์ตหุ้น US | ${baht(usValue)} | −${baht(usValue * 0.05)} |`,
      `| กอง RMF หุ้นสหรัฐ | ${baht(rmfUsd)} | −${baht(rmfUsd * 0.05)} |`,
      `| หุ้นไทย กองไทย และเงินพัก | ${baht(total - exposed)} | 0 |`,
      `| **รวม** | **${baht(total)}** | **−${baht(hit)}** |`,
      '',
      '## ควรป้องกันความเสี่ยงไหม',
      '',
      '- **เป้าหมายระยะยาว (เกษียณ)**: ไม่จำเป็น ค่าเงินขึ้นลงหักล้างกันในระยะ 10–20 ปี และการป้องกันมีต้นทุนทุกปี',
      '- **เป้าหมายใกล้ ๆ (ดาวน์คอนโด แต่งงาน)**: เงินส่วนนี้ไม่ควรอยู่ในสินทรัพย์ดอลลาร์อยู่แล้ว — ตรวจสัดส่วนของแต่ละเป้าหมายในหน้าเป้าหมาย',
      '- **ทางเลือกที่ไม่มีต้นทุน**: เงินลงทุนใหม่ของกองลดหย่อนเลือกกองที่ป้องกันค่าเงิน หรือเพิ่มน้ำหนักฝั่งไทยแทนการขายของเดิม',
      '',
      '> การคำนวณนี้ถือว่าราคาหุ้นในสกุลดอลลาร์คงที่ ในความเป็นจริงค่าเงินและราคาหุ้นมักขยับพร้อมกัน',
    ].join('\n'),
    portfolio_findings: [
      { portfolio_ref: ctx.portfolioId('us'), status: 'GREEN', finding: `มูลค่าเป็นบาทขึ้นลงตามค่าเงินเต็มจำนวน — บาทแข็ง 5% เท่ากับลดลงราว ${baht(usValue * 0.05)} บาท`, metrics: { fx_sensitivity_pct: 100 } },
    ],
    recommendations: [],
    disclaimer: DISCLAIMER,
  })
}
