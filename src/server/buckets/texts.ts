/**
 * Action-inbox wording of the bucket rules. Rules run in jobs (no request), so the locale
 * comes from the user's settings. Written for a busy non-expert: what happened, why it
 * matters, what to do.
 */
import { defineMessages } from '@/i18n'
import { formatDate, formatMoney } from '@/lib/format'

const baht = (n: number) => formatMoney(n, { dp: 0, symbol: false })

export const bucketRuleTexts = defineMessages({
  th: {
    contributionTitle: (amount: number, name: string) => `เงิน ${baht(amount)} บาทเข้า “${name}” แล้วหรือยัง?`,
    contributionBody: (day: number) =>
      `ถึงวันโอนประจำเดือน (วันที่ ${day}) แล้ว แต่ยังไม่มีบันทึกเงินเข้าเดือนนี้ — ถ้าโอนแล้วกดยืนยัน ระบบจะบอกทันทีว่าก้อนนี้ควรพักไว้ที่ไหน`,

    shortfallTitle: (name: string, amount: number) => `“${name}” น่าจะขาดประมาณ ${baht(amount)} บาท`,
    shortfallBody: (p: { due: string; projected: number; target: number; remaining: number; extra: number }) =>
      p.remaining > 0
        ? `ถ้าโอนตามแผนเดิม วันที่ ${p.due} จะมีราว ${baht(p.projected)} บาท จากที่ต้องใช้ ${baht(p.target)} บาท — เพิ่มยอดโอนอีกครั้งละ ${baht(p.extra)} บาท (เหลือ ${p.remaining} ครั้ง) หรือเติมเงินก้อนเดียวก็พอ`
        : `วันที่ ${p.due} จะมีราว ${baht(p.projected)} บาท จากที่ต้องใช้ ${baht(p.target)} บาท และไม่มียอดโอนประจำเดือนเข้าอีกแล้วก่อนถึงวันจ่าย — ต้องเติมเงินเพิ่ม หรือปรับยอด/วันครบกำหนด`,

    glideCriticalTitle: (name: string, amount: number) => `ย้ายเงิน ${baht(amount)} บาทใน “${name}” ไปที่ปลอดภัย`,
    glideCriticalBody: (p: { days: number; symbols: string; shock: number; loss: number }) =>
      `อีก ${p.days} วันต้องใช้เงินก้อนนี้ แต่ยังมีสินทรัพย์ที่ราคาผันผวนอยู่ (${p.symbols}) — ถ้าราคาลง ${p.shock}% ก่อนวันจ่าย เงินจะหายไปราว ${baht(p.loss)} บาท ควรขายแล้วพักเป็นเงินฝากหรือกองทุนตลาดเงิน`,
    glideOverdueBody: (symbols: string) =>
      `ถึงกำหนดจ่ายแล้ว แต่ยังมีสินทรัพย์ที่ราคาผันผวนอยู่ (${symbols}) — ควรขายเพื่อเตรียมจ่าย`,
    glideNormalTitle: (name: string, amount: number) => `“${name}” ถือสินทรัพย์เสี่ยงเกินเกณฑ์ ${baht(amount)} บาท`,
    glideNormalBody: (p: { pct: number; cap: number; months: number }) =>
      `ตอนนี้สินทรัพย์ที่ราคาผันผวนคิดเป็น ${p.pct}% ของเงินพักนี้ แต่ช่วงนี้ (เหลือ ${p.months} เดือนก่อนจ่าย) ตั้งเกณฑ์ไว้ไม่เกิน ${p.cap}% — ทยอยย้ายส่วนเกินไปเงินฝากหรือกองทุนตลาดเงิน`,
    glideSoonTitle: (name: string, amount: number) => `เตรียมทยอยย้ายเงิน ${baht(amount)} บาทใน “${name}”`,
    glideSoonBody: (p: { days: number; date: string; cap: number }) =>
      `อีก ${p.days} วัน (${p.date}) เงินพักนี้จะเข้าช่วงที่${p.cap > 0 ? `ถือสินทรัพย์เสี่ยงได้ไม่เกิน ${p.cap}%` : 'ไม่ควรมีสินทรัพย์ที่ราคาผันผวนเลย'} — เริ่มทยอยขายตั้งแต่ตอนนี้จะไม่ต้องรีบขายตอนราคาไม่ดี`,

    dueTitle: (name: string, days: number, amount: number) =>
      days <= 0 ? `วันนี้ถึงกำหนดจ่าย “${name}” ${baht(amount)} บาท` : `อีก ${days} วันต้องจ่าย “${name}” — เตรียม ${baht(amount)} บาท`,
    dueBody: (p: { cash: number; placed: number; short: number }) =>
      [
        `ตอนนี้มีเงินสดพร้อมจ่าย ${baht(p.cash)} บาท`,
        p.placed > 0 ? `อีก ${baht(p.placed)} บาทอยู่ในกองทุน/หุ้น ต้องสั่งขายล่วงหน้า (กองทุนใช้เวลา 1–3 วันทำการกว่าเงินจะเข้า)` : '',
        p.short > 0 ? `ยังขาดอีก ${baht(p.short)} บาท` : '',
        'จ่ายเสร็จแล้วกด “จ่ายแล้ว” เพื่อปิดรอบ',
      ]
        .filter(Boolean)
        .join(' · '),
    overdueTitle: (name: string, days: number) => `“${name}” เลยกำหนดจ่ายมา ${days} วันแล้ว — จ่ายแล้วหรือยัง?`,
    overdueBody: 'ถ้าจ่ายแล้วกด “จ่ายแล้ว” เพื่อบันทึกเงินออกและเริ่มรอบถัดไป ถ้ายังไม่ได้จ่าย ลองปรับวันครบกำหนดให้ตรงกับความจริง',

    placementTitle: (name: string, amount: number) => `เงิน ${baht(amount)} บาทใน “${name}” ยังนอนอยู่เฉย ๆ`,
    placementBody: (p: { months: number; classes: string; extra: number; volatile: boolean; cap: number }) =>
      `ยังเหลืออีก ${p.months} เดือนก่อนต้องใช้ — พักใน${p.classes}ได้ตามขั้นบันไดของเงินพักนี้${p.volatile ? ` (สินทรัพย์ที่ราคาผันผวนไม่เกิน ${p.cap}%)` : ''} คาดว่าได้เพิ่มราว ${baht(p.extra)} บาทเมื่อเทียบกับปล่อยไว้ในออมทรัพย์ · เป็นข้อเสนอแนะ คุณเป็นคนตัดสินใจ`,
  },
  en: {
    contributionTitle: (amount: number, name: string) => `Has the ${baht(amount)} THB reached “${name}” yet?`,
    contributionBody: (day: number) =>
      `The monthly transfer day (the ${day}th) has passed and no deposit is recorded this month — confirm it and the app will show where this money should wait.`,

    shortfallTitle: (name: string, amount: number) => `“${name}” is heading for a gap of about ${baht(amount)} THB`,
    shortfallBody: (p: { due: string; projected: number; target: number; remaining: number; extra: number }) =>
      p.remaining > 0
        ? `On the current plan you will have about ${baht(p.projected)} THB on ${p.due} against the ${baht(p.target)} THB you need — add ${baht(p.extra)} THB to each remaining transfer (${p.remaining} left) or top it up once.`
        : `You will have about ${baht(p.projected)} THB on ${p.due} against the ${baht(p.target)} THB you need, and no monthly transfer is left before the due date — top it up or adjust the target / due date.`,

    glideCriticalTitle: (name: string, amount: number) => `Move ${baht(amount)} THB in “${name}” to safety`,
    glideCriticalBody: (p: { days: number; symbols: string; shock: number; loss: number }) =>
      `This money is needed in ${p.days} days but still sits in assets whose price swings (${p.symbols}) — a ${p.shock}% fall before the due date would cost about ${baht(p.loss)} THB. Sell and park it in a deposit or money-market fund.`,
    glideOverdueBody: (symbols: string) => `The payment is due, yet volatile assets remain (${symbols}) — sell them to get the cash ready.`,
    glideNormalTitle: (name: string, amount: number) => `“${name}” holds ${baht(amount)} THB too much in risky assets`,
    glideNormalBody: (p: { pct: number; cap: number; months: number }) =>
      `Volatile assets are ${p.pct}% of the bucket, but with ${p.months} months to go the limit is ${p.cap}% — move the excess to a deposit or money-market fund.`,
    glideSoonTitle: (name: string, amount: number) => `Start moving ${baht(amount)} THB in “${name}”`,
    glideSoonBody: (p: { days: number; date: string; cap: number }) =>
      `In ${p.days} days (${p.date}) this bucket enters the stage where ${p.cap > 0 ? `risky assets may be at most ${p.cap}%` : 'it should hold no volatile assets at all'} — selling gradually from now avoids a forced sale at a bad price.`,

    dueTitle: (name: string, days: number, amount: number) =>
      days <= 0 ? `“${name}” is due today — ${baht(amount)} THB` : `“${name}” is due in ${days} days — have ${baht(amount)} THB ready`,
    dueBody: (p: { cash: number; placed: number; short: number }) =>
      [
        `${baht(p.cash)} THB is in cash and ready`,
        p.placed > 0 ? `${baht(p.placed)} THB is in funds / stocks and must be sold ahead (funds take 1–3 business days to pay out)` : '',
        p.short > 0 ? `still ${baht(p.short)} THB short` : '',
        'press “Paid” afterwards to close the cycle',
      ]
        .filter(Boolean)
        .join(' · '),
    overdueTitle: (name: string, days: number) => `“${name}” was due ${days} days ago — has it been paid?`,
    overdueBody: 'If it is paid, press “Paid” to record the money going out and start the next cycle. If not, adjust the due date to match reality.',

    placementTitle: (name: string, amount: number) => `${baht(amount)} THB in “${name}” is sitting idle`,
    placementBody: (p: { months: number; classes: string; extra: number; volatile: boolean; cap: number }) =>
      `There are ${p.months} months before it is needed — this bucket's ladder allows ${p.classes}${p.volatile ? ` (volatile assets up to ${p.cap}%)` : ''}, for roughly ${baht(p.extra)} THB more than leaving it in savings. A suggestion only — you decide.`,
  },
})

export const ruleDate = (d: string, locale: 'th' | 'en') => formatDate(d, locale, 'medium')
