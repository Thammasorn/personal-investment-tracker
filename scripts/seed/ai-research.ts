/**
 * Demo data for AI-15 (proposed): two daily asset-research reports (yesterday FULL for most
 * holdings with ETF / fund compositions, today NEWS with two action changes and follow-ups) and a
 * monthly strategy report with the level-by-level allocation review and a rotation plan — all
 * posted through the real ingest service. Idempotent: report ids carry the date / month.
 * Called from ./ai.ts.
 */
import { parseAiReport } from '@/domain/ai-report'
import { addDays, monthKey } from '@/domain/dates'
import { ingestReport } from '@/server/ai/ingest'
import type { SeedContext } from '../seed-demo'

const SRC = {
  nvda: 'https://investor.nvidia.com/',
  tsla: 'https://ir.tesla.com/',
  smh: 'https://www.etf.com/SMH',
  qqq: 'https://www.invesco.com/qqq-etf/',
  voo: 'https://investor.vanguard.com/investment-products/etfs/profile/voo',
  set: 'https://www.set.or.th/',
  fund: 'https://www.finnomena.com/fund/',
}

const VOO_COMP = {
  top_holdings: [
    { symbol: 'NVDA', weight_pct: 7.4 },
    { symbol: 'AAPL', weight_pct: 6.9 },
    { symbol: 'MSFT', weight_pct: 6.3 },
    { symbol: 'AMZN', weight_pct: 3.9 },
    { symbol: 'META', weight_pct: 2.8 },
    { symbol: 'AVGO', weight_pct: 2.5 },
    { symbol: 'GOOGL', weight_pct: 2.1 },
    { symbol: 'TSLA', weight_pct: 1.9 },
  ],
  sectors: [
    { key: 'Technology', weight_pct: 33 },
    { key: 'Financials', weight_pct: 13 },
    { key: 'Health Care', weight_pct: 10 },
    { key: 'Consumer Discretionary', weight_pct: 10 },
    { key: 'Communication Services', weight_pct: 9 },
    { key: 'Industrials', weight_pct: 8 },
  ],
  countries: [{ key: 'US', weight_pct: 100 }],
  currencies: [{ key: 'USD', weight_pct: 100 }],
}

const NDX_COMP = {
  top_holdings: [
    { symbol: 'NVDA', weight_pct: 9.6 },
    { symbol: 'MSFT', weight_pct: 8.4 },
    { symbol: 'AAPL', weight_pct: 8.1 },
    { symbol: 'AMZN', weight_pct: 5.5 },
    { symbol: 'AVGO', weight_pct: 5.1 },
    { symbol: 'META', weight_pct: 3.6 },
    { symbol: 'TSLA', weight_pct: 2.9 },
    { symbol: 'GOOGL', weight_pct: 2.6 },
  ],
  sectors: [
    { key: 'Technology', weight_pct: 58 },
    { key: 'Consumer Discretionary', weight_pct: 18 },
    { key: 'Communication Services', weight_pct: 15 },
  ],
  countries: [{ key: 'US', weight_pct: 97 }],
  currencies: [{ key: 'USD', weight_pct: 100 }],
}

const THAI_LARGE_COMP = {
  top_holdings: [
    { symbol: 'PTT', weight_pct: 8.5 },
    { symbol: 'ADVANC', weight_pct: 7.8 },
    { symbol: 'KBANK', weight_pct: 6.4 },
    { symbol: 'CPALL', weight_pct: 6.1 },
    { symbol: 'BDMS', weight_pct: 5.2 },
    { symbol: 'SCB', weight_pct: 4.9 },
  ],
  sectors: [
    { key: 'Energy', weight_pct: 22 },
    { key: 'Financials', weight_pct: 19 },
    { key: 'Communication Services', weight_pct: 12 },
    { key: 'Consumer Staples', weight_pct: 11 },
    { key: 'Health Care', weight_pct: 9 },
  ],
  countries: [{ key: 'TH', weight_pct: 100 }],
  currencies: [{ key: 'THB', weight_pct: 100 }],
}

export async function seedResearch(ctx: SeedContext) {
  const { userId, today } = ctx
  const d1 = addDays(today, -1)

  /* ── yesterday: FULL analyses (top-down, valuation vs peers, compositions) ── */
  const day1 = {
    report_id: `${d1}-daily-assets`,
    type: 'DAILY_ASSET_RESEARCH',
    period: { start: d1, end: d1 },
    generated_at: `${d1}T06:42:00+07:00`,
    summary: ['วิเคราะห์เต็มรอบสัปดาห์ 9 ตัว: หุ้นเทคยังนำตลาดแต่ราคาตึงตัว', 'TSLA ยังไม่เห็นความคืบหน้า robotaxi — คงถือแต่จับตา', 'กอง ThaiESG ที่ถือแพ้กลุ่มต่อเนื่อง'],
    asset_analyses: [
      {
        symbol: 'NVDA', market: 'US', kind: 'STOCK', depth: 'FULL', action: 'HOLD', conviction: 4,
        headline: 'อุตสาหกรรมชิป AI ยังโตแรง NVDA เป็นผู้นำชัด แต่ราคาแพงกว่ากลุ่มแล้ว — ถือต่อ ไม่ไล่ซื้อเพิ่ม',
        news: [{ date: d1, title: 'Microsoft และ Meta ยืนยันงบลงทุน data center ปีหน้าเพิ่มขึ้น', summary: 'ดีมานด์ GPU ยังแข็งแรงต่อเนื่องอย่างน้อยถึงกลางปีหน้า', impact: 'POS', url: SRC.nvda }],
        top_down: {
          industry: 'Semiconductors — AI accelerators',
          stage: 'GROWTH', stage_evidence: 'รายได้กลุ่มชิป AI โต 60–80% ต่อปี และ hyperscaler ทุกรายเพิ่ม capex',
          flow: 'INFLOW', flow_evidence: 'SMH มีเงินไหลเข้า 3 เดือนติด กลุ่ม semiconductor ชนะ S&P 500 ราว 9% ใน 6 เดือน',
          position: 'LEADER', position_evidence: 'ส่วนแบ่งตลาด GPU สำหรับ AI ราว 80% margin ขั้นต้นสูงกว่าคู่แข่งชัดเจน',
          valuation_vs_peers: 'EXPENSIVE', valuation_evidence: 'forward P/E ราว 34 เท่า สูงกว่า AMD และ AVGO และสูงกว่าค่าเฉลี่ย 5 ปีของตัวเองเล็กน้อย',
          metrics: { pe: 48.2, fwd_pe: 34.1, ev_ebitda: 40.5, ps: 26.3, peg: 1.3 },
          peers: [
            { symbol: 'AMD', pe: 105, fwd_pe: 31, growth_pct: 24 },
            { symbol: 'AVGO', pe: 72, fwd_pe: 30, growth_pct: 19 },
            { symbol: 'INTC', pe: null, fwd_pe: 28, growth_pct: -2 },
          ],
          fair_value: 138, upside_pct: 5.4,
        },
        risks: [
          { type: 'VALUATION', level: 'MEDIUM', text: 'ราคาสะท้อนการเติบโตสูงไว้แล้ว ถ้างบพลาดคาดเล็กน้อยอาจลงแรง' },
          { type: 'REGULATORY', level: 'MEDIUM', text: 'มาตรการจำกัดการส่งออกชิปไปจีน' },
          { type: 'CONCENTRATION', level: 'HIGH', text: 'รวมที่ถือผ่าน VOO/QQQ/กอง RMF แล้ว NVDA มีน้ำหนักสูงในพอร์ตรวม' },
        ],
        risk_level: 'MEDIUM',
        thesis_check: 'เหตุผลที่ถือ (ผู้นำ AI compute) ยังจริงทุกข้อ',
        sources: [SRC.nvda, SRC.smh],
      },
      {
        symbol: 'TSLA', market: 'US', kind: 'STOCK', depth: 'FULL', action: 'HOLD', conviction: 2,
        headline: 'ตลาดรถ EV เข้าช่วงอิ่มตัว แข่งราคาแรง TSLA เสียส่วนแบ่ง — ยังถือรอดูงบ แต่ความมั่นใจต่ำ',
        news: [{ date: d1, title: 'BYD ยอดขายยุโรปแซง Tesla เดือนที่ 3 ติด', impact: 'NEG', url: SRC.tsla }],
        top_down: {
          industry: 'Electric vehicles', stage: 'MATURE', stage_evidence: 'การเติบโตของยอดขาย EV ทั่วโลกชะลอเหลือราว 15% และมีสงครามราคา',
          flow: 'OUTFLOW', flow_evidence: 'กองทุน EV/clean-tech มีเงินไหลออกต่อเนื่อง',
          position: 'CHALLENGER', position_evidence: 'ยังเป็นเบอร์ต้นในสหรัฐ แต่ BYD นำในจีนและยุโรป',
          valuation_vs_peers: 'EXPENSIVE', valuation_evidence: 'forward P/E ราว 95 เท่า เทียบผู้ผลิตรถทั่วไป 6–20 เท่า',
          metrics: { pe: 160, fwd_pe: 95, ps: 9.8 },
          peers: [{ symbol: 'BYD', fwd_pe: 18, growth_pct: 22 }, { symbol: 'GM', fwd_pe: 6, growth_pct: 3 }, { symbol: 'RIVN', growth_pct: 12 }],
        },
        risks: [
          { type: 'BUSINESS', level: 'HIGH', text: 'ยอดส่งมอบลดลง 2 ไตรมาสติด margin ถูกกดจากการลดราคา' },
          { type: 'VALUATION', level: 'HIGH', text: 'ราคาขึ้นกับความคาดหวัง robotaxi ซึ่งยังไม่มีรายได้' },
        ],
        risk_level: 'HIGH',
        thesis_check: 'เหตุผลที่ถือ (robotaxi / energy storage) ยังไม่มีหลักฐานที่วัดผลได้',
        sources: [SRC.tsla],
      },
      {
        symbol: 'QQQ', market: 'US', kind: 'ETF', depth: 'FULL', action: 'HOLD', conviction: 3,
        headline: 'Nasdaq 100 ยังมีเงินไหลเข้า แต่ซ้ำกับหุ้นเทครายตัวที่ถืออยู่มาก — ไม่ควรเพิ่ม',
        top_down: { industry: 'US large-cap growth', stage: 'GROWTH', flow: 'INFLOW', flow_evidence: 'AUM เพิ่มขึ้นราว 4% ใน 3 เดือน', valuation_vs_peers: 'EXPENSIVE', valuation_evidence: 'P/E ดัชนีราว 33 เท่า สูงกว่าค่าเฉลี่ย 10 ปี (25 เท่า)', metrics: { pe: 33, expense_ratio: 0.2 } },
        composition: NDX_COMP,
        risks: [{ type: 'CONCENTRATION', level: 'HIGH', text: '8 อันดับแรกคิดเป็นราว 46% ของกอง และซ้ำกับ NVDA/MSFT/AAPL ที่ถือเอง' }],
        risk_level: 'MEDIUM',
        sources: [SRC.qqq],
      },
      {
        symbol: 'VOO', market: 'US', kind: 'ETF', depth: 'FULL', action: 'HOLD', conviction: 4,
        headline: 'กองหลักทั้งตลาด US ค่าธรรมเนียมต่ำ — DCA ต่อตามแผน',
        top_down: { industry: 'US broad market', stage: 'MATURE', flow: 'INFLOW', valuation_vs_peers: 'FAIR', valuation_evidence: 'P/E ราว 22 เท่า สูงกว่าค่าเฉลี่ยเล็กน้อย', metrics: { pe: 22, expense_ratio: 0.03 } },
        composition: VOO_COMP,
        risk_level: 'LOW',
        sources: [SRC.voo],
      },
      {
        symbol: 'KBANK', market: 'SET', kind: 'STOCK', depth: 'FULL', action: 'HOLD', conviction: 3,
        headline: 'ธนาคารไทยอิ่มตัว แต่ปันผลดีและราคาถูกกว่ากลุ่มเล็กน้อย — ถือรับปันผล',
        top_down: {
          industry: 'ธนาคารพาณิชย์ไทย', stage: 'MATURE', stage_evidence: 'สินเชื่อทั้งระบบโตต่ำกว่า 3%',
          flow: 'NEUTRAL', flow_evidence: 'ต่างชาติขายสุทธิกลุ่มธนาคารเล็กน้อยใน 1 เดือน แต่สถาบันในประเทศซื้อ',
          position: 'LEADER', position_evidence: 'ฐานลูกค้า digital banking ใหญ่สุด',
          valuation_vs_peers: 'CHEAP', valuation_evidence: 'P/BV 0.75 เท่า เทียบกลุ่ม 0.85 เท่า',
          metrics: { pe: 8.1, pbv: 0.75, div_yield: 5.6 },
          peers: [{ symbol: 'SCB', pe: 9.4, growth_pct: 2 }, { symbol: 'BBL', pe: 6.9, growth_pct: 4 }, { symbol: 'KTB', pe: 7.5, growth_pct: 5 }],
        },
        risks: [{ type: 'BUSINESS', level: 'MEDIUM', text: 'หนี้เสียกลุ่ม SME และสินเชื่อบ้าน' }],
        risk_level: 'MEDIUM',
        sources: [SRC.set],
      },
      {
        symbol: 'K-TNZ-ThaiESG', market: 'TH_FUND', kind: 'FUND', depth: 'FULL', action: 'HOLD', conviction: 3,
        headline: 'กองหุ้นไทย ESG แพ้ค่าเฉลี่ยกลุ่ม 6 เดือน ค่าธรรมเนียมสูงกว่า — ถ้ายังแพ้ต่อควรสับเปลี่ยน',
        fund: { category: 'Equity Large Cap (ThaiESG)', underlying: 'หุ้นไทยขนาดใหญ่ที่ผ่านเกณฑ์ ESG', peer_rank: 'ล่าง 25%', fee_pct: 1.72, return_1y_pct: -9.6, return_3y_pct: -3.1, max_drawdown_pct: -14.2, volatility_pct: 13.5, sharpe: -0.4, aum_trend: 'OUTFLOW', peers: [{ symbol: 'B-TOP-THAIESG', return_1y_pct: 3.8, fee_pct: 1.21 }, { symbol: 'SCBTHAIESG', return_1y_pct: 1.9, fee_pct: 1.05 }] },
        composition: THAI_LARGE_COMP,
        risks: [{ type: 'LIQUIDITY', level: 'LOW', text: 'lot ที่ซื้อปีนี้ยังขายไม่ได้จนครบเงื่อนไข — สับเปลี่ยนในประเภทเดียวกันเท่านั้น' }],
        risk_level: 'MEDIUM',
        sources: [SRC.fund],
      },
      {
        symbol: 'SCBRMS&P500', market: 'TH_FUND', kind: 'FUND', depth: 'FULL', action: 'HOLD', conviction: 4,
        headline: 'กอง RMF ดัชนี S&P 500 ไม่ป้องกันค่าเงิน ผลตอบแทนตามดัชนี ค่าธรรมเนียมเหมาะสม — ถือต่อ',
        fund: { category: 'US Equity (RMF)', underlying: 'ลงทุนในกองแม่ที่อิงดัชนี S&P 500', master_fund: 'iShares Core S&P 500 ETF', peer_rank: 'บน 25%', fee_pct: 0.62, return_1y_pct: 14.1, max_drawdown_pct: -9.8, aum_trend: 'INFLOW' },
        composition: VOO_COMP,
        risk_level: 'MEDIUM',
        sources: [SRC.fund],
      },
      {
        symbol: 'K-USXNDQRMF', market: 'TH_FUND', kind: 'FUND', depth: 'FULL', action: 'HOLD', conviction: 3,
        headline: 'กอง RMF Nasdaq 100 — ซ้ำกับ QQQ ที่ถือในพอร์ต US เกือบทั้งหมด',
        fund: { category: 'US Equity (RMF)', underlying: 'ดัชนี Nasdaq 100', peer_rank: 'กลางกลุ่ม', fee_pct: 0.85, return_1y_pct: 16.2, max_drawdown_pct: -15.1, aum_trend: 'INFLOW' },
        composition: NDX_COMP,
        risks: [{ type: 'CONCENTRATION', level: 'MEDIUM', text: 'ถือดัชนีเดียวกันซ้ำ 2 ที่ (QQQ + RMF นี้)' }],
        risk_level: 'MEDIUM',
        sources: [SRC.fund],
      },
      {
        symbol: 'B-TOP-THAIESG', market: 'TH_FUND', kind: 'FUND', depth: 'FULL', action: 'HOLD', conviction: 3,
        headline: 'ผลงานดีกว่ากลุ่ม ThaiESG ค่าธรรมเนียมต่ำกว่า — เป็นปลายทางที่เหมาะถ้าจะสับเปลี่ยน',
        fund: { category: 'Equity Large Cap (ThaiESG)', peer_rank: 'บน 25%', fee_pct: 1.21, return_1y_pct: 3.8, max_drawdown_pct: -7.9, aum_trend: 'INFLOW' },
        composition: THAI_LARGE_COMP,
        risk_level: 'MEDIUM',
        sources: [SRC.fund],
      },
      {
        symbol: 'AVGO', market: 'US', kind: 'STOCK', depth: 'FULL', action: 'WATCH', conviction: 3,
        headline: 'แผนซื้อ: ธุรกิจชิป custom AI โตดี แต่ราคายังสูงกว่าจุดที่ตั้งใจซื้อ — รอ',
        top_down: { industry: 'Semiconductors — networking / custom AI', stage: 'GROWTH', flow: 'INFLOW', position: 'LEADER', valuation_vs_peers: 'FAIR', metrics: { pe: 72, fwd_pe: 30 } },
        risk_level: 'MEDIUM',
        sources: [SRC.smh],
      },
    ],
    follow_ups: [],
  }

  /* ── today: NEWS for everyone, two action changes, follow-ups ── */
  const day2 = {
    report_id: `${today}-daily-assets`,
    type: 'DAILY_ASSET_RESEARCH',
    period: { start: today, end: today },
    generated_at: `${today}T06:38:00+07:00`,
    summary: ['2 ตัวเปลี่ยนคำแนะนำ: TSLA → ลดน้ำหนัก, K-TNZ-ThaiESG → สับเปลี่ยน', 'หุ้นเทค US ปรับฐานเล็กน้อยหลังขึ้นมาแรง ไม่มีข่าวลบเชิงพื้นฐาน', 'จับตางบ TSLA ในอีก 8 วัน และ FOMC'],
    asset_analyses: [
      { symbol: 'NVDA', market: 'US', depth: 'NEWS', action: 'HOLD', conviction: 4, headline: 'ราคาย่อตามกลุ่มเทค ไม่มีข่าวเชิงพื้นฐาน — ถือต่อ', news: [{ date: today, title: 'หุ้นชิปปรับฐานหลังรายงานว่าจีนเร่งพัฒนาชิป AI ในประเทศ', summary: 'ผลกระทบต่อรายได้ระยะสั้นจำกัด เพราะยอดขายจีนเหลือไม่ถึง 15%', impact: 'NEUTRAL', url: SRC.nvda }], risk_level: 'MEDIUM', sources: [SRC.nvda] },
      {
        symbol: 'TSLA', market: 'US', depth: 'NEWS', action: 'TRIM', pct: 30, conviction: 3,
        headline: 'ราคาลงเกินเงื่อนไขขายที่เขียนไว้ และยอดขายยุโรปลดต่อ — ลดน้ำหนักลง 30% ก่อนงบ',
        news: [
          { date: today, title: 'Tesla เลื่อนเปิดตัว robotaxi ในเมืองที่ 2 ไปปีหน้า', summary: 'กระทบเหตุผลที่ถือโดยตรง', impact: 'NEG', url: SRC.tsla },
          { date: d1, title: 'ยอดจดทะเบียนรถ Tesla ในเยอรมนีลด 38% YoY', impact: 'NEG', url: SRC.tsla },
        ],
        risks: [{ type: 'BUSINESS', level: 'HIGH', text: 'margin ถูกกดจากสงครามราคา' }],
        risk_level: 'HIGH',
        thesis_check: '- อ่อนลง: robotaxi เลื่อนอีกครั้ง ยังไม่มีรายได้ที่วัดได้\n- ยังจริง: ธุรกิจ energy storage โตต่อเนื่อง แต่ยังเป็นส่วนเล็กของรายได้',
        rationale:
          '- สรุป: ลดน้ำหนักลง 30% ก่อนประกาศงบ ไม่ต้องขายทั้งหมด\n- ราคา: ลงจากจุดสูงสุดราว 25% ใกล้เงื่อนไขขายที่คุณเขียนไว้\n- น้ำหนัก: 12.8% ของพอร์ต US สูงเกินบทบาทหุ้นเก็งกำไร (SPECULATIVE)\n- จะเปลี่ยนใจเมื่อ: งบไตรมาสหน้าแสดงยอดส่งมอบกลับมาโต',
        sources: [SRC.tsla],
      },
      { symbol: 'QQQ', market: 'US', depth: 'NEWS', action: 'HOLD', headline: 'ไม่มีข่าวสำคัญ ถือต่อ', news: [], sources: [] },
      { symbol: 'VOO', market: 'US', depth: 'NEWS', action: 'HOLD', headline: 'ไม่มีข่าวสำคัญ DCA ต่อตามแผน', news: [], sources: [] },
      { symbol: 'KBANK', market: 'SET', depth: 'NEWS', action: 'HOLD', headline: 'ประกาศปันผลระหว่างกาลใกล้เคียงคาด — ถือรับปันผล', news: [{ date: today, title: 'KBANK ประกาศปันผลระหว่างกาล 2.5 บาท', impact: 'POS', url: SRC.set }], sources: [SRC.set] },
      {
        symbol: 'K-TNZ-ThaiESG', market: 'TH_FUND', depth: 'NEWS', action: 'SWITCH', switch_to: 'B-TOP-THAIESG', amount_thb: 80000, conviction: 4,
        headline: 'แพ้กลุ่มต่อเนื่องครบ 6 เดือนและมีเงินไหลออก — สับเปลี่ยนไป B-TOP-THAIESG (ThaiESG เหมือนกัน)',
        news: [{ date: today, title: 'K-TNZ-ThaiESG ปรับพอร์ตเพิ่มน้ำหนักหุ้นพลังงาน', summary: 'สวนทางกับกองในกลุ่มที่ลดพลังงาน', impact: 'NEG', url: SRC.fund }],
        risks: [{ type: 'OTHER', level: 'LOW', text: 'สับเปลี่ยนข้าม บลจ. ใช้เวลา 2–4 วันทำการ' }],
        risk_level: 'MEDIUM',
        sources: [SRC.fund],
      },
      { symbol: 'SCBRMS&P500', market: 'TH_FUND', depth: 'NEWS', action: 'HOLD', headline: 'ตามดัชนี ไม่มีอะไรเปลี่ยน', news: [], sources: [] },
      { symbol: 'K-USXNDQRMF', market: 'TH_FUND', depth: 'NEWS', action: 'HOLD', headline: 'ตามดัชนี ไม่มีอะไรเปลี่ยน', news: [], sources: [] },
      { symbol: 'AAPL', market: 'US', kind: 'STOCK', depth: 'NEWS', action: 'HOLD', headline: 'ยอดขาย iPhone รุ่นใหม่ในจีนดีขึ้นเล็กน้อย — ถือต่อ', news: [{ date: today, title: 'Counterpoint: ยอดขาย iPhone ในจีนเดือนพ.ย. +6% YoY', impact: 'POS', url: 'https://www.counterpointresearch.com/' }], sources: [] },
      { symbol: 'AVGO', market: 'US', depth: 'NEWS', action: 'WATCH', headline: 'แผนซื้อ: ยังรอราคาตามเงื่อนไข', news: [], sources: [] },
    ],
    follow_ups: [
      { key: `tsla-earnings-${monthKey(addDays(today, 8))}`, symbol: 'TSLA', market: 'US', due_date: addDays(today, 9), task: 'เช็คงบ TSLA: ยอดส่งมอบ, margin รถยนต์ และไทม์ไลน์ robotaxi ใหม่ — ตัดสินใจว่าจะลดต่อหรือหยุด', reason: 'เป็นตัวชี้ขาดว่าเหตุผลที่ถือยังจริงไหม', check_depth: 'FULL', sources: [SRC.tsla] },
      { key: `fomc-${monthKey(addDays(today, 10))}`, due_date: addDays(today, 11), task: 'สรุปผล FOMC: ทิศทางดอกเบี้ยและผลต่อหุ้นเติบโต + ค่าเงินบาท', reason: 'พอร์ต US คิดเป็นราว 60% ของทั้งหมด', check_depth: 'NEWS' },
      { key: `nvda-china-export-${monthKey(today)}`, symbol: 'NVDA', market: 'US', due_date: addDays(today, 21), task: 'ติดตามว่ากระทรวงพาณิชย์สหรัฐออกกฎคุมส่งออกชิปรอบใหม่หรือไม่', check_depth: 'NEWS' },
    ],
  }

  /* ── monthly strategy review with the level-by-level allocation review ── */
  const monthly = {
    report_id: `${monthKey(today)}-monthly-allocation`,
    type: 'MONTHLY_STRATEGY_REVIEW',
    period: { start: addDays(today, -30), end: today },
    generated_at: `${today}T07:10:00+07:00`,
    summary: ['ทุกพอร์ตรวมกันพึ่งหุ้นเทค US มาก — NVDA/MSFT/AAPL ซ้ำกันใน 4 ที่', 'พอร์ตหุ้นไทยกระจุกในธนาคาร (KBANK + SCB ราว 52%)', 'เสนอโยก TSLA ส่วนหนึ่งไป VOO ทันที และเตรียมลดธนาคารเมื่อราคาถึงเป้า'],
    allocation_review: {
      levels: [
        {
          level: 'TOTAL', verdict: 'YELLOW',
          headline: 'รวมทุกพอร์ต เงินราว 60% อยู่ในสหรัฐ และหุ้นเทคคิดเป็นเกือบ 1 ใน 3 เมื่อนับรวมที่อยู่ใน ETF/กอง RMF',
          concentrations: [
            { dimension: 'SECTOR', key: 'Technology', weight_pct: 31, verdict: 'WATCH', comment: 'ใกล้เกณฑ์ 35% — ถือเองบวกผ่าน QQQ, VOO และกอง RMF Nasdaq' },
            { dimension: 'SINGLE_NAME', key: 'NVDA', weight_pct: 7.8, verdict: 'OK', comment: 'ถือเอง 5% + ผ่านกองทุนเกือบ 3%' },
            { dimension: 'CURRENCY', key: 'USD', weight_pct: 64, verdict: 'WATCH', comment: 'บาทแข็ง 10% จะทำให้พอร์ตรวมลดราว 6%' },
          ],
          risks: [{ type: 'CONCENTRATION', level: 'MEDIUM', text: 'QQQ กับกอง K-USXNDQRMF ถือดัชนีเดียวกัน — เป็นความเสี่ยงซ้อน' }],
          scenarios: [
            { name: 'หุ้นเทค US ร่วง 30%', impact_pct: -12.5, note: 'กระทบทั้งหุ้นรายตัว ETF และกอง RMF พร้อมกัน' },
            { name: 'บาทแข็งค่า 10%', impact_pct: -6.2 },
            { name: 'ดอกเบี้ยสหรัฐขึ้นอีก 0.5%', impact_pct: -4.0, note: 'หุ้นเติบโตราคาแพงอย่าง TSLA, PLTR ได้รับผลมากสุด' },
          ],
        },
        { level: 'PORTFOLIO', portfolio_ref: 'us-stock-1', verdict: 'YELLOW', headline: 'จำนวนหุ้น 14 ตัวเกินแผน และ TSLA น้ำหนักสูงเกินบทบาทเก็งกำไร', concentrations: [{ dimension: 'SINGLE_NAME', key: 'TSLA', weight_pct: 12.8, verdict: 'TOO_HIGH', comment: 'บทบาท SPECULATIVE ไม่ควรเกิน 5–8%' }] },
        { level: 'PORTFOLIO', portfolio_ref: 'th-stock-1', verdict: 'YELLOW', headline: 'ธนาคาร 52% ของพอร์ต — ดอกเบี้ยขาลงจะกด NIM ทั้งกลุ่ม', concentrations: [{ dimension: 'SECTOR', key: 'Financials', weight_pct: 52, verdict: 'TOO_HIGH' }] },
        { level: 'PORTFOLIO', portfolio_ref: 'tax-fund-1', verdict: 'GREEN', headline: 'สัดส่วน RMF/ThaiESG ตามแผน มีกอง ThaiESG หนึ่งกองที่ควรสับเปลี่ยน' },
      ],
      rotation_plan: [
        { from: { symbol: 'TSLA', market: 'US', portfolio_ref: 'us-stock-1' }, to: { symbol: 'VOO', category: 'ETF ทั้งตลาด US' }, amount_thb: 90000, reason: 'ลดน้ำหนัก TSLA ให้เหมาะกับบทบาทเก็งกำไร และเพิ่มกองหลักที่กระจายดีกว่า', risks: 'ถ้างบ TSLA ออกมาดีเกินคาดอาจพลาดรอบเด้ง', priority: 'NOW', confidence: 0.6, sources: [SRC.tsla, SRC.voo] },
        { from: { symbol: 'KBANK', market: 'SET', portfolio_ref: 'th-stock-1' }, to: { category: 'หุ้นไทยกลุ่ม Health Care / Consumer (เช่น BDMS)' }, pct: 30, reason: 'ลดการกระจุกในธนาคาร โดยรอให้ราคาถึงมูลค่าที่เหมาะสมก่อน', trigger: 'KBANK ราคาเกิน 270 บาท หรือ กนง. ส่งสัญญาณลดดอกเบี้ย', priority: 'PREPARE', due_date: addDays(today, 14) },
        { from: { symbol: 'K-USXNDQRMF', market: 'TH_FUND', portfolio_ref: 'tax-fund-1' }, to: { category: 'กอง RMF หุ้นโลกที่ไม่ใช่ US (เช่น Global ex-US)' }, reason: 'ลดการถือดัชนีซ้ำกับ QQQ และกระจายประเทศ', trigger: 'ตอนซื้อ RMF ก้อนใหม่ปลายปี — ใช้เงินใหม่แทนการขาย', priority: 'PREPARE' },
      ],
    },
    disclaimer: 'ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน ผู้ใช้เป็นผู้ตัดสินใจเอง',
  }

  for (const raw of [day1, day2, monthly]) {
    const parsed = parseAiReport(raw)
    if (!parsed.ok) throw new Error(`demo AI-15 report ${raw.report_id} invalid: ${JSON.stringify(parsed.issues)}`)
    await ingestReport(userId, parsed.data, raw as Record<string, unknown>, { notify: raw === day2 })
  }
}
