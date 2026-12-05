import { defineMessages } from '@/i18n'
import type { RiskLevel, RiskQuestionId } from './riskProfile'

type QuestionText = { q: string; hint?: string; options: string[] }
type LevelText = { name: string; description: string; implication: string }

type RiskDict = {
  questions: Record<RiskQuestionId, QuestionText>
  levels: Record<RiskLevel, LevelText>
  intro: string
  introTime: string
  questionOf: (n: number, total: number) => string
  back: string
  next: string
  seeResult: string
  answerAll: string
  saved: string
  resultTitle: string
  yourLevel: string
  levelOf: (level: number) => string
  score: (score: number, max: number) => string
  whatItMeans: string
  forAllocation: string
  sampleMix: string
  mixSafe: string
  mixBond: string
  mixEquity: string
  equityRange: (lo: number, hi: number) => string
  notAdvice: string
  retake: string
  start: string
  startFirst: string
  noResultTitle: string
  noResultBody: string
  historyTitle: string
  historySubtitle: string
  historyEmpty: string
  levelOnly: string
  current: string
  usedBy: string
  done: string
}

const th: RiskDict = {
  questions: {
    age: {
      q: 'ตอนนี้คุณอายุเท่าไร',
      hint: 'ยิ่งมีเวลาทำงานเหลือมาก ยิ่งมีเวลารอให้ตลาดฟื้น',
      options: ['60 ปีขึ้นไป', '45–59 ปี', '35–44 ปี', 'ต่ำกว่า 35 ปี'],
    },
    horizon: {
      q: 'เงินก้อนที่ลงทุนนี้ คุณตั้งใจจะไม่แตะนานแค่ไหน',
      options: ['ไม่ถึง 1 ปี', '1–3 ปี', '3–7 ปี', 'มากกว่า 7 ปี'],
    },
    income: {
      q: 'รายได้ของคุณมั่นคงแค่ไหน',
      options: [
        'ไม่แน่นอน บางเดือนไม่พอใช้',
        'พอใช้ แต่ขึ้นลงตามงาน',
        'เงินเดือนประจำ มั่นคง',
        'มั่นคง และมีรายได้มากกว่าหนึ่งทาง',
      ],
    },
    emergency: {
      q: 'ถ้ารายได้หยุดวันนี้ เงินสำรองของคุณพอใช้ได้กี่เดือน',
      hint: 'ไม่นับเงินที่ลงทุนอยู่',
      options: ['ไม่ถึง 1 เดือน', '1–3 เดือน', '3–6 เดือน', 'มากกว่า 6 เดือน'],
    },
    share: {
      q: 'เงินที่นำมาลงทุนคิดเป็นสัดส่วนเท่าไรของเงินเก็บทั้งหมด',
      hint: 'ยิ่งลงทุนเกือบทั้งหมด ยิ่งรับความผันผวนได้น้อย',
      options: ['มากกว่า 75%', '50–75%', '25–50%', 'น้อยกว่า 25%'],
    },
    experience: {
      q: 'คุณเคยลงทุนอะไรมาบ้าง',
      hint: 'เลือกข้อที่เสี่ยงที่สุดที่เคยลงทุนจริง',
      options: [
        'เงินฝาก สลากออมทรัพย์',
        'กองทุนตลาดเงิน / ตราสารหนี้',
        'กองทุนหุ้น หรือ RMF / Thai ESG',
        'หุ้นรายตัว หุ้นต่างประเทศ หรือ ETF',
      ],
    },
    goal: {
      q: 'เป้าหมายหลักของการลงทุนครั้งนี้คืออะไร',
      options: [
        'รักษาเงินต้นไว้ให้ครบ',
        'ได้ผลตอบแทนสม่ำเสมอ ชนะเงินฝากนิดหน่อย',
        'ให้เงินเติบโตระยะยาว ยอมให้ผันผวนได้',
        'ผลตอบแทนสูงที่สุด รับความผันผวนแรงได้',
      ],
    },
    drop20: {
      q: 'ถ้าพอร์ตของคุณลดลง 20% ภายในไม่กี่เดือน คุณจะทำอย่างไร',
      options: [
        'ขายทั้งหมด กลัวขาดทุนเพิ่ม',
        'ขายบางส่วนเพื่อลดความเสี่ยง',
        'ถือต่อ รอให้ฟื้น',
        'ทยอยซื้อเพิ่ม เพราะราคาถูกลง',
      ],
    },
    maxLoss: {
      q: 'ในหนึ่งปี คุณรับการขาดทุน (บนกระดาษ) ได้มากที่สุดเท่าไร โดยยังนอนหลับได้',
      options: ['ไม่เกิน 5%', '5–10%', '10–20%', 'มากกว่า 20%'],
    },
    tradeoff: {
      q: 'ถ้าลงทุน 100,000 บาท 1 ปี คุณเลือกแบบไหน',
      hint: 'กรณีดีที่สุด / กรณีแย่ที่สุด',
      options: [
        'ได้ 2,500 / ไม่ขาดทุนเลย',
        'ได้ 7,000 / ขาดทุน 1,000',
        'ได้ 15,000 / ขาดทุน 5,000',
        'ได้ 25,000 / ขาดทุน 15,000',
      ],
    },
  },
  levels: {
    1: {
      name: 'เสี่ยงต่ำ',
      description: 'คุณให้ความสำคัญกับการรักษาเงินต้นมากกว่าผลตอบแทน และไม่สบายใจเมื่อเห็นพอร์ตติดลบ',
      implication:
        'ส่วนใหญ่ควรอยู่ในเงินฝาก กองทุนตลาดเงิน และตราสารหนี้ระยะสั้น มีหุ้นได้เพียงเล็กน้อยเพื่อสู้เงินเฟ้อ',
    },
    2: {
      name: 'เสี่ยงปานกลางค่อนข้างต่ำ',
      description: 'คุณรับความผันผวนได้บ้างเพื่อให้ชนะเงินฝาก แต่ยังอยากให้เงินต้นค่อนข้างปลอดภัย',
      implication:
        'ให้ตราสารหนี้เป็นแกนหลัก แล้วเติมหุ้นหรือกองทุนหุ้นไม่เกินประมาณหนึ่งในสี่ของพอร์ต',
    },
    3: {
      name: 'เสี่ยงปานกลางค่อนข้างสูง',
      description: 'คุณยอมให้พอร์ตขึ้นลงได้พอสมควร เพื่อให้เงินเติบโตในระยะกลางถึงยาว',
      implication:
        'ผสมหุ้นกับตราสารหนี้ใกล้เคียงกัน หุ้นราว 30–50% และควรปรับสมดุล (rebalance) อย่างน้อยปีละครั้ง',
    },
    4: {
      name: 'เสี่ยงสูง',
      description: 'คุณเน้นการเติบโตระยะยาว และรับได้ถ้าพอร์ตลดลงมากในบางปี',
      implication:
        'หุ้นและกองทุนหุ้นเป็นแกนหลัก (ราว 50–75%) ส่วนที่เหลือเป็นตราสารหนี้และเงินสดไว้รองรับตอนตลาดลง',
    },
    5: {
      name: 'เสี่ยงสูงมาก',
      description: 'คุณต้องการผลตอบแทนสูงสุดในระยะยาว และยังถือต่อหรือซื้อเพิ่มได้แม้ตลาดลงแรง',
      implication:
        'ลงทุนในหุ้นได้เกือบทั้งพอร์ต (75% ขึ้นไป) แต่ควรกระจายหลายตลาด และกันเงินที่ต้องใช้ใน 1–3 ปีแยกไว้ต่างหาก',
    },
  },
  intro: 'ตอบ 10 ข้อสั้น ๆ เพื่อดูว่าคุณรับความเสี่ยงได้ระดับไหน ไม่มีคำตอบที่ถูกหรือผิด — ตอบตามที่รู้สึกจริง',
  introTime: 'ใช้เวลาประมาณ 2 นาที',
  questionOf: (n, total) => `ข้อ ${n} จาก ${total}`,
  back: 'ย้อนกลับ',
  next: 'ถัดไป',
  seeResult: 'ดูผลประเมิน',
  answerAll: 'กรุณาตอบให้ครบทุกข้อ',
  saved: 'บันทึกผลประเมินแล้ว',
  resultTitle: 'ผลประเมินของคุณ',
  yourLevel: 'ระดับความเสี่ยงที่รับได้',
  levelOf: (level) => `ระดับ ${level} จาก 5`,
  score: (score, max) => `${score} จาก ${max} คะแนน`,
  whatItMeans: 'หมายความว่าอย่างไร',
  forAllocation: 'ใช้จัดพอร์ตอย่างไร',
  sampleMix: 'ตัวอย่างสัดส่วนสำหรับระดับนี้',
  mixSafe: 'เงินสด / ตลาดเงิน',
  mixBond: 'ตราสารหนี้',
  mixEquity: 'หุ้น / กองทุนหุ้น',
  equityRange: (lo, hi) => `สินทรัพย์เติบโต (หุ้น) ที่เหมาะกับระดับนี้: ${lo}–${hi}% ของพอร์ต`,
  notAdvice: 'เป็นตัวอย่างเพื่อใช้ตั้งต้นเท่านั้น ไม่ใช่คำแนะนำการลงทุน — คุณกำหนดสัดส่วนจริงเองได้ในกลยุทธ์ของแต่ละพอร์ต',
  retake: 'ทำแบบประเมินใหม่',
  start: 'เริ่มทำแบบประเมิน',
  startFirst: 'ทำแบบประเมินครั้งแรก',
  noResultTitle: 'ยังไม่ได้ประเมินความเสี่ยง',
  noResultBody: 'ผลประเมินช่วยให้คำแนะนำสัดส่วนพอร์ตและรายงานจาก AI เหมาะกับคุณมากขึ้น',
  historyTitle: 'ประวัติการประเมิน',
  historySubtitle: 'ทำซ้ำได้เมื่อชีวิตเปลี่ยน เช่น รายได้ ครอบครัว หรือเป้าหมายใหม่',
  historyEmpty: 'ยังไม่มีประวัติ',
  levelOnly: 'ระดับนี้ถูกตั้งไว้โดยยังไม่มีแบบประเมินที่บันทึก — ทำแบบประเมินเพื่อยืนยันและเริ่มเก็บประวัติ',
  current: 'ล่าสุด',
  usedBy: 'ระดับนี้ถูกส่งให้ AI Research และใช้เป็นค่าตั้งต้นเมื่อแนะนำสัดส่วนพอร์ต',
  done: 'เสร็จสิ้น',
}

const en: RiskDict = {
  questions: {
    age: {
      q: 'How old are you?',
      hint: 'More working years ahead means more time to wait for markets to recover.',
      options: ['60 or older', '45–59', '35–44', 'Under 35'],
    },
    horizon: {
      q: 'How long do you plan to leave this money invested?',
      options: ['Less than 1 year', '1–3 years', '3–7 years', 'More than 7 years'],
    },
    income: {
      q: 'How stable is your income?',
      options: [
        'Unpredictable — some months fall short',
        'Enough, but it varies with work',
        'A steady salary',
        'Steady, with more than one source',
      ],
    },
    emergency: {
      q: 'If your income stopped today, how many months would your cash reserve last?',
      hint: 'Not counting money that is invested.',
      options: ['Less than 1 month', '1–3 months', '3–6 months', 'More than 6 months'],
    },
    share: {
      q: 'What share of your total savings is invested?',
      hint: 'The more of it is invested, the less volatility you can absorb.',
      options: ['More than 75%', '50–75%', '25–50%', 'Less than 25%'],
    },
    experience: {
      q: 'What have you invested in before?',
      hint: 'Pick the riskiest one you have actually held.',
      options: [
        'Bank deposits, savings lottery',
        'Money-market / bond funds',
        'Equity funds, RMF / Thai ESG',
        'Single stocks, foreign stocks or ETFs',
      ],
    },
    goal: {
      q: 'What is the main goal of this investment?',
      options: [
        'Keep the principal intact',
        'Steady returns, a little above deposits',
        'Long-term growth, some swings are fine',
        'The highest return, big swings are fine',
      ],
    },
    drop20: {
      q: 'Your portfolio falls 20% within a few months. What do you do?',
      options: [
        'Sell everything before it gets worse',
        'Sell part of it to cut risk',
        'Hold and wait for it to recover',
        'Buy more gradually — it is cheaper now',
      ],
    },
    maxLoss: {
      q: 'What is the largest paper loss in one year you could live with and still sleep well?',
      options: ['Up to 5%', '5–10%', '10–20%', 'More than 20%'],
    },
    tradeoff: {
      q: 'You invest ฿100,000 for a year. Which outcome range do you pick?',
      hint: 'Best case / worst case',
      options: [
        'Gain 2,500 / never lose',
        'Gain 7,000 / lose 1,000',
        'Gain 15,000 / lose 5,000',
        'Gain 25,000 / lose 15,000',
      ],
    },
  },
  levels: {
    1: {
      name: 'Low risk',
      description: 'Protecting your principal matters more than returns, and seeing losses makes you uneasy.',
      implication:
        'Keep most of it in deposits, money-market and short-term bond funds, with only a small slice of equities to keep up with inflation.',
    },
    2: {
      name: 'Moderately low risk',
      description: 'You accept some swings to beat deposits, but still want the principal fairly safe.',
      implication: 'Use bonds as the core and add equities or equity funds up to roughly a quarter of the portfolio.',
    },
    3: {
      name: 'Moderately high risk',
      description: 'You accept a fair amount of ups and downs so your money can grow over the medium to long term.',
      implication: 'A balanced mix — around 30–50% equities — rebalanced at least once a year.',
    },
    4: {
      name: 'High risk',
      description: 'You focus on long-term growth and can live with a sharp fall in some years.',
      implication:
        'Equities and equity funds are the core (about 50–75%), with bonds and cash as a cushion for downturns.',
    },
    5: {
      name: 'Very high risk',
      description: 'You want the highest long-term return and can hold — or buy more — through deep market falls.',
      implication:
        'Almost fully in equities (75%+), spread across markets, with any money needed within 1–3 years kept separately.',
    },
  },
  intro: 'Answer 10 short questions to see how much risk you are comfortable with. There are no right or wrong answers — go with what feels true.',
  introTime: 'Takes about 2 minutes',
  questionOf: (n, total) => `Question ${n} of ${total}`,
  back: 'Back',
  next: 'Next',
  seeResult: 'See my result',
  answerAll: 'Please answer every question',
  saved: 'Assessment saved',
  resultTitle: 'Your result',
  yourLevel: 'Risk level you are comfortable with',
  levelOf: (level) => `Level ${level} of 5`,
  score: (score, max) => `${score} of ${max} points`,
  whatItMeans: 'What it means',
  forAllocation: 'What it implies for allocation',
  sampleMix: 'Example mix for this level',
  mixSafe: 'Cash / money market',
  mixBond: 'Bonds',
  mixEquity: 'Equities / equity funds',
  equityRange: (lo, hi) => `Growth assets (equities) that suit this level: ${lo}–${hi}% of the portfolio`,
  notAdvice: 'An illustrative starting point, not investment advice — you set the real targets in each portfolio’s strategy.',
  retake: 'Retake the assessment',
  start: 'Start the assessment',
  startFirst: 'Take your first assessment',
  noResultTitle: 'No risk assessment yet',
  noResultBody: 'Your result helps allocation suggestions and AI reports fit you better.',
  historyTitle: 'Assessment history',
  historySubtitle: 'Retake it when life changes — income, family or a new goal.',
  historyEmpty: 'No history yet',
  levelOnly: 'This level was set without a saved assessment — take the assessment to confirm it and start a history.',
  current: 'Latest',
  usedBy: 'This level is shared with AI Research and used as the starting point for allocation suggestions.',
  done: 'Done',
}

export const riskMessages = defineMessages<RiskDict>({ th, en })
