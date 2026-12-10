import { defineMessages } from '@/i18n'
import type { ThresholdGroup, ThresholdKey } from './thresholdFields'

export type SettingsSectionKey =
  | 'profile'
  | 'risk'
  | 'thresholds'
  | 'security'
  | 'data'
  | 'tokens'
  | 'system'
  | 'taxConfig'
  | 'alerts'
  | 'about'

type Section = { title: string; description: string }
type ThresholdText = { label: string; helper: string }

type SettingsDict = {
  title: string
  subtitle: string
  backToSettings: string
  groups: { you: string; rules: string; connections: string; app: string }
  sections: Record<SettingsSectionKey, Section>
  save: string
  saved: string
  cancel: string
  notSet: string
  hub: {
    signedInAs: string
    riskLevel: (level: number) => string
    riskNone: string
    costMethod: (method: string) => string
    opensElsewhere: string
    editProfile: string
    attention: {
      title: string
      subtitle: (n: number) => string
      allGood: string
      risk: { title: string; body: string }
      tokenExpiring: (name: string, date: string) => { title: string; body: string }
      pricesStale: (n: number) => { title: string; body: string }
      pushOff: { title: string; body: string }
      emailOff: { title: string; body: string }
    }
  }
  profile: {
    accountTitle: string
    name: string
    nameHelper: string
    nameError: string
    email: string
    emailHelper: string
    displayTitle: string
    language: string
    languageHelper: string
    thai: string
    english: string
    theme: string
    themeLight: string
    themeDark: string
    themeSystem: string
    themeHelper: string
    currency: string
    currencyFixed: string
    currencyHelper: string
    calcTitle: string
    costMethod: string
    wavg: string
    wavgHelper: string
    fifo: string
    fifoHelper: string
    costMethodNote: string
    costMethodConfirmTitle: string
    costMethodConfirmBody: string
    costMethodConfirm: string
    costMethodChanged: string
    birthYear: string
    birthYearHelper: string
    birthYearError: (min: number, max: number) => string
    age: (age: number) => string
    yearCE: string
  }
  thresholds: {
    intro: string
    groups: Record<ThresholdGroup, Section>
    fields: Record<ThresholdKey, ThresholdText>
    units: { pct: string; days: string; months: string }
    defaultValue: (v: string) => string
    changed: string
    resetOne: string
    resetAll: string
    resetConfirmTitle: string
    resetConfirmBody: string
    resetDone: string
    rangeError: (min: number, max: number) => string
    integerError: string
    fixErrors: string
    nothingChanged: string
    unsaved: string
    discard: string
    perPortfolioNote: string
  }
  tokens: {
    subtitle: string
    revokedFold: (n: number) => string
    auditSummary: (when: string, total: number) => string
    auditNone: string
    auditShow: string
    auditHide: string
    page: (from: number, to: number, total: number) => string
    prev: string
    next: string
  }
  security: {
    passwordTitle: string
    passwordSubtitle: string
    currentPassword: string
    newPassword: string
    newPasswordHelper: string
    confirmPassword: string
    mismatch: string
    tooShort: string
    samePassword: string
    wrongPassword: string
    revokeOthers: string
    changePassword: string
    passwordChanged: string
    sessionsTitle: string
    sessionsSubtitle: string
    thisDevice: string
    signedInOn: (date: string) => string
    expiresOn: (date: string) => string
    unknownDevice: string
    moreSessions: (n: number) => string
    sessionInfo: string
    signOutAll: string
    signOutAllConfirmTitle: string
    signOutAllConfirmBody: string
    signedOutAll: string
    lastActive: (when: string) => string
    signOut: string
    signedOut: string
    signOutOthers: string
    signOutOthersConfirmTitle: string
    signOutOthersConfirmBody: string
    signedOutOthers: string
    showAll: (n: number) => string
    showLess: string
    showMore: string
    lockTitle: string
    lockItems: string[]
    neverTitle: string
    neverSubtitle: string
    neverItems: string[]
    keptTitle: string
    keptItems: string[]
  }
  data: {
    exportTitle: string
    exportSubtitle: string
    exportJson: string
    exportJsonHelper: string
    exportCsv: string
    exportCsvHelper: string
    exportNote: string
    rightsTitle: string
    rightsItems: string[]
    deleteTitle: string
    deleteSubtitle: string
    deleteWhat: string
    deleteItems: string[]
    deleteKeep: string
    deleteWarning: string
    deleteButton: string
    deleteDialogTitle: string
    deleteDialogBody: string
    deleteExportFirst: string
    deleteTypeEmail: (email: string) => string
    deleteEmailLabel: string
    deleteEmailMismatch: string
    deleteAck: string
    deleteConfirm: string
    deleted: string
  }
  about: {
    version: (v: string) => string
    tagline: string
    releaseTitle: string
    releaseSubtitle: string
    releaseItems: { icon: string; title: string; body: string }[]
    laterTitle: string
    laterItems: string[]
    notifyTitle: string
    notifySteps: string[]
    notifyCta: string
    tourCta: string
    disclaimerTitle: string
    disclaimerItems: string[]
    privacyTitle: string
    privacyBody: string
  }
  install: {
    title: string
    subtitle: string
    steps: string[]
    shareHint: string
    installed: string
    installButton: string
    dashboardTitle: string
    dashboardBody: string
    how: string
    dismiss: string
    otherBrowser: string
  }
  pwa: {
    offlineBanner: string
    backOnline: string
    offlineTitle: string
    offlineBody: string
    offlineRetry: string
    offlineHome: string
    offlineCached: string
    offlineCachedEmpty: string
  }
  onboarding: {
    stepOf: (n: number, total: number) => string
    skip: string
    back: string
    next: string
    finish: string
    welcomeTitle: (name: string) => string
    welcomeBody: string
    /** benefit = the headline; pain = a small prefix naming the problem it solves */
    pains: { icon: string; pain: string; benefit: string; fix: string }[]
    painPrefix: string
    riskTitle: string
    riskBody: string
    riskSkip: string
    riskDoneTitle: (level: number, name: string) => string
    riskDoneBody: string
    startTitle: string
    startBody: string
    pointers: { key: 'portfolio' | 'goal' | 'bucket' | 'ai'; icon: string; title: string; body: string; cta: string }[]
    demoTitle: string
    demoBody: string
    doneTitle: string
    doneBody: string
    doneTips: string[]
    goHome: string
  }
}

const th: SettingsDict = {
  title: 'ตั้งค่า',
  subtitle: 'ปรับแอปให้เข้ากับคุณ — ข้อมูลส่วนตัว กติกาการแจ้งเตือน ความปลอดภัย และข้อมูลของคุณ',
  backToSettings: 'ตั้งค่า',
  groups: { you: 'ตัวคุณ', rules: 'กติกาของระบบ', connections: 'การเชื่อมต่อ', app: 'ข้อมูล & แอป' },
  sections: {
    profile: { title: 'โปรไฟล์ & การแสดงผล', description: 'ชื่อ ภาษา ธีม สกุลเงิน วิธีคิดต้นทุน ปีเกิด' },
    risk: { title: 'ระดับความเสี่ยง', description: 'แบบประเมิน 10 ข้อ และประวัติการประเมิน' },
    thresholds: { title: 'เกณฑ์เตือนเริ่มต้น', description: 'ตัวเลขที่ระบบใช้ตัดสินว่า “อะไรควรดู”' },
    security: { title: 'ความปลอดภัย', description: 'รหัสผ่าน อุปกรณ์ที่เข้าสู่ระบบ และสิ่งที่แอปไม่เก็บ' },
    data: { title: 'ข้อมูลของคุณ', description: 'ส่งออกข้อมูลทั้งหมด หรือลบบัญชีถาวร' },
    tokens: { title: 'กุญแจเชื่อม AI (API token)', description: 'กุญแจที่ให้ Claude อ่านพอร์ตและส่งรายงานเข้ามา' },
    system: { title: 'ข้อมูลตลาด & ระบบ', description: 'สถานะราคา อัตราแลกเปลี่ยน และงานประจำวัน' },
    taxConfig: { title: 'กฎภาษีรายปี', description: 'ขั้นบันไดภาษีและเพดานลดหย่อนที่แก้ไขได้' },
    alerts: { title: 'การแจ้งเตือน', description: 'กฎเตือน ช่องทาง ช่วงเวลาเงียบ และสรุปรายวัน' },
    about: { title: 'เกี่ยวกับ & ติดตั้งแอป', description: 'เวอร์ชัน วิธีติดตั้งบน iPhone และข้อจำกัดความรับผิด' },
  },
  save: 'บันทึก',
  saved: 'บันทึกแล้ว',
  cancel: 'ยกเลิก',
  notSet: 'ยังไม่ได้ตั้ง',
  hub: {
    signedInAs: 'เข้าสู่ระบบในชื่อ',
    riskLevel: (level) => `ความเสี่ยงระดับ ${level}/5`,
    riskNone: 'ยังไม่ได้ประเมินความเสี่ยง',
    costMethod: (method) => `ต้นทุนแบบ ${method}`,
    opensElsewhere: 'เปิดในหน้าอื่น',
    editProfile: 'แก้ไขโปรไฟล์',
    attention: {
      title: 'ต้องดู',
      subtitle: (n) => `${n} เรื่องในการตั้งค่าที่ควรจัดการ`,
      allGood: 'การตั้งค่าเรียบร้อยดี ไม่มีอะไรต้องจัดการตอนนี้',
      risk: { title: 'ยังไม่ได้ประเมินความเสี่ยง', body: 'ตอบ 10 ข้อ (ราว 3 นาที) เพื่อให้คำแนะนำสัดส่วนการลงทุนเหมาะกับคุณ' },
      tokenExpiring: (name, date) => ({ title: `กุญแจเชื่อม AI “${name}” จะหมดอายุ ${date}`, body: 'สร้างกุญแจใหม่ก่อนหมดอายุ ไม่อย่างนั้น Claude จะส่งรายงานเข้ามาไม่ได้' }),
      pricesStale: (n) => ({ title: `ราคา ${n} ตัวไม่อัปเดต`, body: 'มูลค่าพอร์ตอาจคลาดเคลื่อน — ดูว่าตัวไหนค้างและกดอัปเดตหรือใส่ราคาเอง' }),
      pushOff: { title: 'แจ้งเตือนเด้งบนเครื่องยังไม่ได้ตั้งค่า', body: 'ตอนนี้เห็นการแจ้งเตือนเฉพาะตอนเปิดแอป (กระดิ่งมุมขวาบน)' },
      emailOff: { title: 'ระบบอีเมลยังไม่ได้ตั้งค่า', body: 'สรุปประจำวันจะยังไม่ถูกส่งทางอีเมล' },
    },
  },
  profile: {
    accountTitle: 'บัญชี',
    name: 'ชื่อที่ใช้แสดง',
    nameHelper: 'ใช้ทักทายในหน้าภาพรวมและในรายงาน',
    nameError: 'กรุณาใส่ชื่อ 1–60 ตัวอักษร',
    email: 'อีเมล',
    emailHelper: 'ใช้เข้าสู่ระบบ — เวอร์ชันนี้ยังเปลี่ยนอีเมลไม่ได้',
    displayTitle: 'การแสดงผล',
    language: 'ภาษา',
    languageHelper: 'เปลี่ยนแล้วมีผลทันทีทั้งแอป',
    thai: 'ไทย',
    english: 'English',
    theme: 'ธีม',
    themeLight: 'สว่าง',
    themeDark: 'มืด',
    themeSystem: 'ตามเครื่อง',
    themeHelper: '“ตามเครื่อง” จะสลับสว่าง/มืดตามการตั้งค่าของอุปกรณ์',
    currency: 'สกุลเงินหลักที่ใช้แสดงผล',
    currencyFixed: 'บาท (THB)',
    currencyHelper:
      'เวอร์ชันนี้รวมมูลค่าทุกพอร์ตเป็นเงินบาทเท่านั้น สินทรัพย์ดอลลาร์จะแสดงคู่กันทั้ง USD และ THB ตามอัตราแลกเปลี่ยนของวันนั้น',
    calcTitle: 'การคำนวณ',
    costMethod: 'วิธีคิดต้นทุน',
    wavg: 'ถัวเฉลี่ย (WAVG)',
    wavgHelper: 'ต้นทุนต่อหน่วย = ราคาเฉลี่ยของทุกครั้งที่ซื้อ — เข้าใจง่าย ตรงกับที่โบรกเกอร์ไทยส่วนใหญ่แสดง',
    fifo: 'เข้าก่อนออกก่อน (FIFO)',
    fifoHelper: 'เมื่อขาย ถือว่าขายล็อตที่ซื้อก่อน — กำไรที่รับรู้จะต่างจากแบบถัวเฉลี่ย',
    costMethodNote: 'มีผลกับต้นทุน กำไร/ขาดทุน และกราฟย้อนหลังของทุกพอร์ต รายการซื้อขายไม่ถูกแก้ไข',
    costMethodConfirmTitle: 'เปลี่ยนวิธีคิดต้นทุน?',
    costMethodConfirmBody:
      'ระบบจะคำนวณต้นทุนและกำไร/ขาดทุนย้อนหลังของทุกพอร์ตใหม่ ตัวเลขที่เคยเห็นอาจเปลี่ยน แต่รายการซื้อขายของคุณยังอยู่ครบ และเปลี่ยนกลับได้ทุกเมื่อ',
    costMethodConfirm: 'เปลี่ยนและคำนวณใหม่',
    costMethodChanged: 'เปลี่ยนวิธีคิดต้นทุนและคำนวณย้อนหลังใหม่แล้ว',
    birthYear: 'ปีเกิด (ค.ศ.)',
    birthYearHelper: 'ใช้คำนวณเงื่อนไขอายุ เช่น RMF ต้องถือถึงอายุ 55 ปี — เว้นว่างได้',
    birthYearError: (min, max) => `ใส่ปีเกิดเป็น ค.ศ. ระหว่าง ${min}–${max}`,
    age: (age) => `อายุประมาณ ${age} ปี`,
    yearCE: 'ค.ศ.',
  },
  thresholds: {
    intro:
      'ตัวเลขเหล่านี้คือ “เส้น” ที่ระบบใช้ตัดสินว่าเรื่องไหนควรขึ้นในสิ่งที่ต้องทำ ถ้าได้รับการเตือนถี่หรือน้อยเกินไป ปรับได้ที่นี่',
    groups: {
      watch: { title: 'ติดตามหุ้น', description: 'ใช้ตอนตรวจสุขภาพพอร์ตหุ้นรายตัว' },
      portfolio: { title: 'พอร์ตลงทุน', description: 'ใช้เมื่อพอร์ตยังไม่ได้กำหนดค่าเองในแนวทางการลงทุน (IPS — แผนที่เขียนไว้ว่าพอร์ตนี้ลงทุนอย่างไร)' },
      goal: { title: 'เป้าหมาย', description: 'ใช้ตอนจำลองโอกาสถึงเป้าหมาย (Monte Carlo — สุ่มสถานการณ์ตลาดหลายพันแบบแล้วนับว่าถึงเป้ากี่ครั้ง)' },
      tax: { title: 'กองทุนลดหย่อนภาษี', description: 'เมื่อไรควรพิจารณาสับเปลี่ยนกอง' },
      ai: { title: 'AI Research', description: 'เมื่อรายงานจาก Claude มาช้ากว่ากำหนด' },
    },
    fields: {
      minWeightPct: {
        label: 'น้ำหนักขั้นต่ำต่อหุ้น',
        helper: 'หุ้นที่มีสัดส่วนในพอร์ตน้อยกว่านี้จะถูกถามว่า “เพิ่มหรือขายออก” เพราะเล็กเกินจะมีผลกับพอร์ต',
      },
      thesisStaleDays: {
        label: 'ไม่ได้ทบทวนเหตุผลที่ถือ (thesis) นานเกิน',
        helper: 'ถ้าไม่ได้ทบทวนเหตุผลที่ถือหุ้นตัวหนึ่งนานกว่านี้ ระบบจะเตือนให้กลับมาอ่านและยืนยัน',
      },
      maxSingleNamePct: {
        label: 'บริษัทเดียวไม่ควรเกิน',
        helper: 'นับรวมทุกพอร์ต รวมส่วนที่อยู่ใน ETF/กองทุนด้วย (เช่น NVDA ที่ถือเอง + อยู่ใน QQQ) ถ้าเกินจะเตือนว่ากระจุกตัว',
      },
      maxSectorPct: {
        label: 'กลุ่มอุตสาหกรรมเดียวไม่ควรเกิน',
        helper: 'ถ้าเงินกองอยู่ในกลุ่มเดียวมากเกินนี้ ข่าวร้ายของกลุ่มนั้นจะกระทบทั้งพอร์ต',
      },
      maxCountryPct: {
        label: 'ประเทศเดียวไม่ควรเกิน',
        helper: 'ดูจากทุกพอร์ตรวมกัน รวมประเทศที่กองทุนไปลงทุนด้วย',
      },
      maxCurrencyPct: {
        label: 'เงินตราต่างประเทศสกุลเดียวไม่ควรเกิน',
        helper: 'ค่าเงินบาทไม่นับ — ถ้าถือ USD มากเกินนี้ บาทแข็งค่าจะทำให้พอร์ตลดลงพร้อมกันหมด',
      },
      defaultDrawdownPct: {
        label: 'เตือนเมื่อพอร์ตลดลงจากจุดสูงสุด (drawdown)',
        helper: 'พอร์ตที่มูลค่าลดลงจากจุดสูงสุดเกินนี้จะขึ้นสถานะแดง ให้ตัดสินใจว่าจะทำอย่างไร',
      },
      defaultRebalanceBandPct: {
        label: 'ระยะเบี่ยงที่ยอมได้ (band)',
        helper: 'สัดส่วนจริงห่างจากสัดส่วนเป้าหมายได้ไม่เกินนี้ — ถ้าเกิน ระบบจะแนะนำให้ปรับสมดุล (rebalance = ขายส่วนที่เกิน ซื้อส่วนที่ขาด)',
      },
      sharedOutflowReviewPct: {
        label: 'เงินออกจากพอร์ตที่ใช้ร่วมหลายเป้าหมาย',
        helper: 'ถ้ามีเงินออกจากพอร์ตที่เก็บเงินให้หลายเป้าหมายเกินสัดส่วนนี้ของพอร์ต ระบบจะเตือนให้ดูว่าควรปรับการแบ่งเงินระหว่างเป้าหมายหรือไม่',
      },
      goalConfidencePct: {
        label: 'โอกาสถึงเป้าที่อยากได้',
        helper: 'ใช้คำนวณ “ต้องเติมเดือนละเท่าไร” ให้มีโอกาสถึงเป้าอย่างน้อยเท่านี้ — 80% แปลว่ายอมให้พลาดได้ 1 ใน 5 ของสถานการณ์ตลาด',
      },
      goalLowChancePct: {
        label: 'เตือนเมื่อโอกาสถึงเป้าต่ำกว่า',
        helper: 'เป้าหมายที่โอกาสถึงตามกำหนดต่ำกว่านี้ จะขึ้นในสิ่งที่ต้องทำ ให้กลับไปดูแผน',
      },
      fundUnderperformMonths: {
        label: 'กองแพ้กลุ่มเดียวกันติดต่อกัน',
        helper: 'กองทุนลดหย่อนที่ผลตอบแทนแย่กว่าค่าเฉลี่ยกลุ่มติดต่อกันนานเท่านี้ จะถูกเสนอให้พิจารณาสับเปลี่ยน',
      },
      fundDrawdownPct: {
        label: 'กองลดลงจากจุดสูงสุด',
        helper: 'กองทุนลดหย่อนที่ราคาลดลงเกินนี้ จะถูกเสนอให้พิจารณาสับเปลี่ยน (ไม่ผิดเงื่อนไขภาษี)',
      },
      aiStaleGraceDays: {
        label: 'รอรายงาน AI ได้อีก',
        helper: 'ถ้ารายงานตามรอบยังไม่มาหลังครบกำหนดเกินจำนวนวันนี้ ระบบจะเตือนว่าการเชื่อมต่ออาจมีปัญหา',
      },
    },
    units: { pct: '%', days: 'วัน', months: 'เดือน' },
    defaultValue: (v) => `ค่าเริ่มต้น ${v}`,
    changed: 'ปรับเอง',
    resetOne: 'คืนค่าเริ่มต้นของช่องนี้',
    resetAll: 'ค่าเริ่มต้น',
    resetConfirmTitle: 'คืนค่าเริ่มต้นทั้งหมด?',
    resetConfirmBody: 'เกณฑ์ทุกช่องจะกลับไปใช้ค่าที่ระบบตั้งไว้ การเตือนรอบถัดไปจะใช้ค่าใหม่ทันที',
    resetDone: 'คืนค่าเริ่มต้นแล้ว',
    rangeError: (min, max) => `ใส่ค่าระหว่าง ${min}–${max}`,
    integerError: 'ใส่เป็นจำนวนเต็ม',
    fixErrors: 'ยังมีช่องที่ค่าไม่ถูกต้อง',
    nothingChanged: 'ยังไม่มีอะไรเปลี่ยน',
    unsaved: 'ยังไม่ได้บันทึก',
    discard: 'ยกเลิก',
    perPortfolioNote:
      'ค่าของพอร์ตลงทุนเป็นค่าตั้งต้นเท่านั้น — พอร์ตที่กำหนดเพดานการลดลงหรือระยะเบี่ยงไว้ในแนวทางการลงทุน (IPS) ของตัวเองจะใช้ค่านั้นก่อน',
  },
  tokens: {
    subtitle: 'กุญแจที่ให้ Claude อ่านภาพรวมพอร์ต ส่งรายงาน และจดโน้ตเข้ามาได้ — ระบบเก็บไว้แบบเข้ารหัส อ่านกลับไม่ได้',
    revokedFold: (n) => `ยกเลิกแล้ว (${n})`,
    auditSummary: (when, total) => `เรียกล่าสุด ${when} · ทั้งหมด ${total.toLocaleString('en-US')} ครั้ง`,
    auditNone: 'ยังไม่เคยมีการเรียกใช้',
    auditShow: 'ดูประวัติ',
    auditHide: 'ซ่อนประวัติ',
    page: (from, to, total) => `${from}–${to} จาก ${total}`,
    prev: 'ก่อนหน้า',
    next: 'ถัดไป',
  },
  security: {
    passwordTitle: 'เปลี่ยนรหัสผ่าน',
    passwordSubtitle: 'รหัสผ่านถูกเก็บแบบเข้ารหัสทางเดียว ไม่มีใครอ่านกลับได้ แม้แต่ระบบเอง',
    currentPassword: 'รหัสผ่านปัจจุบัน',
    newPassword: 'รหัสผ่านใหม่',
    newPasswordHelper: 'อย่างน้อย 8 ตัวอักษร ยิ่งยาวยิ่งปลอดภัย',
    confirmPassword: 'ยืนยันรหัสผ่านใหม่',
    mismatch: 'รหัสผ่านใหม่สองช่องไม่ตรงกัน',
    tooShort: 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร',
    samePassword: 'รหัสผ่านใหม่ต้องไม่เหมือนรหัสเดิม',
    wrongPassword: 'รหัสผ่านปัจจุบันไม่ถูกต้อง',
    revokeOthers: 'ออกจากระบบบนอุปกรณ์อื่นทั้งหมดด้วย',
    changePassword: 'เปลี่ยนรหัสผ่าน',
    passwordChanged: 'เปลี่ยนรหัสผ่านแล้ว',
    sessionsTitle: 'อุปกรณ์ที่เข้าสู่ระบบอยู่',
    sessionsSubtitle: 'ถ้าเห็นอุปกรณ์ที่ไม่รู้จัก ให้กดออกจากระบบเครื่องนั้น แล้วเปลี่ยนรหัสผ่าน',
    thisDevice: 'เครื่องนี้',
    signedInOn: (date) => `เข้าสู่ระบบ ${date}`,
    expiresOn: (date) => `หมดอายุ ${date}`,
    unknownDevice: 'อุปกรณ์ไม่ทราบชนิด',
    moreSessions: (n) => `และการเข้าสู่ระบบอื่นอีก ${n} รายการ`,
    sessionInfo:
      'การเข้าสู่ระบบแต่ละครั้งอยู่ได้ 30 วันนับจากการใช้งานล่าสุด ถ้าไม่ได้เปิดแอปเกินนั้นต้องเข้าสู่ระบบใหม่',
    signOutAll: 'ออกจากระบบทุกอุปกรณ์',
    signOutAllConfirmTitle: 'ออกจากระบบทุกอุปกรณ์?',
    signOutAllConfirmBody: 'ทุกเครื่องรวมถึงเครื่องนี้จะต้องเข้าสู่ระบบใหม่ และข้อมูลที่เก็บไว้ดูออฟไลน์บนเครื่องนี้จะถูกล้าง',
    signedOutAll: 'ออกจากระบบทุกอุปกรณ์แล้ว',
    lastActive: (when) => `ใช้ล่าสุด ${when}`,
    signOut: 'ออกจากระบบ',
    signedOut: 'ออกจากระบบเครื่องนั้นแล้ว',
    signOutOthers: 'ออกจากระบบเครื่องอื่นทั้งหมด',
    signOutOthersConfirmTitle: 'ออกจากระบบเครื่องอื่นทั้งหมด?',
    signOutOthersConfirmBody: 'ทุกเครื่องยกเว้นเครื่องนี้จะต้องเข้าสู่ระบบใหม่ — เครื่องนี้ยังใช้งานต่อได้ตามปกติ',
    signedOutOthers: 'ออกจากระบบเครื่องอื่นทั้งหมดแล้ว',
    showAll: (n) => `ดูทั้งหมด (${n})`,
    showLess: 'ย่อรายการ',
    showMore: 'แสดงเพิ่ม',
    lockTitle: 'แอปป้องกันข้อมูลคุณอย่างไร',
    lockItems: [
      'เข้าสู่ระบบด้วยอีเมลและรหัสผ่าน มีเจ้าของได้บัญชีเดียว',
      'โหมดซ่อนตัวเลข (ไอคอนรูปตา) สำหรับเปิดดูในที่สาธารณะ',
      'API token ของ AI เก็บเฉพาะค่า hash และแสดงตัวเต็มครั้งเดียวตอนสร้าง',
      'ออกจากระบบแล้ว ข้อมูลออฟไลน์บนเครื่องจะถูกล้างทันที',
    ],
    neverTitle: 'สิ่งที่แอปไม่เก็บ',
    neverSubtitle: 'Portracker เป็นสมุดบันทึกและเครื่องมือติดตาม ไม่ได้เชื่อมต่อหรือสั่งซื้อขายแทนคุณ',
    neverItems: [
      'รหัสผ่านหรือ PIN ของโบรกเกอร์ ธนาคาร และ บลจ.',
      'เลขบัญชีเต็ม — เก็บได้เฉพาะชื่อสถาบันและเลข 4 ตัวท้าย (ถ้าคุณใส่)',
      'เลขบัตรประชาชน เลขบัตรเครดิต หรือเอกสารยืนยันตัวตน',
      'คำสั่งซื้อขาย — แอปไม่ส่งคำสั่งใด ๆ ไปที่โบรกเกอร์',
    ],
    keptTitle: 'สิ่งที่แอปเก็บ',
    keptItems: [
      'ชื่อ อีเมล และรหัสผ่านแบบเข้ารหัสทางเดียว',
      'รายการซื้อขาย เป้าหมาย โน้ต และการตั้งค่าที่คุณบันทึกเอง',
      'ข้อมูลภาษีโดยประมาณที่คุณกรอกเพื่อคำนวณสิทธิลดหย่อน',
    ],
  },
  data: {
    exportTitle: 'ส่งออกข้อมูลทั้งหมด',
    exportSubtitle: 'ข้อมูลเป็นของคุณ ดาวน์โหลดไปเก็บหรือย้ายไปใช้ที่อื่นได้ทุกเมื่อ',
    exportJson: 'ดาวน์โหลด JSON',
    exportJsonHelper: 'ไฟล์เดียวครบทุกอย่าง เหมาะสำหรับสำรองข้อมูล',
    exportCsv: 'ดาวน์โหลด CSV',
    exportCsvHelper: 'ตารางที่เปิดใน Excel / Google Sheets ได้',
    exportNote: 'ไฟล์ที่ส่งออกมีตัวเลขการเงินของคุณและไม่ได้เข้ารหัส — เก็บไว้ในที่ปลอดภัย',
    rightsTitle: 'สิทธิของคุณตาม PDPA',
    rightsItems: [
      'ขอดูและรับสำเนาข้อมูล — ใช้ปุ่มส่งออกด้านบน',
      'แก้ไขข้อมูลให้ถูกต้อง — แก้ได้เองทุกหน้าในแอป',
      'ลบข้อมูล — ลบบัญชีและข้อมูลทั้งหมดได้ด้านล่าง',
    ],
    deleteTitle: 'ลบบัญชีและข้อมูลทั้งหมด',
    deleteSubtitle: 'ลบถาวร กู้คืนไม่ได้',
    deleteWhat: 'สิ่งที่จะถูกลบ',
    deleteItems: [
      'บัญชีผู้ใช้ รหัสผ่าน และการเข้าสู่ระบบบนทุกอุปกรณ์',
      'พอร์ต รายการซื้อขาย เป้าหมาย กลยุทธ์ เงินพักรอจ่าย และข้อมูลภาษี',
      'โน้ต รูปภาพและไฟล์แนบที่อัปโหลด',
      'รายงาน AI, API token, การแจ้งเตือน และประวัติการทบทวน',
    ],
    deleteKeep: 'ข้อมูลตลาดทั่วไป (ราคาหลักทรัพย์ อัตราแลกเปลี่ยน) ไม่ใช่ข้อมูลส่วนบุคคลและจะไม่ถูกลบ',
    deleteWarning: 'เมื่อลบแล้วไม่มีสำเนาสำรองในระบบ แนะนำให้ส่งออกข้อมูลเก็บไว้ก่อน',
    deleteButton: 'ลบบัญชีของฉัน',
    deleteDialogTitle: 'ลบบัญชีและข้อมูลทั้งหมดถาวร?',
    deleteDialogBody: 'การลบนี้ย้อนกลับไม่ได้ ข้อมูลทุกอย่างของคุณจะหายไปทันที และแอปจะกลับไปหน้าตั้งค่าเริ่มต้น',
    deleteExportFirst: 'ส่งออกข้อมูลก่อน',
    deleteTypeEmail: (email) => `พิมพ์อีเมลของคุณ (${email}) เพื่อยืนยัน`,
    deleteEmailLabel: 'อีเมลของคุณ',
    deleteEmailMismatch: 'อีเมลไม่ตรงกับบัญชีนี้',
    deleteAck: 'ฉันเข้าใจว่าข้อมูลทั้งหมดจะถูกลบถาวรและกู้คืนไม่ได้',
    deleteConfirm: 'ลบถาวร',
    deleted: 'ลบบัญชีและข้อมูลทั้งหมดแล้ว',
  },
  about: {
    version: (v) => `เวอร์ชัน ${v}`,
    tagline: 'วางแผน ติดตาม และทบทวนการลงทุนส่วนตัวในที่เดียว',
    releaseTitle: 'Release 1 มีอะไรบ้าง',
    releaseSubtitle: 'ใช้ได้ทั้งบนเว็บและติดตั้งเป็นแอปบน iPhone',
    releaseItems: [
      { icon: '🏠', title: 'ภาพรวม 1 นาที', body: 'เห็นทุกพอร์ต สถานะสีเขียว-เหลือง-แดง และสิ่งที่ต้องทำในหน้าเดียว' },
      { icon: '📊', title: 'พอร์ต & รายการซื้อขาย', body: 'หุ้น US หุ้นไทย กองทุน เงินสด นำเข้า CSV คิดต้นทุนและผลตอบแทนให้' },
      { icon: '🎯', title: 'เป้าหมาย & แผนลงทุน', body: 'ผูกพอร์ตกับเป้าหมาย เขียนกติกา (IPS) และเตือนเมื่อเบี่ยงจากแผน' },
      { icon: '👀', title: 'ติดตามหุ้น', body: 'เหตุผลการถือ (thesis) ตรวจสุขภาพพอร์ต และ watchlist' },
      { icon: '🌿', title: 'ลดหย่อนภาษี', body: 'สิทธิคงเหลือ RMF / Thai ESG เงื่อนไขถือครอง และคำแนะนำสับเปลี่ยนกอง' },
      { icon: '🐷', title: 'เงินพักรอจ่าย', body: 'วางแผนให้เงินที่รอจ่ายทำงาน โดยไม่เสี่ยงใกล้วันครบกำหนด' },
      { icon: '✨', title: 'AI Research', body: 'รับรายงานจาก Claude แล้วแปลงเป็นสิ่งที่ตัดสินใจได้' },
      { icon: '📝', title: 'โน้ต & ทบทวน', body: 'สมุดโน้ตแบบ Notion บันทึกการตัดสินใจ และรอบทบทวนรายสัปดาห์/เดือน' },
    ],
    laterTitle: 'เลื่อนไป Release 2',
    laterItems: [
      'แอป iOS แบบ native, Face ID และ Widget',
      'Sign in with Apple',
      'ข่าวราย holding อัตโนมัติ และโหมดประกาศงบ',
      'สกุลเงินหลักอื่นนอกจากบาท',
    ],
    notifyTitle: 'เปิดการแจ้งเตือน',
    notifySteps: [
      'บน iPhone ต้องติดตั้งแอปลงหน้าจอโฮมก่อน (iOS 16.4 ขึ้นไป)',
      'เปิดแอปจากไอคอนบนหน้าจอโฮม แล้วไปที่หน้า “แจ้งเตือน”',
      'กด “เปิดการแจ้งเตือนบนเครื่องนี้” และอนุญาตเมื่อ iOS ถาม',
    ],
    notifyCta: 'ไปที่หน้าแจ้งเตือน',
    tourCta: 'ดูทัวร์แนะนำแอปอีกครั้ง',
    disclaimerTitle: 'ข้อจำกัดความรับผิด',
    disclaimerItems: [
      'Portracker เป็นเครื่องมือส่วนบุคคลสำหรับจัดระเบียบและติดตามการลงทุน ไม่ใช่บริการแนะนำการลงทุน',
      'ข้อความและรายงานจาก AI เป็นข้อมูลประกอบการตัดสินใจเท่านั้น — คุณเป็นผู้ตัดสินใจเอง',
      'ตัวเลขภาษี เพดานลดหย่อน และราคาเป็นค่าประมาณ โปรดตรวจสอบกับประกาศกรมสรรพากรและแหล่งข้อมูลทางการก่อนใช้จริง',
      'แอปไม่ส่งคำสั่งซื้อขาย ทุกรายการเกิดขึ้นที่โบรกเกอร์ของคุณเอง',
      'ผลตอบแทนในอดีตไม่ได้ยืนยันผลตอบแทนในอนาคต การลงทุนมีความเสี่ยง',
    ],
    privacyTitle: 'ข้อมูลอยู่ที่ไหน',
    privacyBody:
      'ข้อมูลทั้งหมดอยู่ในฐานข้อมูลของระบบที่คุณติดตั้งเอง ไม่มีการส่งให้บุคคลที่สาม ยกเว้นการดึงราคาตลาด (ส่งเฉพาะชื่อหลักทรัพย์) และรายงานที่ Claude ของคุณส่งเข้ามาผ่าน token',
  },
  install: {
    title: 'ติดตั้งบน iPhone',
    subtitle: 'เปิดจากหน้าจอโฮมได้เหมือนแอป เต็มจอ ดูข้อมูลล่าสุดได้แม้ไม่มีเน็ต',
    steps: [
      'เปิด Portracker ใน Safari',
      'แตะปุ่ม “แชร์” (สี่เหลี่ยมมีลูกศรชี้ขึ้น)',
      'เลื่อนลงแล้วแตะ “เพิ่มไปยังหน้าจอโฮม” (Add to Home Screen)',
      'แตะ “เพิ่ม” — ไอคอน Portracker จะอยู่บนหน้าจอโฮม',
    ],
    shareHint: 'ปุ่มแชร์อยู่แถบล่างของ Safari',
    installed: 'ติดตั้งบนเครื่องนี้แล้ว',
    installButton: 'ติดตั้งแอป',
    dashboardTitle: 'ติดตั้ง Portracker ไว้บนหน้าจอโฮม',
    dashboardBody: 'แตะ “แชร์” แล้วเลือก “เพิ่มไปยังหน้าจอโฮม” — เปิดดูได้ใน 1 นาทีทุกวัน และรับการแจ้งเตือนได้',
    how: 'ดูวิธีติดตั้ง',
    dismiss: 'ไม่ต้องแสดงอีก',
    otherBrowser: 'บน Android / คอมพิวเตอร์: เปิดเมนูของเบราว์เซอร์แล้วเลือก “ติดตั้งแอป” หรือ “เพิ่มไปยังหน้าจอหลัก”',
  },
  pwa: {
    offlineBanner: 'ออฟไลน์ — กำลังแสดงข้อมูลล่าสุดที่บันทึกไว้',
    backOnline: 'กลับมาออนไลน์แล้ว',
    offlineTitle: 'ตอนนี้ออฟไลน์อยู่',
    offlineBody: 'หน้านี้ยังไม่เคยถูกเปิดบนเครื่องนี้ จึงยังไม่มีข้อมูลเก็บไว้ ลองเปิดหน้าที่เคยดูแล้ว หรือเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่',
    offlineRetry: 'ลองใหม่',
    offlineHome: 'ไปหน้าภาพรวม',
    offlineCached: 'หน้าที่ดูแบบออฟไลน์ได้',
    offlineCachedEmpty: 'ยังไม่มีหน้าที่เก็บไว้บนเครื่องนี้',
  },
  onboarding: {
    stepOf: (n, total) => `ขั้นที่ ${n} จาก ${total}`,
    skip: 'ข้ามไปก่อน',
    back: 'ย้อนกลับ',
    next: 'ถัดไป',
    finish: 'เริ่มใช้งาน',
    // a name that already starts with "คุณ" must not become "คุณคุณ…"
    welcomeTitle: (name) => `ยินดีต้อนรับ${name ? ` คุณ${name.replace(/^คุณ\s*/, '')}` : ''}`,
    welcomeBody: 'Portracker ช่วยให้การลงทุนหลายที่ของคุณกลับมาอยู่ในที่เดียว และบอกคุณเฉพาะเรื่องที่ควรดู — ใช้เวลาวันละราว 1 นาที',
    pains: [
      { icon: '🧩', pain: 'พอร์ตกระจัดกระจาย', benefit: 'เห็นทุกพอร์ตในหน้าเดียว', fix: 'รวมหุ้น US หุ้นไทย กองทุน และเงินพัก ไว้ในภาพรวมหน้าเดียว' },
      { icon: '🎯', pain: 'ไม่มีเป้าหมาย', benefit: 'ทุกพอร์ตมีเป้าหมายและแผนชัด', fix: 'ผูกทุกพอร์ตกับเป้าหมายและกติกาที่คุณเขียนเอง แล้วเตือนเมื่อเบี่ยงจากแผน' },
      { icon: '🔎', pain: 'ติดตามไม่ทัน', benefit: 'บอกเฉพาะเรื่องที่ต้องทำ', fix: 'ระบบไล่ดูให้ทุกวัน แล้วบอกเฉพาะ “สิ่งที่ต้องทำ” ไม่ต้องเปิดดูทีละตัว' },
      { icon: '🐷', pain: 'เงินพักนิ่ง', benefit: 'เงินพักรอจ่ายก็ได้ผลตอบแทน', fix: 'วางแผนให้เงินที่รอจ่ายปลายปีได้ผลตอบแทน โดยไม่เสี่ยงใกล้วันต้องใช้' },
    ],
    painPrefix: 'แก้ปัญหา',
    riskTitle: 'คุณรับความเสี่ยงได้แค่ไหน',
    riskBody: 'ไม่บังคับ — แต่ช่วยให้คำแนะนำสัดส่วนพอร์ตและรายงาน AI เหมาะกับคุณ ทำทีหลังได้ในตั้งค่า',
    riskSkip: 'ทำทีหลัง',
    riskDoneTitle: (level, name) => `ระดับ ${level}/5 · ${name}`,
    riskDoneBody: 'บันทึกแล้ว ดูรายละเอียดหรือทำใหม่ได้ที่ ตั้งค่า › ระดับความเสี่ยง',
    startTitle: 'เริ่มจากตรงไหนดี',
    startBody: 'เลือกทำอย่างใดอย่างหนึ่งก่อนก็ได้ ที่เหลือค่อยกลับมาเติม',
    pointers: [
      { key: 'portfolio', icon: '📊', title: 'สร้างพอร์ตแรก', body: 'เพิ่มพอร์ตแล้วบันทึกหรือนำเข้ารายการซื้อขายจากไฟล์ CSV', cta: 'ไปที่พอร์ตลงทุน' },
      { key: 'goal', icon: '🎯', title: 'ตั้งเป้าหมาย', body: 'เช่น เกษียณ ดาวน์บ้าน เงินสำรอง แล้วผูกพอร์ตเข้ากับเป้าหมาย', cta: 'ไปที่เป้าหมาย' },
      { key: 'bucket', icon: '🐷', title: 'ตั้งก้อนเงินพักรอจ่าย', body: 'เช่น เบี้ยประกันปลายปี หรือเงินซื้อกองลดหย่อน ระบบช่วยวางแผนที่พักเงิน', cta: 'ไปที่เงินพักรอจ่าย' },
      { key: 'ai', icon: '✨', title: 'ต่อ Claude เป็นผู้ช่วยวิจัย', body: 'คัดลอก prompt สำเร็จรูปไปตั้ง scheduled task ให้ส่งรายงานเข้ามาทุกสัปดาห์', cta: 'ดู prompt ตัวอย่าง' },
    ],
    demoTitle: 'อยากลองข้อมูลตัวอย่างก่อน?',
    demoBody: 'ผู้ดูแลระบบสร้างบัญชีเดโมที่มีข้อมูลครบทุกโมดูลได้ด้วยคำสั่ง npm run seed:demo บนระบบที่ยังไม่มีเจ้าของ',
    doneTitle: 'พร้อมแล้ว',
    doneBody: 'เปิดหน้าภาพรวมทุกวันสัก 1 นาที ถ้าทุกอย่างเป็นสีเขียวก็ปิดแอปได้เลย',
    doneTips: [
      'ติดตั้งลงหน้าจอโฮมของ iPhone เพื่อเปิดได้เร็วและรับการแจ้งเตือน',
      'แตะไอคอนรูปตาเพื่อซ่อนตัวเลขเมื่ออยู่ในที่สาธารณะ',
      'กลับมาที่ตั้งค่าเพื่อปรับเกณฑ์เตือนเมื่อไรก็ได้',
    ],
    goHome: 'ไปหน้าภาพรวม',
  },
}

const en: SettingsDict = {
  title: 'Settings',
  subtitle: 'Make the app fit you — profile, alert rules, security and your data',
  backToSettings: 'Settings',
  groups: { you: 'You', rules: 'System rules', connections: 'Connections', app: 'Data & app' },
  sections: {
    profile: { title: 'Profile & display', description: 'Name, language, theme, currency, cost basis, birth year' },
    risk: { title: 'Risk level', description: 'A 10-question assessment and its history' },
    thresholds: { title: 'Default thresholds', description: 'The numbers that decide what needs attention' },
    security: { title: 'Security', description: 'Password, signed-in devices and what is never stored' },
    data: { title: 'Your data', description: 'Export everything or delete the account for good' },
    tokens: { title: 'AI connection keys (API tokens)', description: 'Keys that let Claude send reports in' },
    system: { title: 'Market data & system', description: 'Price status, FX rates and daily jobs' },
    taxConfig: { title: 'Yearly tax rules', description: 'Editable tax brackets and deduction caps' },
    alerts: { title: 'Alerts', description: 'Alert rules, channels, quiet hours and the daily digest' },
    about: { title: 'About & install', description: 'Version, installing on iPhone and the disclaimer' },
  },
  save: 'Save',
  saved: 'Saved',
  cancel: 'Cancel',
  notSet: 'Not set',
  hub: {
    signedInAs: 'Signed in as',
    riskLevel: (level) => `Risk level ${level}/5`,
    riskNone: 'No risk assessment yet',
    costMethod: (method) => `${method} cost basis`,
    opensElsewhere: 'Opens another page',
    editProfile: 'Edit profile',
    attention: {
      title: 'Needs a look',
      subtitle: (n) => `${n} setting${n === 1 ? '' : 's'} worth sorting out`,
      allGood: 'Your settings look fine — nothing to sort out right now',
      risk: { title: 'Risk profile not assessed yet', body: 'Answer 10 questions (about 3 minutes) so allocation suggestions fit you' },
      tokenExpiring: (name, date) => ({ title: `AI connection key “${name}” expires ${date}`, body: 'Create a new key before then, or Claude can no longer send reports in' }),
      pricesStale: (n) => ({ title: `${n} price${n === 1 ? ' is' : 's are'} out of date`, body: 'Portfolio values may be off — see which ones and refresh or enter them by hand' }),
      pushOff: { title: 'Phone notifications are not set up', body: 'For now you only see alerts when you open the app (the bell, top right)' },
      emailOff: { title: 'Email is not set up', body: 'The daily summary is not emailed yet' },
    },
  },
  profile: {
    accountTitle: 'Account',
    name: 'Display name',
    nameHelper: 'Used to greet you on the overview and in reports',
    nameError: 'Enter a name of 1–60 characters',
    email: 'Email',
    emailHelper: 'Used to sign in — it cannot be changed in this release',
    displayTitle: 'Display',
    language: 'Language',
    languageHelper: 'Takes effect across the app right away',
    thai: 'ไทย',
    english: 'English',
    theme: 'Theme',
    themeLight: 'Light',
    themeDark: 'Dark',
    themeSystem: 'System',
    themeHelper: '“System” follows your device’s light / dark setting',
    currency: 'Display currency',
    currencyFixed: 'Thai baht (THB)',
    currencyHelper:
      'This release totals every portfolio in baht only. US-dollar assets are shown in both USD and THB at that day’s exchange rate.',
    calcTitle: 'Calculation',
    costMethod: 'Cost-basis method',
    wavg: 'Weighted average (WAVG)',
    wavgHelper: 'Unit cost = the average price of all your buys — simple, and what most Thai brokers show',
    fifo: 'First in, first out (FIFO)',
    fifoHelper: 'A sale is taken from the oldest lot first — realised gains differ from the average method',
    costMethodNote: 'Affects cost, gain / loss and historical charts of every portfolio. Transactions are not modified.',
    costMethodConfirmTitle: 'Change the cost-basis method?',
    costMethodConfirmBody:
      'Cost and gain / loss history of every portfolio will be recalculated. Numbers you have seen may change, but your transactions stay intact and you can switch back at any time.',
    costMethodConfirm: 'Change and recalculate',
    costMethodChanged: 'Cost-basis method changed and history recalculated',
    birthYear: 'Birth year (CE)',
    birthYearHelper: 'Used for age rules such as holding RMF until 55 — optional',
    birthYearError: (min, max) => `Enter a year between ${min} and ${max}`,
    age: (age) => `About ${age} years old`,
    yearCE: 'CE',
  },
  thresholds: {
    intro:
      'These numbers are the lines the app uses to decide what shows up in your to-do list. If alerts feel too frequent or too rare, tune them here.',
    groups: {
      watch: { title: 'Stock watch', description: 'Used by the single-stock portfolio health check' },
      portfolio: { title: 'Portfolios', description: 'Used when a portfolio has no value of its own in its strategy (IPS)' },
      goal: { title: 'Goals', description: 'Used when simulating the chance of reaching a goal (Monte Carlo)' },
      tax: { title: 'Tax-saving funds', description: 'When to consider switching funds' },
      ai: { title: 'AI Research', description: 'When a report from Claude is overdue' },
    },
    fields: {
      minWeightPct: {
        label: 'Minimum weight per stock',
        helper: 'Holdings below this share of the portfolio are flagged “add or sell” — too small to matter',
      },
      thesisStaleDays: {
        label: 'Thesis considered stale after',
        helper: 'If you have not reviewed why you hold a stock for longer than this, you are asked to re-read and confirm it',
      },
      maxSingleNamePct: {
        label: 'Max in one company',
        helper: 'Across all portfolios, including what sits inside ETFs / funds (e.g. NVDA held directly + inside QQQ)',
      },
      maxSectorPct: {
        label: 'Max in one sector',
        helper: 'Too much in one sector means one piece of bad news hits the whole portfolio',
      },
      maxCountryPct: {
        label: 'Max in one country',
        helper: 'All portfolios together, including the countries funds invest in',
      },
      maxCurrencyPct: {
        label: 'Max in one foreign currency',
        helper: 'THB is not counted — with too much USD a stronger baht pulls everything down at once',
      },
      defaultDrawdownPct: {
        label: 'Alert when a portfolio falls from its peak by',
        helper: 'A portfolio down more than this from its high turns red so you can decide what to do',
      },
      defaultRebalanceBandPct: {
        label: 'Allowed drift from target weights',
        helper: 'When actual weights drift further than this from target, a rebalance is suggested',
      },
      sharedOutflowReviewPct: {
        label: 'Money leaving a portfolio shared by several goals',
        helper: 'When more than this share of a portfolio that holds money for several goals leaves it, you are reminded to check how it is split between the goals',
      },
      goalConfidencePct: {
        label: 'Chance of reaching a goal to aim for',
        helper: 'Used for “how much a month” so the chance of reaching the goal is at least this — 80% means 1 in 5 market scenarios may still miss',
      },
      goalLowChancePct: {
        label: 'Flag a goal when its chance is below',
        helper: 'A goal whose chance of being reached on time is below this shows up in your to-do list',
      },
      fundUnderperformMonths: {
        label: 'Fund lags its peers for',
        helper: 'A tax-saving fund that trails its category average this many months in a row is suggested for a switch',
      },
      fundDrawdownPct: {
        label: 'Fund falls from its peak by',
        helper: 'A tax-saving fund down more than this is suggested for a switch (which keeps the tax benefit)',
      },
      aiStaleGraceDays: {
        label: 'Grace period for AI reports',
        helper: 'If a scheduled report is later than this many days, you are warned that the connection may be broken',
      },
    },
    units: { pct: '%', days: 'days', months: 'months' },
    defaultValue: (v) => `Default ${v}`,
    changed: 'Custom',
    resetOne: 'Reset this field to its default',
    resetAll: 'Defaults',
    resetConfirmTitle: 'Reset everything to defaults?',
    resetConfirmBody: 'Every threshold goes back to the built-in value. The next check uses the new values right away.',
    resetDone: 'Defaults restored',
    rangeError: (min, max) => `Enter a value between ${min} and ${max}`,
    integerError: 'Enter a whole number',
    fixErrors: 'Some fields still have invalid values',
    nothingChanged: 'Nothing has changed yet',
    unsaved: 'Unsaved changes',
    discard: 'Discard',
    perPortfolioNote:
      'Portfolio values are only fallbacks — a portfolio with its own drawdown limit or band in its strategy uses that first.',
  },
  tokens: {
    subtitle: 'Keys that let Claude read your portfolio snapshot, send reports and write notes — stored hashed, never readable again',
    revokedFold: (n) => `Revoked (${n})`,
    auditSummary: (when, total) => `Last call ${when} · ${total.toLocaleString('en-US')} in total`,
    auditNone: 'No calls yet',
    auditShow: 'Show history',
    auditHide: 'Hide history',
    page: (from, to, total) => `${from}–${to} of ${total}`,
    prev: 'Previous',
    next: 'Next',
  },
  security: {
    passwordTitle: 'Change password',
    passwordSubtitle: 'Passwords are stored one-way hashed — nobody can read them back, not even the system',
    currentPassword: 'Current password',
    newPassword: 'New password',
    newPasswordHelper: 'At least 8 characters — longer is safer',
    confirmPassword: 'Confirm new password',
    mismatch: 'The two new passwords do not match',
    tooShort: 'The password must be at least 8 characters',
    samePassword: 'The new password must differ from the current one',
    wrongPassword: 'The current password is incorrect',
    revokeOthers: 'Also sign out of all other devices',
    changePassword: 'Change password',
    passwordChanged: 'Password changed',
    sessionsTitle: 'Signed-in devices',
    sessionsSubtitle: 'If you see a device you do not recognise, sign it out and change your password',
    thisDevice: 'This device',
    signedInOn: (date) => `Signed in ${date}`,
    expiresOn: (date) => `Expires ${date}`,
    unknownDevice: 'Unknown device',
    moreSessions: (n) => `and ${n} more sign-in${n === 1 ? '' : 's'}`,
    sessionInfo: 'Each sign-in lasts 30 days from its last use. If the app is not opened for longer, you sign in again.',
    signOutAll: 'Sign out of all devices',
    signOutAllConfirmTitle: 'Sign out of all devices?',
    signOutAllConfirmBody: 'Every device including this one must sign in again, and the offline copy kept on this device is cleared.',
    signedOutAll: 'Signed out of all devices',
    lastActive: (when) => `Last active ${when}`,
    signOut: 'Sign out',
    signedOut: 'That device is signed out',
    signOutOthers: 'Sign out all other devices',
    signOutOthersConfirmTitle: 'Sign out all other devices?',
    signOutOthersConfirmBody: 'Every device except this one must sign in again — this device stays signed in.',
    signedOutOthers: 'Signed out all other devices',
    showAll: (n) => `Show all (${n})`,
    showLess: 'Show less',
    showMore: 'Show more',
    lockTitle: 'How the app protects your data',
    lockItems: [
      'Sign-in with email and password; only one owner account can exist',
      'Privacy mode (the eye icon) hides amounts when you are in public',
      'AI API tokens are stored as hashes and shown in full only once, at creation',
      'Signing out clears the offline copy on the device right away',
    ],
    neverTitle: 'What the app never stores',
    neverSubtitle: 'Portracker is a notebook and tracker. It does not connect to or trade on your accounts.',
    neverItems: [
      'Passwords or PINs of brokers, banks or fund companies',
      'Full account numbers — only the institution name and last 4 digits, if you enter them',
      'National ID, credit-card numbers or identity documents',
      'Orders — the app never sends anything to a broker',
    ],
    keptTitle: 'What the app does store',
    keptItems: [
      'Your name, email and a one-way hashed password',
      'Transactions, goals, notes and settings you record yourself',
      'The estimated tax figures you enter to calculate deduction room',
    ],
  },
  data: {
    exportTitle: 'Export all data',
    exportSubtitle: 'The data is yours — download it to keep or to move elsewhere at any time',
    exportJson: 'Download JSON',
    exportJsonHelper: 'Everything in one file — best for backups',
    exportCsv: 'Download CSV',
    exportCsvHelper: 'Tables that open in Excel / Google Sheets',
    exportNote: 'Exported files contain your financial figures and are not encrypted — keep them somewhere safe.',
    rightsTitle: 'Your rights under the PDPA',
    rightsItems: [
      'Access and get a copy of your data — use the export buttons above',
      'Correct your data — you can edit everything in the app yourself',
      'Erase your data — delete the account and all data below',
    ],
    deleteTitle: 'Delete account and all data',
    deleteSubtitle: 'Permanent — cannot be undone',
    deleteWhat: 'What will be deleted',
    deleteItems: [
      'Your user account, password and sign-ins on every device',
      'Portfolios, transactions, goals, strategies, sinking funds and tax data',
      'Notes, uploaded images and attachments',
      'AI reports, API tokens, notifications and review history',
    ],
    deleteKeep: 'General market data (security prices, exchange rates) is not personal data and is kept.',
    deleteWarning: 'No backup is kept after deletion. Export your data first.',
    deleteButton: 'Delete my account',
    deleteDialogTitle: 'Permanently delete the account and all data?',
    deleteDialogBody: 'This cannot be undone. Everything of yours disappears immediately and the app returns to first-run setup.',
    deleteExportFirst: 'Export data first',
    deleteTypeEmail: (email) => `Type your email (${email}) to confirm`,
    deleteEmailLabel: 'Your email',
    deleteEmailMismatch: 'That email does not match this account',
    deleteAck: 'I understand that all my data will be permanently deleted and cannot be recovered',
    deleteConfirm: 'Delete permanently',
    deleted: 'Account and all data deleted',
  },
  about: {
    version: (v) => `Version ${v}`,
    tagline: 'Plan, track and review your personal investing in one place',
    releaseTitle: 'What Release 1 includes',
    releaseSubtitle: 'Works on the web and installs as an app on iPhone',
    releaseItems: [
      { icon: '🏠', title: '1-minute overview', body: 'Every portfolio, a green-yellow-red status and your to-dos on one page' },
      { icon: '📊', title: 'Portfolios & transactions', body: 'US and Thai stocks, funds, cash, CSV import, cost and return maths' },
      { icon: '🎯', title: 'Goals & strategy', body: 'Tie portfolios to goals, write your rules (IPS), get warned on drift' },
      { icon: '👀', title: 'Stock watch', body: 'Holding theses, portfolio health checks and a watchlist' },
      { icon: '🌿', title: 'Tax saving', body: 'Remaining RMF / Thai ESG room, holding rules and switch suggestions' },
      { icon: '🐷', title: 'Sinking funds', body: 'Put waiting money to work without risk near the due date' },
      { icon: '✨', title: 'AI Research', body: 'Receive Claude’s reports and turn them into decisions' },
      { icon: '📝', title: 'Notes & review', body: 'A Notion-style notebook, a decision journal and weekly / monthly reviews' },
    ],
    laterTitle: 'Moved to Release 2',
    laterItems: [
      'Native iOS app, Face ID and widgets',
      'Sign in with Apple',
      'Automatic per-holding news and earnings mode',
      'Display currencies other than baht',
    ],
    notifyTitle: 'Turn on notifications',
    notifySteps: [
      'On iPhone, install the app to the Home Screen first (iOS 16.4 or later)',
      'Open the app from its Home Screen icon and go to “Alerts”',
      'Tap “Enable notifications on this device” and allow when iOS asks',
    ],
    notifyCta: 'Go to Alerts',
    tourCta: 'Take the intro tour again',
    disclaimerTitle: 'Disclaimer',
    disclaimerItems: [
      'Portracker is a personal tool for organising and tracking investments. It is not an investment-advice service.',
      'AI text and reports are supporting information only — the decision is yours.',
      'Tax figures, deduction caps and prices are estimates. Verify them against Revenue Department announcements and official sources before acting.',
      'The app never places orders. Every trade happens at your own broker.',
      'Past performance does not guarantee future results. Investing involves risk.',
    ],
    privacyTitle: 'Where your data lives',
    privacyBody:
      'Everything is stored in the database of the system you run yourself. Nothing is sent to third parties, except market-price lookups (security names only) and the reports your own Claude sends in with a token.',
  },
  install: {
    title: 'Install on iPhone',
    subtitle: 'Opens from the Home Screen like an app — full screen, and the latest data is readable offline',
    steps: [
      'Open Portracker in Safari',
      'Tap the Share button (a square with an arrow pointing up)',
      'Scroll down and tap “Add to Home Screen”',
      'Tap “Add” — the Portracker icon appears on your Home Screen',
    ],
    shareHint: 'The Share button is in Safari’s bottom bar',
    installed: 'Installed on this device',
    installButton: 'Install app',
    dashboardTitle: 'Add Portracker to your Home Screen',
    dashboardBody: 'Tap Share, then “Add to Home Screen” — open it in a minute every day and get notifications',
    how: 'How to install',
    dismiss: 'Don’t show again',
    otherBrowser: 'On Android / desktop: open the browser menu and choose “Install app” or “Add to Home screen”.',
  },
  pwa: {
    offlineBanner: 'Offline — showing the most recently saved data',
    backOnline: 'Back online',
    offlineTitle: 'You are offline',
    offlineBody: 'This page has not been opened on this device before, so nothing is saved for it yet. Open a page you have visited, or reconnect and try again.',
    offlineRetry: 'Try again',
    offlineHome: 'Go to overview',
    offlineCached: 'Pages available offline',
    offlineCachedEmpty: 'No pages are saved on this device yet',
  },
  onboarding: {
    stepOf: (n, total) => `Step ${n} of ${total}`,
    skip: 'Skip for now',
    back: 'Back',
    next: 'Next',
    finish: 'Get started',
    welcomeTitle: (name) => `Welcome${name ? `, ${name}` : ''}`,
    welcomeBody: 'Portracker brings your scattered investments back into one place and tells you only what needs attention — about a minute a day.',
    pains: [
      { icon: '🧩', pain: 'Scattered portfolios', benefit: 'Every portfolio on one page', fix: 'US stocks, Thai stocks, funds and waiting cash on a single overview' },
      { icon: '🎯', pain: 'No goals', benefit: 'Every portfolio has a goal and a plan', fix: 'Tie each portfolio to a goal and rules you write, and get warned on drift' },
      { icon: '🔎', pain: 'Hard to keep track', benefit: 'Only the things you need to do', fix: 'The app checks daily and shows only the to-dos — no more going through each holding' },
      { icon: '🐷', pain: 'Idle cash', benefit: 'Waiting cash that still earns', fix: 'Plan a return on money waiting for year-end bills, without risk near the due date' },
    ],
    painPrefix: 'Solves',
    riskTitle: 'How much risk are you comfortable with?',
    riskBody: 'Optional — but it helps allocation suggestions and AI reports fit you. You can do it later in Settings.',
    riskSkip: 'Do it later',
    riskDoneTitle: (level, name) => `Level ${level}/5 · ${name}`,
    riskDoneBody: 'Saved. See the details or retake it under Settings › Risk level.',
    startTitle: 'Where to start',
    startBody: 'Pick any one to begin with — the rest can wait',
    pointers: [
      { key: 'portfolio', icon: '📊', title: 'Create your first portfolio', body: 'Add a portfolio, then record or import transactions from a CSV file', cta: 'Go to portfolios' },
      { key: 'goal', icon: '🎯', title: 'Set a goal', body: 'Retirement, a home, an emergency fund — then link portfolios to it', cta: 'Go to goals' },
      { key: 'bucket', icon: '🐷', title: 'Set up a sinking fund', body: 'Year-end insurance or tax-fund money — the app plans where to park it', cta: 'Go to sinking funds' },
      { key: 'ai', icon: '✨', title: 'Connect Claude as a researcher', body: 'Copy a ready-made prompt into a scheduled task that reports in weekly', cta: 'See sample prompts' },
    ],
    demoTitle: 'Want to try sample data first?',
    demoBody: 'An administrator can create a demo account with data in every module by running npm run seed:demo on a system that has no owner yet.',
    doneTitle: 'All set',
    doneBody: 'Open the overview for a minute each day. If everything is green, you can close the app.',
    doneTips: [
      'Install it on your iPhone Home Screen for quick access and notifications',
      'Tap the eye icon to hide amounts when you are in public',
      'Come back to Settings to tune alert thresholds at any time',
    ],
    goHome: 'Go to overview',
  },
}

export const settingsMessages = defineMessages<SettingsDict>({ th, en })
