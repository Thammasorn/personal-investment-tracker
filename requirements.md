# Functional Requirements — Personal Investment Planner & Tracker
**Platforms:** Web Application + iOS (Release 1 = installable PWA บน iPhone, ดู Decision `D-02`)
**Version:** 2.1 (Final — approved by Product Owner, 2026-12-05; v2.1 adds Conditional Buy Plans §4.6.1, 2026-12-06)
**Language of UI:** ภาษาไทย (default) + English
**Product name:** Portracker

> **สถานะเอกสาร:** v2.0 คือฉบับ final สำหรับ Release 1 — สิ่งที่เปลี่ยนจาก draft v1.0 สรุปไว้ใน
> [Section 15 — Product Owner Decision Log](#15-product-owner-decision-log-v20) และ
> [Section 16 — Release 1 Scope](#16-release-1-scope) ถ้าเนื้อหาส่วนอื่นขัดกับ Section 15–16 ให้ยึด Section 15–16
> แผน implement อยู่ที่ `docs/PLAN.md`

---

## 0. คำสั่งสำหรับ Claude (Implementer Instructions)

> อ่านเอกสารนี้ทั้งหมดก่อนเริ่มเขียนโค้ด แล้วทำตามลำดับนี้
> 1. สรุปความเข้าใจ + เสนอ tech stack และ data model สุดท้าย (ใช้ Section 9–10 เป็นจุดเริ่มต้น)
> 2. Implement ตาม Phase ใน Section 12 ทีละ Phase โดยเริ่มจาก **Phase 1 (MVP)**
> 3. ทุก requirement มีรหัส (เช่น `FR-PORT-03`) ให้อ้างรหัสนี้ใน commit message, test name และ PR description
> 4. Requirement ที่ระดับ **[Must]** ต้องมีใน Phase ที่ระบุ, **[Should]** ทำถ้าไม่กระทบเวลา, **[Could]** เก็บไว้ทีหลัง
> 5. ห้าม hard-code กฎภาษี / เพดานลดหย่อน / ระยะถือครอง — ต้องเก็บเป็น config รายปีภาษี (ดู `FR-TAX-01`)
> 6. แหล่งข้อมูลราคา (market data) ให้ทำเป็น provider interface ที่เปลี่ยนได้ และตรวจสอบเงื่อนไขการใช้งาน/ค่าใช้จ่ายของ API ก่อนเลือก
> 7. ระบบนี้ **ไม่ส่งคำสั่งซื้อขายจริง** — ทุก action การลงทุนเป็นการ "แนะนำ + ให้ผู้ใช้บันทึกเอง" เท่านั้น

---

## 1. Product Overview

### 1.1 Problem Statement
ผู้ใช้ลงทุนหลายที่ (หุ้นอเมริกา, หุ้นไทย, กองทุนลดหย่อนภาษี, เงินพักรอจ่ายประกัน/ลดหย่อน) แต่:
- **กระจัดกระจาย** — ไม่มีที่เดียวที่เห็นภาพรวม
- **ไม่มีเป้าหมาย** — แต่ละพอร์ตไม่มีวัตถุประสงค์/กลยุทธ์ที่เขียนไว้ชัด
- **ขาดการ track อย่างเป็นระบบ** — หุ้น US มีหลายตัวจนตามไม่ไหว, กองลดหย่อนไม่ได้สับเปลี่ยนตอนตลาดลง
- **เงินพักนิ่ง** — เงินที่โอนสะสมเดือนละ 18,000 / 3,000 บาท เพื่อรอจ่ายปลายปี ไม่ได้สร้างผลตอบแทนระหว่างรอ

### 1.2 Target User (Persona)
| หัวข้อ | รายละเอียด |
|---|---|
| อายุ / อาชีพ | 31 ปี, พนักงานออฟฟิศ |
| ความรู้การเงิน | พื้นฐาน (รู้จักหุ้น กองทุน ปันผล แต่ไม่ได้วิเคราะห์ลึก) |
| เวลา | น้อย — อยากเปิดดูวันละ 1–2 นาที, ทบทวนจริงจังสัปดาห์/เดือนละครั้ง |
| อุปกรณ์ | iPhone (ดูทุกวัน), Web (ทบทวน/ตั้งค่า/นำเข้าข้อมูล) |

### 1.3 Product Goals
1. **G1 — One view:** เห็นสถานะทุกพอร์ตในหน้าเดียวภายใน 1 นาที
2. **G2 — Goal-driven:** ทุกพอร์ต/ทุกก้อนเงินผูกกับเป้าหมายและกลยุทธ์ที่เขียนไว้
3. **G3 — Systematic tracking:** ระบบบอกว่า "อะไรต้องดู" แทนที่ผู้ใช้ต้องไล่ดูเอง (exception-based)
4. **G4 — Idle cash works:** เงินพักรอจ่ายมีแผนวางเงินระยะสั้นที่เหมาะกับวันครบกำหนด
5. **G5 — AI-assisted review:** รับรายงานวิจัยจาก Claude scheduled task รายสัปดาห์/รายเดือน แล้วแปลงเป็น action ที่ตัดสินใจได้
6. **G6 — One brain:** ไอเดียลงทุน, thesis, บันทึกการตัดสินใจ และงานวิจัยจาก Claude อยู่ในสมุดโน้ตแบบ Notion ที่ผูกกับหุ้น/พอร์ต/เป้าหมายจริงในระบบ ไม่กระจายไปอยู่แอปอื่น

### 1.4 Out of Scope (v1)
- การส่งคำสั่งซื้อขายจริงผ่านโบรกเกอร์
- การเชื่อมบัญชีธนาคาร/โบรกเกอร์อัตโนมัติ (เก็บเป็น Phase ถัดไปถ้ามี API ให้)
- Multi-user / family sharing (data model มี `user_id` ทุกตารางเผื่ออนาคต แต่ Release 1 มีเจ้าของคนเดียว)
- Android (ใช้ PWA ได้ แต่ไม่ทดสอบ)
- Native iOS (SwiftUI, Face ID, WidgetKit, APNs) — เลื่อนไป Release 2 (`D-02`)
- Notes: database ในหน้า (kanban/calendar), diagram (Excalidraw), realtime collaboration (`D-06`)

---

## 2. Glossary
| คำ | ความหมาย |
|---|---|
| **Portfolio (พอร์ต)** | กลุ่มการลงทุนที่มีเป้าหมายเดียวกัน เช่น "หุ้น US เติบโต", "หุ้นไทยปันผล", "ลดหย่อนภาษี 2026" |
| **Holding** | สินทรัพย์ที่ถืออยู่ในพอร์ต (หุ้น, ETF, กองทุน, เงินสด) |
| **Bucket / Sinking Fund** | ก้อนเงินที่สะสมเพื่อจ่ายในอนาคต มีวันครบกำหนดและยอดเป้าหมาย |
| **Investment Policy (IPS)** | กลยุทธ์ที่เขียนไว้ของแต่ละพอร์ต: เป้าหมาย, สัดส่วนเป้าหมาย, กฎ rebalance, กฎตัดขาดทุน |
| **Thesis** | เหตุผลที่ถือหุ้นตัวนั้น + เงื่อนไขที่จะขาย |
| **Drawdown** | % ที่ลดลงจากจุดสูงสุด |
| **Tax-saving Fund** | กองทุนลดหย่อนภาษี (เช่น RMF, ThaiESG และประเภทอื่นตามกฎปีนั้น) |
| **AI Report** | ผลวิจัยจาก Claude scheduled task ที่ส่งเข้าระบบผ่าน API |
| **Action Item** | สิ่งที่ระบบแนะนำให้ผู้ใช้ตัดสินใจ (รับ/ปฏิเสธ/เลื่อน) |

---

## 3. Module Map
| Module | Code | สรุป |
|---|---|---|
| Account & Profile | `ACC` | สมัคร/ล็อกอิน, risk profile, ข้อมูลรายได้สำหรับคำนวณภาษี |
| Goals & Strategy | `GOAL` | เป้าหมายชีวิต + IPS ของแต่ละพอร์ต |
| Portfolio & Transactions | `PORT` | พอร์ต, holdings, รายการซื้อขาย/ปันผล, นำเข้า CSV |
| Market Data | `MKT` | ราคา, NAV, อัตราแลกเปลี่ยน, ปันผล, ข่าว |
| Daily Dashboard | `DASH` | หน้าแรก "1-minute check" |
| Stock Watch & Thesis | `WATCH` | ติดตามหุ้นจำนวนมากแบบ exception-based |
| Tax-saving Planner | `TAX` | วางแผนลดหย่อน + ติดตาม/สับเปลี่ยนกอง |
| Sinking Fund Optimizer | `SINK` | จัดการเงินพักรอจ่าย ให้ได้ผลตอบแทนระยะสั้นอย่างเหมาะสม |
| AI Research Integration | `AI` | รับรายงานจาก Claude schedule → แสดง → แปลงเป็น action |
| Alerts & Notifications | `ALERT` | กฎแจ้งเตือน + push notification |
| Review & Journal | `REV` | รอบทบทวนรายสัปดาห์/เดือน/ปี + บันทึกการตัดสินใจ |
| Reports | `RPT` | ผลตอบแทน, ปันผล, สรุปภาษีปลายปี |
| Settings & Security | `SET` | ตั้งค่า, ความปลอดภัย, export ข้อมูล |
| Notes & Research (Notion-like) | `NOTE` | สมุดโน้ตแบบ block editor: ไอเดีย, thesis, journal, งานวิจัยจาก Claude — ผูกกับหุ้น/พอร์ต/เป้าหมาย |

---

## 4. Functional Requirements

### 4.1 Account & Profile (`ACC`)
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| ACC-01 | ผู้ใช้สมัคร/ล็อกอินด้วย Email + Sign in with Apple; session ใช้ร่วมกันได้ทั้ง Web และ iOS | Must | 1 |
| ACC-02 | iOS รองรับ Face ID / Touch ID เพื่อปลดล็อกแอป | Must | 1 |
| ACC-03 | แบบประเมิน Risk Profile (≈10 ข้อ) → ได้ระดับ 1–5 ใช้เป็น input ให้ AI และการแนะนำ allocation; ทำซ้ำได้และเก็บประวัติ | Must | 1 |
| ACC-04 | กรอกข้อมูลภาษี: รายได้ต่อปี (ประมาณการ), ค่าลดหย่อนอื่นที่ใช้อยู่ (ประกันสังคม, ประกันชีวิต, ประกันสุขภาพ, PVD ฯลฯ) → ใช้คำนวณ room ลดหย่อนคงเหลือใน `TAX` | Must | 1 |
| ACC-05 | ตั้งค่าสกุลเงินหลักในการแสดงผล (default THB) | Must | 1 |

### 4.2 Goals & Strategy (`GOAL`)
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| GOAL-01 | สร้างเป้าหมายการเงิน: ชื่อ, ยอดเป้าหมาย, วันที่ต้องการ, ระดับความสำคัญ (เช่น เกษียณ, ดาวน์บ้าน, เงินสำรองฉุกเฉิน) | Must | 1 |
| GOAL-02 | ผูก Portfolio/Bucket เข้ากับเป้าหมาย (1 เป้าหมาย : หลายพอร์ต) และแสดง % ความคืบหน้า + projection ว่าจะถึงเป้าตามกำหนดหรือไม่ (ใช้สมมติฐานผลตอบแทนที่ผู้ใช้ปรับได้) | Must | 2 |
| GOAL-03 | **Investment Policy (IPS) ต่อพอร์ต** — ฟอร์มกรอก: วัตถุประสงค์, ระยะเวลาลงทุน, สัดส่วนเป้าหมาย (target allocation ราย asset/holding), rebalance band (เช่น ±5%), จำนวนหุ้นสูงสุดในพอร์ต, กฎตัดขาดทุน/drawdown, เงินลงทุนรายเดือน (DCA) | Must | 1 |
| GOAL-04 | Template IPS สำเร็จรูปให้เลือก เช่น "Core-Satellite US", "หุ้นไทยปันผล", "RMF/ThaiESG ระยะยาว", "Sinking fund ระยะสั้น" แล้วแก้ต่อได้ | Should | 2 |
| GOAL-05 | ระบบตรวจ drift ระหว่างสัดส่วนจริงกับ target ทุกวัน → ถ้าเกิน band สร้าง Action Item "ควร rebalance" พร้อมคำนวณจำนวนเงิน/หน่วยที่ต้องซื้อขายเพื่อกลับสู่ target (ตัวเลือก: ใช้เงินใหม่ DCA เติมฝั่งที่ขาดก่อนขาย) | Must | 2 |
| GOAL-06 | เก็บประวัติการแก้ไข IPS (versioning) พร้อมเหตุผลที่แก้ | Should | 2 |

### 4.3 Portfolio & Transactions (`PORT`)
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| PORT-01 | สร้างพอร์ตได้หลายประเภท: `US_STOCK`, `TH_STOCK`, `TAX_FUND`, `MUTUAL_FUND`, `SINKING_FUND`, `CASH`, `OTHER` พร้อมระบุโบรกเกอร์/บลจ./ธนาคารที่ถือ | Must | 1 |
| PORT-02 | Holding รองรับ: หุ้น/ETF US, หุ้นไทย (SET/mai), กองทุนรวมไทย (รวม RMF/ThaiESG ฯลฯ), เงินฝาก/กองตลาดเงิน, เงินสด | Must | 1 |
| PORT-03 | บันทึกรายการ: BUY, SELL, DIVIDEND, SWITCH_IN/SWITCH_OUT (สับเปลี่ยนกอง), DEPOSIT, WITHDRAW, FEE, TAX_WITHHOLDING, FX_CONVERT, SPLIT | Must | 1 |
| PORT-04 | คำนวณต่อ holding: จำนวน, ต้นทุนเฉลี่ย, มูลค่าปัจจุบัน, กำไร/ขาดทุน (unrealized/realized), % ของพอร์ต, ปันผลสะสม, drawdown จากจุดสูงสุดตั้งแต่ซื้อ | Must | 1 |
| PORT-05 | หุ้น US แสดงทั้ง USD และ THB; แยกผลจากราคาหุ้นกับผลจากอัตราแลกเปลี่ยน | Must | 1 |
| PORT-06 | นำเข้ารายการจาก CSV (มี template กลาง + mapping คอลัมน์ได้) พร้อมหน้า preview/ตรวจ error ก่อนยืนยัน; บันทึก mapping ต่อโบรกเกอร์ไว้ใช้ซ้ำ | Must | 1 |
| PORT-07 | Quick-add บน iOS: บันทึกรายการซื้อ/ปันผลได้ใน ≤3 แตะ (เลือก holding → ใส่จำนวน/ราคา → บันทึก) | Must | 1 |
| PORT-08 | อัปเดตยอดแบบ snapshot (กรอกมูลค่า/หน่วยปัจจุบันตรง ๆ) สำหรับคนที่ไม่อยากบันทึกทุกรายการ — ระบบสร้าง adjustment transaction ให้ | Should | 1 |
| PORT-09 | นำเข้าจาก statement PDF/รูป screenshot ด้วย AI extraction แล้วให้ผู้ใช้ยืนยัน | Could | 4 |

### 4.4 Market Data (`MKT`)
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| MKT-01 | ดึงราคาปิดรายวันของหุ้น US, หุ้นไทย และ NAV กองทุนไทย ผ่าน provider interface ที่สลับแหล่งได้ (ให้ implementer เสนอแหล่งที่ใช้ได้จริง เช่น data API เชิงพาณิชย์ และ open data ของ ก.ล.ต. สำหรับ NAV กองทุน) | Must | 1 |
| MKT-02 | อัตราแลกเปลี่ยน USD/THB รายวัน | Must | 1 |
| MKT-03 | ข้อมูลปันผล: XD date, payment date, อัตราปันผล (หุ้นไทย/US) → ใช้ใน calendar และ `SINK` | Must | 2 |
| MKT-04 | ข้อมูลกองทุน: ประเภท, นโยบาย, ระดับความเสี่ยง, ค่าธรรมเนียม, ผลตอบแทนย้อนหลัง, max drawdown, สถานะลดหย่อนภาษีได้หรือไม่ | Must | 2 |
| MKT-05 | ข่าว/เหตุการณ์สำคัญราย holding (งบการเงิน, earnings date, ประกาศสำคัญ) — ดึงสรุปหัวข้อ + ลิงก์ ไม่เก็บเนื้อหาข่าวเต็ม | Should | 3 |
| MKT-06 | Job อัปเดตราคา: หุ้นไทย/กองทุนหลังตลาดปิด, หุ้น US หลังตลาด US ปิด (เวลาไทยเช้า) และเก็บ price history รายวัน | Must | 1 |
| MKT-07 | ถ้าดึงราคาไม่สำเร็จ ใช้ราคาล่าสุดพร้อมแสดง "ข้อมูล ณ วันที่ …" ชัดเจน | Must | 1 |

### 4.5 Daily Dashboard (`DASH`) — "1-Minute Check"
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| DASH-01 | การ์ดสรุปบนสุด: มูลค่าสุทธิรวม (THB), เปลี่ยนแปลงวันนี้ / MTD / YTD (บาท และ %) | Must | 1 |
| DASH-02 | การ์ดต่อพอร์ต: มูลค่า, % เปลี่ยนแปลง, **สถานะสี** (🟢 ตามแผน / 🟡 ควรดู / 🔴 ต้องตัดสินใจ) คำนวณจาก drift, drawdown, alert ที่ค้าง, ความคืบหน้าเป้าหมาย | Must | 1 |
| DASH-03 | **"สิ่งที่ต้องทำวันนี้" (Action Inbox)** — รวม Action Item จากทุกโมดูล (rebalance, alert, AI recommendation, ครบกำหนด DCA, ใกล้วันจ่ายเงิน) เรียงตามความเร่งด่วน; ถ้าไม่มี แสดง "วันนี้ไม่มีอะไรต้องทำ ✅" | Must | 1 |
| DASH-04 | Top movers ในพอร์ต (ขึ้น/ลงมากสุด 3 อันดับ) | Should | 1 |
| DASH-05 | Upcoming 14 วัน: XD/ปันผลเข้า, วันครบกำหนดจ่ายจาก bucket, earnings date, รอบทบทวน | Should | 2 |
| DASH-06 | Allocation รวมทั้งหมด (ตามประเภทสินทรัพย์ / ประเทศ / สกุลเงิน) | Should | 2 |
| DASH-07 | iOS Home Screen Widget (small/medium): มูลค่ารวม + % วันนี้ + จำนวน action ค้าง | Should | 3 |
| DASH-08 | Privacy mode: ซ่อนตัวเลขเป็น •••• ด้วยการแตะครั้งเดียว | Should | 1 |

### 4.6 Stock Watch & Thesis (`WATCH`) — แก้ปัญหา "หุ้น US เยอะจนตามไม่ไหว"
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| WATCH-01 | ทุก holding หุ้นมีช่อง **Thesis**: เหตุผลที่ซื้อ, บทบาทในพอร์ต (Core / Growth / Dividend / Speculative), ราคาเป้าหมาย, เงื่อนไขที่จะขาย, วันทบทวนถัดไป | Must | 2 |
| WATCH-02 | **Holding Health Score** ต่อหุ้น (0–100) จาก: ผลงานเทียบ benchmark, drawdown, น้ำหนักในพอร์ต, อายุตั้งแต่ทบทวน thesis ครั้งล่าสุด, สัญญาณจาก AI report — แสดงเป็นตารางเรียงจากแย่ไปดี | Must | 2 |
| WATCH-03 | **Portfolio Hygiene Check** รายเดือน: ตรวจและติดธง (flag) | Must | 2 |
|  | • หุ้นที่น้ำหนัก < X% (default 2%) — "ตัวเล็กเกินไปจนไม่มีผลต่อพอร์ต" |  |  |
|  | • หุ้นที่ซ้ำซ้อนกัน (sector/ETF overlap สูง) |  |  |
|  | • หุ้นที่ไม่ได้ทบทวน thesis > 90 วัน |  |  |
|  | • จำนวนหุ้นเกินที่กำหนดใน IPS |  |  |
|  | → สร้าง Action Item "พิจารณารวม/ตัดหุ้น" พร้อมรายชื่อ |  |  |
| WATCH-04 | Concentration view: น้ำหนักต่อตัว, ต่อ sector, top-10 รวมกี่ %, look-through ETF (ถ้ามีข้อมูล) | Should | 3 |
| WATCH-05 | Watchlist (หุ้นที่ยังไม่ถือ) พร้อมราคาที่อยากเข้าซื้อ → แจ้งเตือนเมื่อถึง | Should | 2 |
| WATCH-06 | Earnings mode: ก่อนประกาศงบ 3 วันแจ้งเตือน, หลังประกาศให้ AI สรุปผลเทียบ thesis | Could | 3 |

### 4.6.1 Conditional Buy Plans — "แผนซื้อ" (`WATCH-07`…`WATCH-16`, เพิ่มใน v2.1)
**ปัญหา:** ผู้ใช้มีหุ้นที่ "อยากซื้อถ้า…" (ราคาย่อ, ปันผลสูงพอ, งบออกมาดี) แต่ไม่มีเวลาเฝ้า — พอถึงจังหวะก็พลาด หรือซื้อตามอารมณ์โดยไม่มีแผน
**แนวคิด:** Watchlist แต่ละรายการคือ **แผนซื้อ** ที่มีเหตุผล, เงื่อนไข, จำนวนเงิน และพอร์ตปลายทางเขียนไว้ล่วงหน้า ระบบเฝ้าให้ทุกวัน แล้วเปลี่ยนเป็น Action Item เมื่อเงื่อนไขครบ — ผู้ใช้ตัดสินใจครั้งเดียวตอนวางแผน ไม่ใช่ตอนตลาดผันผวน (ระบบไม่ส่งคำสั่งซื้อ — BR-08)

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| WATCH-07 | แผนซื้อ: หุ้น/ETF/กองทุน, เหตุผลสั้น ๆ (+ ลิงก์โน้ต IDEA — NOTE-06), พอร์ตปลายทาง, จำนวนเงินที่ตั้งใจซื้อ (บาท) หรือจำนวนหน่วย, วันหมดอายุของแผน (optional), สถานะ `WATCHING` → `READY` → `BOUGHT` / `PAUSED` / `EXPIRED` / `DROPPED` | Must | 2 |
| WATCH-08 | เงื่อนไขหลายข้อต่อแผน รวมแบบ **ทุกข้อ (ALL)** หรือ **ข้อใดข้อหนึ่ง (ANY)**; ทุกเงื่อนไขแสดงเป็นประโยคภาษาคนอ่าน เช่น "ซื้อเมื่อ ราคา ≤ $160 และ RSI(14) < 30" | Must | 2 |
| WATCH-09 | **เงื่อนไขที่ระบบคำนวณเองทุกวัน** (จากราคา/ปันผลที่เก็บไว้ ไม่ต้องใช้ API เพิ่ม): ราคา ≤ X, ราคา ≥ X (breakout), ลดลง ≥ X% จากจุดสูงสุด 52 สัปดาห์ หรือจากวันที่เพิ่มแผน, เปลี่ยนแปลง ≤ −X% ใน N วัน, ราคาต่ำกว่า/สูงกว่าเส้นค่าเฉลี่ย N วัน (50/200), RSI(14) ต่ำกว่า X, อัตราปันผลย้อนหลัง 12 เดือน ≥ X%, มี XD ภายใน N วัน, หลังวันที่กำหนด (เช่น หลังประกาศงบ) | Must | 2 |
| WATCH-10 | **เงื่อนไขที่ AI ตรวจ** (`AI_CHECK`): ข้อความอิสระที่ต้องใช้ข้อมูลพื้นฐาน/ข่าว เช่น "P/E ต่ำกว่า 25", "รายได้ไตรมาสล่าสุดโต > 20% YoY" → Claude research ประเมินในรายงาน (`watchlist_signals`, AI-14) พร้อมเหตุผลและแหล่งอ้างอิง; ผลเก่ากว่า 10 วันถือว่า "ไม่ทราบ" | Must | 3 |
| WATCH-11 | **เงื่อนไขที่ผู้ใช้ติ๊กเอง** (`MANUAL`) เช่น "โบนัสเข้าแล้ว" | Should | 2 |
| WATCH-12 | แต่ละเงื่อนไขแสดงสถานะ ✓ ครบ / ✗ ยังไม่ครบ / ? ไม่ทราบ + ค่าปัจจุบัน + ระยะห่าง ("อีก 4.2%"); แผนที่ทุกเงื่อนไขที่คำนวณได้อยู่ห่างไม่เกิน 3% แสดงป้าย **"ใกล้ถึง"** | Must | 2 |
| WATCH-13 | เมื่อแผนเข้าเงื่อนไข → สถานะ `READY` + Action Item `WATCHLIST_HIT` ("เงื่อนไขซื้อ AVGO ครบแล้ว — ซื้อตามแผน ฿20,000?") แสดงเงื่อนไขที่ครบ, จำนวนหน่วยโดยประมาณจากราคาล่าสุด และ **คำเตือน**: พอร์ตปลายทางถึง `maxHoldings` ของ IPS แล้ว, sector/น้ำหนักจะเกินเกณฑ์ concentration, เงินสดในพอร์ต (ถ้า track cash) ไม่พอ, เป็นแผนจากเงิน bucket ที่อยู่ใน rung ห้ามสินทรัพย์ผันผวน (BR-06) | Must | 2 |
| WATCH-14 | กด **รับ** → สร้าง BUY ร่าง `PENDING_CONFIRM` ในพอร์ตปลายทาง (BR-08); เมื่อมี BUY ที่ยืนยันแล้วของหุ้นนั้นในพอร์ตปลายทางหลังเวลาที่ READY → แผนเป็น `BOUGHT` อัตโนมัติ; ถ้าเงื่อนไขหายไปก่อนผู้ใช้ตัดสินใจ → Action หมดอายุ และแผนกลับเป็น `WATCHING`; แจ้งซ้ำได้ไม่ถี่กว่า cooldown (default 7 วัน) | Must | 2 |
| WATCH-15 | **ทยอยซื้อ (tranches)**: แบ่งแผนเป็นไม้ เช่น 40% ที่ −5%, 30% ที่ −10%, 30% ที่ −15% — แต่ละไม้มีเงื่อนไขราคา/การลดลงของตัวเอง และติดตามว่าซื้อไปแล้วกี่ไม้ | Should | 2 |
| WATCH-16 | Template เงื่อนไขสำเร็จรูป: "ย่อ 10% จากจุดสูงสุด", "ต่ำกว่าเส้น 200 วัน", "ปันผล ≥ 5%", "ราคาเป้าหมาย", "RSI ต่ำกว่า 30 (ขายมากเกินไป)" + คำอธิบายสั้น ๆ ภาษาง่ายว่าแต่ละตัวชี้วัดคืออะไร; ปุ่ม "เพิ่มลงแผนซื้อ" จากหน้าหุ้น, หน้าโน้ต IDEA และ Prompt/AI report | Should | 2 |

**Business rules — Buy plans**
| ID | Rule |
|---|---|
| BR-W1 | เงื่อนไขที่ข้อมูลไม่พอคำนวณ (เช่น ประวัติราคาน้อยกว่า 200 วัน) = `UNKNOWN` — ALL ต้องครบทุกข้อจึง READY (UNKNOWN ไม่นับว่าครบ); ANY ครบเมื่อมีอย่างน้อยหนึ่งข้อ `MET` |
| BR-W2 | ใช้ราคาปิดล่าสุดที่เก็บไว้ (MKT-07) และแสดงวันที่ของข้อมูลทุกครั้ง; RSI ใช้วิธี Wilder 14 วัน, เส้นค่าเฉลี่ยเป็น SMA ของราคาปิด |
| BR-W3 | อัตราปันผล = ผลรวมเงินปันผลต่อหน่วยที่ XD ใน 365 วันล่าสุด ÷ ราคาล่าสุด (ก่อนหักภาษี) |
| BR-W4 | แผนที่หมดอายุไม่ถูกประเมินอีกและไม่สร้าง Action |

### 4.7 Tax-saving Planner (`TAX`)
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| TAX-01 | **Tax Rule Config รายปีภาษี** (admin/config table ไม่ hard-code): ประเภทกองที่ลดหย่อนได้, เพดาน % ของรายได้, เพดานเป็นบาท, เพดานรวมกลุ่ม (เช่น กลุ่มเกษียณ), เงื่อนไขระยะถือครอง, เงื่อนไขการซื้อต่อเนื่อง; มีหน้าจอให้ผู้ใช้/แอดมินแก้เมื่อกฎเปลี่ยน | Must | 1 |
| TAX-02 | คำนวณ **room ลดหย่อนคงเหลือ** ต่อประเภทกอง จากรายได้ + ลดหย่อนอื่นที่ใช้แล้ว (`ACC-04`) + ยอดที่ซื้อไปแล้วปีนี้; แสดง "ซื้อได้อีก X บาท ประหยัดภาษีได้ประมาณ Y บาท" (คำนวณตามขั้นบันไดภาษีที่อยู่ใน config) | Must | 2 |
| TAX-03 | แผนซื้อรายปี: เลือกวิธี DCA รายเดือน / ซื้อก้อนปลายปี / ผสม → ผูกกับ Sinking Fund (`SINK`) อัตโนมัติ | Must | 2 |
| TAX-04 | ติดตามแต่ละ lot ที่ซื้อ: ปีที่ซื้อ, วันครบเงื่อนไขขายได้โดยไม่ผิดเงื่อนไข, สถานะ (ล็อก / ขายได้) | Must | 2 |
| TAX-05 | **Fund Monitor สำหรับกองลดหย่อน**: แสดงผลตอบแทน, drawdown ปัจจุบัน, เปรียบเทียบกับกองในหมวดเดียวกันที่สับเปลี่ยนได้ (ใน บลจ. เดียวกันหรือข้าม บลจ. ตามที่ผู้ใช้ตั้ง) | Must | 2 |
| TAX-06 | **Switching Suggestion**: เมื่อเกิดเงื่อนไข (drawdown เกิน threshold, ผลงานแย่กว่ากองเทียบเคียงต่อเนื่อง N เดือน, AI report แนะนำ) → สร้าง Action Item "พิจารณาสับเปลี่ยนจากกอง A ไป B" พร้อมเหตุผล, ข้อมูลประกอบ, ข้อควรระวัง (ค่าธรรมเนียม, เวลาตัดรอบ, ระยะเวลาเงินออก-เข้า, การสับเปลี่ยนต้องอยู่ในประเภทกองเดียวกันเพื่อไม่ผิดเงื่อนไข) | Must | 3 |
| TAX-07 | Checklist ปลายปี (ต.ค.–ธ.ค.): ยอดที่ยังขาด, วันตัดรอบสุดท้ายที่ บลจ. (ผู้ใช้ตั้งเอง), เตือนเก็บหนังสือรับรองการซื้อ | Must | 2 |
| TAX-08 | ระบบเตือนว่าการขาย/สับเปลี่ยนรายการใดอาจผิดเงื่อนไขลดหย่อน (ตาม config) ก่อนผู้ใช้บันทึก | Must | 2 |

### 4.8 Sinking Fund Optimizer (`SINK`) — เงินพักรอจ่ายต้องทำงาน
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| SINK-01 | สร้าง Bucket: ชื่อ (เช่น "ลดหย่อนปลายปี", "ประกันชีวิต+สุขภาพ"), ยอดเป้าหมาย, วันครบกำหนดจ่าย (รองรับรายปีซ้ำ), ยอดโอนเข้าอัตโนมัติต่อเดือน (เช่น 18,000 / 3,000 บาท), บัญชีที่ถือ | Must | 1 |
| SINK-02 | Timeline รายเดือน: ยอดที่ควรมี vs ยอดจริง, คาดการณ์ยอด ณ วันครบกำหนด, แจ้งถ้าขาด | Must | 1 |
| SINK-03 | **Time-to-need Ladder**: แบ่งเงินใน bucket ตามระยะเวลาก่อนต้องใช้ แล้วกำหนดประเภทสินทรัพย์ที่อนุญาตต่อช่วง (ค่า default ปรับได้) | Must | 2 |
|  | • < 3 เดือนก่อนจ่าย → เงินฝาก/กองตลาดเงินเท่านั้น (ห้ามสินทรัพย์ที่ราคาผันผวน) |  |  |
|  | • 3–6 เดือน → ตลาดเงิน, ตราสารหนี้ระยะสั้น, เงินฝากประจำระยะสั้น |  |  |
|  | • > 6 เดือน → อนุญาตสัดส่วนจำกัด (เช่น ≤ 20–30%) ในหุ้นปันผล/กองปันผล ตาม risk profile |  |  |
| SINK-04 | **Short-term Yield Plan**: เมื่อเงินเข้า bucket แต่ละเดือน ระบบแนะนำว่าก้อนนี้ควรวางที่ไหน (ตาม ladder), แสดงผลตอบแทนที่คาดหวัง และ **สถานการณ์แย่สุด** (เช่น ถ้าหุ้นปันผลลง 15% ก่อนวันจ่าย จะขาดเงินเท่าไร) | Must | 2 |
| SINK-05 | **Dividend Capture Calendar** (สำหรับส่วนที่อนุญาตลงหุ้นปันผล): แสดงหุ้นที่ XD ก่อนวันครบกำหนด bucket, อัตราปันผล, ภาษีหัก ณ ที่จ่าย, ความเสี่ยงราคาตกหลัง XD — เป็นข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำซื้อ | Should | 3 |
| SINK-06 | **Glide-down Alert**: เมื่อเข้าใกล้วันจ่าย (ช่วงตาม ladder) แจ้งให้ทยอยย้ายเงินจากสินทรัพย์เสี่ยงไปสินทรัพย์ปลอดภัย พร้อมจำนวนเงินที่ควรย้าย | Must | 2 |
| SINK-07 | สรุปรายปี: เงินพักได้ผลตอบแทนเพิ่มเท่าไรเทียบกับปล่อยไว้ในออมทรัพย์ | Should | 3 |
| SINK-08 | ผูก Bucket กับ `TAX-03` (ลดหย่อน) และกับค่าใช้จ่ายประกัน (ใส่วันครบกำหนดกรมธรรม์/ยอดเบี้ย) | Must | 2 |

### 4.9 AI Research Integration (`AI`) — รับผลจาก Claude Scheduled Task
**แนวคิด:** Claude scheduled task (รันบน Claude แยกจากแอป) ทำวิจัยรายสัปดาห์/รายเดือน โดยดึง snapshot พอร์ตจากแอป → วิเคราะห์ → POST รายงานกลับเข้าแอปในรูป JSON ตาม schema ที่กำหนด แอปแสดงผลและแปลงเป็น Action Item

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| AI-01 | **Portfolio Snapshot API** (`GET /api/ai/snapshot`): ส่งข้อมูลพอร์ตแบบไม่ระบุตัวตน (holdings, น้ำหนัก, ต้นทุน, IPS, thesis, risk profile, bucket + วันครบกำหนด, room ลดหย่อน) ยืนยันตัวตนด้วย API token เฉพาะ scope `ai:read` | Must | 3 |
| AI-02 | **Report Ingest API** (`POST /api/ai/reports`): รับรายงานตาม JSON schema (Section 11), validate schema, เก็บ raw + parsed, idempotent ด้วย `report_id`; token scope `ai:write` | Must | 3 |
| AI-03 | ประเภทรายงาน: `WEEKLY_PORTFOLIO_REVIEW`, `MONTHLY_STRATEGY_REVIEW`, `TAX_FUND_SWITCH_REVIEW`, `SINKING_FUND_PLAN`, `EARNINGS_DIGEST`, `AD_HOC` | Must | 3 |
| AI-04 | หน้า **AI Reports**: รายการรายงานตามวันที่, สรุป 3 บรรทัดบนสุด, รายละเอียดราย holding/พอร์ต, แหล่งอ้างอิง (ลิงก์), ระดับความมั่นใจ | Must | 3 |
| AI-05 | แต่ละ recommendation ในรายงาน → สร้าง Action Item อัตโนมัติ (ไปที่ `DASH-03`) ผู้ใช้กด **รับ / ปฏิเสธ / เลื่อน** + ใส่เหตุผล; ถ้ารับ ระบบช่วยกรอก transaction ร่างไว้ให้ (ผู้ใช้ยืนยันหลังทำรายการจริงที่โบรกเกอร์) | Must | 3 |
| AI-06 | Track record: เก็บผลของ recommendation ย้อนหลัง (ราคา ณ วันแนะนำ vs 1/3/6 เดือนต่อมา) เพื่อประเมินว่าคำแนะนำแบบไหนได้ผล | Should | 4 |
| AI-07 | **Prompt Library** ในแอป: เก็บ prompt มาตรฐานสำหรับแต่ละประเภทรายงาน (ให้ผู้ใช้ copy ไปตั้ง Claude scheduled task) + ตั้งความถี่ที่แนะนำ (weekly ทุกเสาร์เช้า, monthly ต้นเดือน, tax review ทุกเดือนและถี่ขึ้นช่วง ต.ค.–ธ.ค.) | Must | 3 |
| AI-08 | ทุกหน้าที่แสดงผล AI ต้องมี disclaimer: เป็นข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุนจากผู้ได้รับอนุญาต, ผู้ใช้ตัดสินใจเอง | Must | 3 |
| AI-09 | Ask AI (in-app chat) ถามเกี่ยวกับพอร์ตตัวเองโดยใช้ snapshot เป็น context ผ่าน Claude API | Could | 4 |
| AI-10 | ถ้าไม่ได้รับรายงานตามรอบที่ตั้งไว้ (เช่น เกิน 2 วัน) แจ้งเตือนผู้ใช้ว่า scheduled task อาจหยุดทำงาน | Should | 3 |
| AI-11 | **Notes API** (เพิ่มใน v2.0, คู่กับ `NOTE-09`): `POST /api/ai/notes` (สร้างหน้าจาก Markdown, ระบุ type/parent/links ได้), `POST /api/ai/notes/{id}/append`, `GET /api/ai/notes/{id}` (คืน Markdown), `GET /api/ai/notes/search?q=` — ให้ Claude จดงานวิจัยอิสระ (เช่น deep-dive หุ้นหนึ่งตัว) ลงสมุดโน้ตได้โดยไม่ต้องอยู่ในรูป report schema | Must | 3 |
| AI-12 | รายงาน (`AI-02`) รับ field เสริม `body_markdown` (บทวิเคราะห์ฉบับเต็ม) — แสดงในหน้า AI Report และในหน้าโน้ตที่สร้างตาม `NOTE-08` | Must | 3 |
| AI-14 | Snapshot (`AI-01`) รวมแผนซื้อ + เงื่อนไข `AI_CHECK`; รายงาน (`AI-02`) รับ field เสริม `watchlist_signals: [{ symbol, market, condition_id, met: true\|false\|null, value?, note, sources[] }]` → อัปเดตสถานะเงื่อนไข WATCH-10 | Must | 3 |
| AI-13 | มีสคริปต์ตัวอย่าง `scripts/claude-research.sh` สำหรับรัน Claude Code แบบ headless จาก cron บนเครื่องเดียวกับแอป (ทางเลือกแทน cloud schedule ที่เข้าถึง localhost ไม่ได้) | Should | 3 |

### 4.10 Alerts & Notifications (`ALERT`)
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| ALERT-01 | ประเภทกฎแจ้งเตือน: ราคาถึงระดับ, % เปลี่ยนแปลงรายวัน, drawdown เกิน X%, drift เกิน band, XD/ปันผลเข้า, ครบกำหนด DCA, bucket ใกล้ครบกำหนด/ยอดขาด, room ลดหย่อนคงเหลือช่วงปลายปี, AI report ใหม่, thesis ครบรอบทบทวน | Must | 1–3 |
| ALERT-02 | ช่องทาง: iOS Push (APNs), Web push, Email digest; ผู้ใช้เลือกต่อประเภท | Must | 1 |
| ALERT-03 | **Daily Digest** 1 ข้อความ/วัน (เวลาที่ผู้ใช้เลือก เช่น 07:30) สรุปทุกอย่างแทนการเด้งหลายครั้ง; เฉพาะเหตุการณ์ระดับ 🔴 ส่งทันที | Must | 2 |
| ALERT-04 | Quiet hours + จำกัดจำนวน push ต่อวัน | Should | 2 |
| ALERT-05 | ค่า default alert ถูกสร้างอัตโนมัติจาก IPS (เช่น rebalance band, drawdown limit) ผู้ใช้ไม่ต้องตั้งเองทีละตัว | Must | 2 |
| ALERT-06 | แตะ notification แล้วเปิดไปยังหน้าที่เกี่ยวข้องโดยตรง (deep link) | Must | 2 |

### 4.11 Review & Journal (`REV`)
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| REV-01 | **Weekly Review (5 นาที)**: wizard สั้น — ดูผลสัปดาห์, เคลียร์ Action Inbox, อ่าน AI weekly summary | Must | 3 |
| REV-02 | **Monthly Review (15 นาที)**: ความคืบหน้าเป้าหมาย, drift/rebalance, hygiene check (`WATCH-03`), กองลดหย่อน (`TAX-05`), bucket plan (`SINK`), ปรับ IPS ถ้าจำเป็น | Must | 3 |
| REV-03 | **Annual Review**: สรุปผลทั้งปี, ปรับเป้าหมาย, ตั้งแผนลดหย่อนปีถัดไป, ทำแบบประเมิน risk profile ใหม่ | Should | 4 |
| REV-04 | **Decision Journal**: ทุกการซื้อ/ขาย/สับเปลี่ยน/ปฏิเสธคำแนะนำ บันทึกเหตุผลสั้น ๆ + อารมณ์ (optional) → ย้อนดูได้ | Should | 2 |
| REV-05 | Streak / ความสม่ำเสมอในการทบทวน (gamification เบา ๆ) | Could | 4 |

### 4.12 Reports (`RPT`)
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| RPT-01 | ผลตอบแทนรายพอร์ต/รวม: TWR และ MWR (XIRR), เทียบ benchmark ที่เลือก (เช่น S&P 500, SET TRI) | Must | 2 |
| RPT-02 | รายงานปันผล: รายเดือน/รายปี, แยกตาม holding, yield on cost, ภาษีหัก ณ ที่จ่าย | Must | 2 |
| RPT-03 | สรุปลดหย่อนภาษีปลายปี (ยอดซื้อแต่ละประเภท, ประมาณการภาษีที่ประหยัด) export PDF | Must | 2 |
| RPT-04 | Export ข้อมูลทั้งหมด CSV/JSON | Must | 1 |

### 4.13 Settings & Security (`SET`)
| ID | Requirement | Priority | Phase |
|---|---|---|---|
| SET-01 | จัดการ API token สำหรับ AI integration: สร้าง/ตั้ง scope/ตั้งวันหมดอายุ/revoke, แสดงเวลาใช้ล่าสุด | Must | 3 |
| SET-02 | ไม่เก็บรหัสผ่านโบรกเกอร์/เลขบัญชีเต็ม (เก็บเฉพาะชื่อ + 4 ตัวท้ายถ้าต้องการ) | Must | 1 |
| SET-03 | ลบบัญชีและข้อมูลทั้งหมดได้ (สอดคล้อง PDPA และ App Store guideline) | Must | 1 |
| SET-04 | ตั้งค่าภาษา, สกุลเงิน, เวลา daily digest, threshold default ต่าง ๆ | Must | 1 |

### 4.14 Notes & Research (`NOTE`) — สมุดโน้ตแบบ Notion (เพิ่มใน v2.0)
**แนวคิด:** ยก editor แบบ Notion จากโปรเจกต์ `planner-system` (BlockNote) มาเป็นเวอร์ชันผู้ใช้คนเดียว แล้วทำให้ "รู้จัก" ข้อมูลการลงทุน — ทุกหน้าโน้ตผูกกับหุ้น/กองทุน/พอร์ต/เป้าหมาย/bucket ได้ และงานวิจัยจาก Claude ไหลเข้ามาเป็นหน้าโน้ตโดยอัตโนมัติ

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| NOTE-01 | **Page tree**: หน้าโน้ตซ้อนกันได้ไม่จำกัดหัวข้อ (ลึกสุด 10 ชั้น), มี emoji icon + ชื่อ, ลากจัดลำดับ/ย้ายเข้าออกได้, สร้างหน้าย่อย, duplicate, breadcrumb | Must | 1 |
| NOTE-02 | **Block editor** (BlockNote): paragraph, heading 1–3, bullet/numbered/check list, toggle, quote, callout-style quote, code, divider, table, รูปภาพ, ไฟล์แนบ; slash menu (`/`), formatting toolbar, drag block, วาง markdown ได้; เมนูเป็นภาษาไทย | Must | 1 |
| NOTE-03 | **Autosave** (debounce ≤ 1 วิ, flush เมื่อ blur/ปิดแท็บ) พร้อมสถานะ "กำลังบันทึก / บันทึกแล้ว"; ป้องกันเขียนทับด้วย version (optimistic concurrency) | Must | 1 |
| NOTE-04 | **Note type + template**: `IDEA` (ไอเดียลงทุน), `THESIS`, `RESEARCH`, `JOURNAL` (บันทึกการตัดสินใจ), `REVIEW` (ผลทบทวนรายสัปดาห์/เดือน), `AI_RESEARCH`, `GENERAL` — เลือก template ตอนสร้างได้ (โครงหัวข้อสำเร็จรูปภาษาไทย) | Must | 1 |
| NOTE-05 | **Entity links**: ผูกหน้าโน้ตกับ instrument / portfolio / goal / bucket / AI report ได้หลายรายการ → หน้า holding, พอร์ต, bucket แสดงแท็บ/การ์ด "โน้ตที่เกี่ยวข้อง" และสร้างโน้ตใหม่จากหน้านั้นได้ (ผูกให้อัตโนมัติ) | Must | 2 |
| NOTE-06 | **Idea pipeline**: โน้ตประเภท `IDEA` มี property: สถานะ (`NEW` → `RESEARCHING` → `READY` → `ACTED` / `DROPPED`), ความมั่นใจ 1–5, สัญลักษณ์ที่เกี่ยวข้อง → มีมุมมองบอร์ด (คอลัมน์ตามสถานะ) และตาราง | Must | 2 |
| NOTE-07 | **Thesis page**: thesis แบบย่อใน `WATCH-01` (เหตุผล/ราคาเป้า/เงื่อนไขขาย) มีปุ่ม "เขียน thesis ฉบับเต็ม" → สร้าง/เปิดหน้าโน้ตประเภท `THESIS` ที่ผูกกับ holding นั้น | Must | 2 |
| NOTE-08 | **AI Research → Notes**: ทุกรายงานที่เข้า `AI-02` สร้างหน้าโน้ตประเภท `AI_RESEARCH` อัตโนมัติใต้โฟลเดอร์ "งานวิจัยจาก Claude / <ปี-เดือน>" (สรุป, findings, recommendations, แหล่งอ้างอิง เป็น block ที่อ่าน/แก้/จดเพิ่มได้) และผูกกับ instrument/พอร์ตที่รายงานกล่าวถึง | Must | 3 |
| NOTE-09 | **Notes API สำหรับ Claude** (`AI-11`): สร้างหน้า, ต่อท้ายหน้า, อ่านหน้า, ค้นหา — รับ/ส่งเนื้อหาเป็น Markdown; token scope `notes:read` / `notes:write` | Must | 3 |
| NOTE-10 | **ค้นหา** ชื่อ + เนื้อหาทั้งสมุด (ภาษาไทยได้), กรองตามประเภท/สิ่งที่ผูก; ค้นหาด่วนด้วย Ctrl/⌘+K | Must | 2 |
| NOTE-11 | **Favorites + Recent**: ปักหมุดหน้าที่ใช้บ่อย, รายการหน้าที่แก้ล่าสุด | Should | 2 |
| NOTE-12 | **ถังขยะ**: ลบแบบ soft delete (ทั้ง subtree), กู้คืนได้, ลบถาวรได้ | Should | 2 |
| NOTE-13 | **Export / Import Markdown** ต่อหน้า (คัดลอกหรือดาวน์โหลด `.md`) | Should | 2 |
| NOTE-14 | **Decision Journal ในโน้ต**: `REV-04` เก็บเป็น JournalEntry สั้น ๆ และกด "ขยายเป็นโน้ต" ได้; ผล Weekly/Monthly Review (`REV-01/02`) บันทึกสรุปเป็นหน้า `REVIEW` | Should | 3 |
| NOTE-15 | Mention ในเนื้อหา: `@` อ้างถึงหน้าโน้ตอื่น หรือ instrument (แสดง chip คลิกไปหน้าได้) | Should | 2 |
| NOTE-16 | ใช้งานบนมือถือได้ (อ่านสบาย, แก้ไขได้, tree เป็น drawer) | Must | 1 |
| NOTE-17 | Database ในหน้า (table/kanban/calendar), diagram, version history ของหน้า | Could | 4+ |

**Business rules — Notes**
| ID | Rule |
|---|---|
| BR-N1 | เนื้อหาเก็บเป็น BlockNote JSON (source of truth) + `content_text` (ข้อความล้วนสำหรับค้นหา) |
| BR-N2 | ขนาดเนื้อหาต่อหน้า ≤ 2 MB, ≤ 5,000 block; ไฟล์แนบ ≤ 20 MB/ไฟล์, รูป png/jpeg/gif/webp เท่านั้น, ตรวจชนิดไฟล์จาก magic bytes |
| BR-N3 | หน้า `AI_RESEARCH` ที่ระบบสร้าง ผู้ใช้แก้/จดเพิ่มได้ แต่รายงานต้นฉบับ (raw JSON) ยังอยู่ใน `AIReport` เสมอ |
| BR-N4 | การ ingest ซ้ำ (`report_id` เดิม) ต้องไม่สร้างหน้าโน้ตซ้ำ |

---

## 5. Key User Flows

### Flow A — Daily check (iOS, ≤ 1 นาที)
1. เปิดแอป → Face ID → Dashboard
2. ดูมูลค่ารวม + สีสถานะแต่ละพอร์ต
3. ถ้า Action Inbox มีรายการ → แตะ → อ่านเหตุผล → รับ/ปฏิเสธ/เลื่อน
4. ปิดแอป

### Flow B — เงินเข้า Sinking Fund ประจำเดือน
1. วันที่ 25 ระบบแจ้ง "เงิน 18,000 บาทเข้า bucket ลดหย่อนปลายปีแล้วหรือยัง?"
2. ผู้ใช้ยืนยัน → ระบบแสดงแผนวางเงินตาม ladder (เช่น เหลือ 7 เดือนก่อนจ่าย → แนะนำสัดส่วนตลาดเงิน X% / หุ้นปันผลไม่เกิน Y%) + worst case
3. ผู้ใช้ทำรายการจริงที่แอปธนาคาร/โบรกเกอร์ → กลับมาบันทึก (quick-add)

### Flow C — AI Weekly Review → Action
1. เสาร์ 07:00 Claude scheduled task: `GET /api/ai/snapshot` → วิจัย → `POST /api/ai/reports`
2. แอปส่ง push "รายงานประจำสัปดาห์พร้อมแล้ว: 2 เรื่องควรพิจารณา"
3. ผู้ใช้เปิดอ่านสรุป → Action Item เช่น "กอง RMF A drawdown 12% แย่กว่ากองเทียบเคียง 3 เดือนติด — พิจารณาสับเปลี่ยนไป B"
4. ผู้ใช้รับ → ทำรายการที่ บลจ. → กลับมายืนยัน transaction ที่ระบบร่างไว้ → บันทึกเหตุผลใน Journal

### Flow D — Monthly hygiene หุ้น US
1. ต้นเดือนระบบรัน hygiene check → พบ 6 ตัวน้ำหนัก < 2%, 4 ตัวไม่ได้ทบทวน thesis > 90 วัน
2. Monthly Review wizard พาไล่ทีละตัว: เก็บ / เพิ่มน้ำหนัก / ขายรวมเข้าตัวหลักหรือ ETF
3. อัปเดต thesis + วันทบทวนถัดไป

---

## 6. Business Rules & Calculations
| ID | Rule |
|---|---|
| BR-01 | มูลค่า THB ของหุ้น US = ราคา USD × จำนวน × อัตรา USD/THB ณ วันเดียวกัน |
| BR-02 | ต้นทุนเฉลี่ยใช้วิธี Weighted Average (ค่า default) — ให้เลือก FIFO ได้ใน settings |
| BR-03 | Drift = น้ำหนักจริง − น้ำหนักเป้าหมาย; เกิน band ที่ IPS กำหนด → Action Item |
| BR-04 | Drawdown = (มูลค่าปัจจุบัน − มูลค่าสูงสุดในช่วงที่ถือ) / มูลค่าสูงสุดในช่วงที่ถือ |
| BR-05 | สีสถานะพอร์ต: 🔴 ถ้ามี action ระดับ critical ค้าง หรือ drawdown เกิน limit ใน IPS; 🟡 ถ้ามี action ปกติค้าง หรือ drift เกิน band; ไม่เช่นนั้น 🟢 |
| BR-06 | Sinking fund: ห้ามระบบแนะนำสินทรัพย์ที่ราคาผันผวนสำหรับเงินที่ต้องใช้ภายในช่วงขั้นต่ำของ ladder (default 3 เดือน) |
| BR-07 | กฎภาษีทั้งหมดอ่านจาก Tax Rule Config ของปีภาษีนั้น; ถ้ายังไม่มี config ของปีนั้น แสดงคำเตือนและไม่คำนวณ room |
| BR-08 | ระบบไม่ส่งคำสั่งซื้อขาย — Action ที่ "รับ" แล้วสร้างเพียง transaction ร่าง สถานะ `PENDING_CONFIRM` |

---

## 7. Non-Functional Requirements (สรุป)
| ID | Requirement |
|---|---|
| NFR-01 | Dashboard โหลด < 2 วินาทีบน 4G (ใช้ข้อมูล pre-computed รายวัน + cache) |
| NFR-02 | iOS ดูข้อมูลล่าสุดได้แบบ offline (read-only cache) |
| NFR-03 | เข้ารหัสข้อมูลระหว่างส่ง (TLS) และข้อมูลอ่อนไหวที่เก็บ; API token เก็บแบบ hash |
| NFR-04 | Audit log สำหรับการเรียก AI API (เวลา, token, ขนาด payload, ผลลัพธ์) |
| NFR-05 | รองรับ Dark mode, Dynamic Type บน iOS |
| NFR-06 | ตัวเลขเงินใช้ decimal (ไม่ใช้ float), timezone หลัก Asia/Bangkok, แสดงเวลาตลาด US อย่างถูกต้องรวมช่วง DST |
| NFR-07 | Test coverage สำหรับ calculation engine (ต้นทุน, ผลตอบแทน, drift, tax room) ≥ 90% |

---

## 8. Compliance & Disclaimer
- แอปเป็นเครื่องมือส่วนบุคคลสำหรับจัดระเบียบและติดตาม ไม่ใช่บริการแนะนำการลงทุน
- ข้อความ AI ต้องระบุว่าเป็นข้อมูลประกอบ และให้ผู้ใช้ตัดสินใจเอง (`AI-08`)
- ถ้าจะเปิดให้ผู้ใช้อื่นใช้ในอนาคต ต้องตรวจสอบกฎหมายที่เกี่ยวข้อง (เช่น การให้คำแนะนำการลงทุนภายใต้กำกับของ ก.ล.ต., PDPA) ก่อน

---

## 9. Tech Stack (Final — v2.0)
| Layer | ตัดสินใจแล้ว |
|---|---|
| Web + PWA | Next.js 16 (App Router) + TypeScript + **Material UI 9 (ธีม pastel, light/dark)** + MUI X Charts; ฟอนต์ IBM Plex Sans Thai |
| Backend/API | Next.js full-stack: server actions (UI) + route handlers (`/api/ai/*`, `/api/cron/*`, ไฟล์); service layer แยกจาก UI เพื่อให้ native app ในอนาคตเรียกผ่าน REST ได้ |
| Database | PostgreSQL 17 + Drizzle ORM (self-host ด้วย Docker); เงินเก็บเป็น `numeric`, คำนวณด้วย `decimal.js` |
| Auth | Better Auth (email + password, เจ้าของคนเดียว — ปิดสมัครหลังมีผู้ใช้คนแรก) |
| Notes editor | BlockNote 0.55 (`@blocknote/mantine` ธีมให้เข้ากับ MUI) — port จาก `planner-system` |
| Market data | Provider interface: Yahoo Finance chart (หุ้น US/ไทย, FX, ปันผล), Finnomena public API (NAV กองทุนไทย), Manual, Mock (test/demo) — ดู `D-05` |
| Jobs | `node-cron` ในโปรเซสแอป + `/api/cron/*` (สำรองสำหรับ cron ภายนอก): ดึงราคา, snapshot รายวัน, rule engine, digest |
| Notifications | In-app notification center + Web Push (VAPID; ใช้ได้บน iOS PWA 16.4+) + Email digest (SMTP, optional) |
| iOS (Release 1) | PWA: manifest + service worker (offline read cache) + mobile-first layout + bottom navigation + quick-add |
| AI | Claude scheduled task / Claude Code headless ↔ Snapshot / Report Ingest / Notes API (Bearer token + scope) |
| Test | Vitest (unit: calculation engine ≥ 90% coverage; integration: service + Postgres จริง), Playwright (e2e flow หลัก) |

---

## 10. Core Data Model (เริ่มต้น)
```
User(id, email, locale, base_currency, risk_level, created_at)
TaxProfile(user_id, tax_year, est_income, other_deductions_json)
TaxRuleConfig(tax_year, fund_type, pct_cap, thb_cap, group_cap_key, holding_rule_json, notes)
Goal(id, user_id, name, target_amount, target_date, priority)
Portfolio(id, user_id, goal_id?, type, name, institution, currency)
InvestmentPolicy(id, portfolio_id, version, objective, horizon_months, rebalance_band_pct,
                 max_holdings, drawdown_limit_pct, monthly_dca, target_allocation_json, change_reason)
Instrument(id, symbol, market[US|SET|MAI|TH_FUND|CASH], name, currency, sector, fund_type?, risk_level?, is_tax_eligible)
Holding(id, portfolio_id, instrument_id, quantity, avg_cost, thesis_id?)
Transaction(id, portfolio_id, instrument_id?, type, trade_date, quantity, price, fee, tax, fx_rate,
            amount_thb, status[CONFIRMED|PENDING_CONFIRM], note, source[MANUAL|CSV|AI_DRAFT])
TaxLot(id, transaction_id, tax_year, fund_type, eligible_sell_date, status)
Thesis(id, holding_id, role, reason, target_price, exit_condition, next_review_date, updated_at)
Bucket(id, user_id, name, target_amount, due_date, recurrence, monthly_contribution, linked_goal_id?, linked_tax_year?)
BucketLadderRule(bucket_id, min_months_to_due, max_months_to_due, allowed_asset_classes, max_risky_pct)
PriceHistory(instrument_id, date, close, nav?, dividend?)
FxRate(date, pair, rate)
DividendEvent(instrument_id, xd_date, pay_date, amount_per_unit)
AlertRule(id, user_id, type, target_ref, params_json, channel, enabled)
ActionItem(id, user_id, source[RULE|AI|SYSTEM], severity, title, body, ref_json, status[OPEN|ACCEPTED|REJECTED|SNOOZED], decided_at, decision_note)
AIReport(id, user_id, report_id, type, period_start, period_end, summary, payload_json, received_at)
AIRecommendation(id, ai_report_id, action_item_id, kind, target_ref, rationale, confidence, price_at_rec)
JournalEntry(id, user_id, ref_json, note, mood?, created_at)
ApiToken(id, user_id, name, scopes, token_hash, expires_at, last_used_at)

-- เพิ่มใน v2.0
NotePage(id, user_id, parent_id?, type[GENERAL|IDEA|THESIS|RESEARCH|JOURNAL|REVIEW|AI_RESEARCH], title, icon,
         content_json, content_text, props_json{status,conviction,...}, position, depth, version,
         is_favorite, ai_report_id?, created_at, updated_at, deleted_at?, deleted_batch?)
NoteLink(id, page_id, entity_type[INSTRUMENT|PORTFOLIO|GOAL|BUCKET|AI_REPORT], entity_id)
FileObject(id, user_id, page_id?, storage_key, original_name, mime, size_bytes, kind[IMAGE|ATTACHMENT])
PortfolioSnapshot(portfolio_id, date, value_thb, cost_thb, net_flow_thb, twr_index)   -- pre-computed รายวัน (NFR-01)
WatchlistItem(id, user_id, instrument_id, target_buy_price, note)
RiskAssessment(id, user_id, answers_json, score, level, created_at)
Notification(id, user_id, kind, title, body, link, severity, read_at, created_at)
PushSubscription(id, user_id, endpoint, keys_json, user_agent)
AiAuditLog(id, token_id, method, path, status, payload_bytes, created_at)
ReviewSession(id, user_id, kind[WEEKLY|MONTHLY|ANNUAL], period_key, state_json, completed_at, note_page_id?)
```
> Data model ที่ implement จริงอยู่ใน `src/db/schema/*` — ถ้าต่างจากร่างนี้ให้ยึด schema ในโค้ด

---

## 11. AI Report JSON Schema (ร่าง)
```json
{
  "report_id": "2026-W49-weekly",
  "type": "WEEKLY_PORTFOLIO_REVIEW",
  "period": { "start": "2026-11-30", "end": "2026-12-06" },
  "generated_at": "2026-12-06T07:05:00+07:00",
  "summary": ["...", "...", "..."],
  "market_context": "ภาพรวมตลาดสั้น ๆ",
  "body_markdown": "(optional, AI-12) บทวิเคราะห์ฉบับเต็มเป็น Markdown — แสดงในหน้ารายงานและหน้าโน้ต",
  "portfolio_findings": [
    { "portfolio_ref": "us-growth", "status": "YELLOW", "finding": "...", "metrics": { "drift_pct": 6.2 } }
  ],
  "holding_findings": [
    { "symbol": "XXXX", "market": "US", "signal": "REVIEW_THESIS", "finding": "...", "sources": ["https://..."] }
  ],
  "recommendations": [
    {
      "kind": "SWITCH_FUND | REBALANCE | TRIM | ADD | HOLD | REVIEW_THESIS | MOVE_BUCKET_TO_SAFE",
      "severity": "INFO | NORMAL | CRITICAL",
      "target": { "from": "FUND_A", "to": "FUND_B", "amount_thb": 20000 },
      "rationale": "เหตุผล",
      "risks": "ข้อควรระวัง",
      "confidence": 0.6,
      "sources": ["https://..."]
    }
  ],
  "disclaimer": "ข้อมูลประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน"
}
```
Validation: ปฏิเสธ (HTTP 422) ถ้าไม่มี `report_id`, `type`, `summary`; ถ้า `report_id` ซ้ำ ให้ตอบ 200 แบบ idempotent โดยไม่สร้างซ้ำ

---

## 12. Delivery Phases
| Phase | เนื้อหา | ผลลัพธ์ที่ใช้ได้ |
|---|---|---|
| **1 — MVP Tracking** | ACC, PORT (manual + CSV + quick-add), MKT ราคา/FX/NAV, DASH พื้นฐาน, SINK-01/02, GOAL-01/03, TAX-01, ALERT ราคา/push, SET | เปิดดูสถานะทุกพอร์ตได้ทุกวันบน iOS + Web |
| **2 — Strategy & Rules** | GOAL drift/rebalance, WATCH thesis + health + hygiene, TAX room/lots/monitor/checklist, SINK ladder/yield plan/glide-down, ALERT digest/defaults, RPT, REV-04 | ระบบบอกเองว่าต้องทำอะไร |
| **3 — AI Integration** | AI-01–08,10, TAX-06, REV-01/02, WATCH-04–06, SINK-05/07, DASH-07 widget, Prompt Library | รับรายงาน Claude รายสัปดาห์/เดือน → Action Inbox |
| **4 — Enhancement** | AI-06 track record, AI-09 chat, PORT-09 statement extraction, REV-03/05 | ประเมินคุณภาพคำแนะนำ, ลดงานกรอกข้อมูล |

---

## 13. Acceptance Criteria ตัวอย่าง
- **DASH-01:** เมื่อมีหุ้น US 10 ตัว หุ้นไทย 5 ตัว กอง 4 กอง และ bucket 2 ก้อน ยอดรวมบน Dashboard ต้องตรงกับผลรวมรายพอร์ต (คลาดเคลื่อนไม่เกิน 0.01 บาท) และแสดงวันที่ของราคาที่ใช้
- **GOAL-05:** IPS กำหนด target หุ้น A 30% band ±5% ถ้าน้ำหนักจริงเป็น 36% ต้องเกิด Action Item "Rebalance" ภายในรอบคำนวณถัดไป พร้อมจำนวนเงินที่ต้องลดเพื่อกลับเป็น 30%
- **SINK-03/BR-06:** Bucket ครบกำหนดอีก 2 เดือน ระบบต้องไม่แนะนำหุ้นหรือกองหุ้นใด ๆ และต้องแจ้ง glide-down ถ้ายังมีสินทรัพย์เสี่ยงอยู่
- **TAX-02:** เมื่อเปลี่ยนค่าใน TaxRuleConfig ของปีนั้น room คงเหลือต้องคำนวณใหม่ทันทีโดยไม่ต้อง deploy
- **AI-02:** POST รายงานที่ถูก schema → เกิด AIReport 1 รายการ และ ActionItem เท่ากับจำนวน recommendations; POST ซ้ำด้วย `report_id` เดิมต้องไม่สร้างซ้ำ
- **AI-05:** กด "รับ" recommendation ประเภท SWITCH_FUND → เกิด transaction ร่าง SWITCH_OUT/SWITCH_IN สถานะ `PENDING_CONFIRM` และไม่มีผลต่อยอด holding จนกว่าผู้ใช้จะยืนยัน

---

## 14. Appendix — ตัวอย่าง Prompt สำหรับ Claude Scheduled Task (Weekly)
```
คุณคือผู้ช่วยวิจัยพอร์ตส่วนตัว
1. เรียก GET {APP_URL}/api/ai/snapshot ด้วย token ที่ให้ไว้
2. ตรวจทุกพอร์ตเทียบกับ Investment Policy: drift, drawdown, hygiene, ข่าวสำคัญของ holding ในสัปดาห์นี้
3. กองลดหย่อน: เทียบผลงานกับกองในหมวดเดียวกันที่สับเปลี่ยนได้ และระบุว่าควรพิจารณาสับเปลี่ยนหรือไม่ พร้อมเหตุผลและความเสี่ยง
4. Sinking fund: ตรวจว่าการวางเงินสอดคล้องกับระยะเวลาก่อนวันจ่ายหรือไม่
5. ค้นข้อมูลจากแหล่งที่เชื่อถือได้และแนบลิงก์ทุกข้อสรุป
6. สร้าง JSON ตาม schema ใน Section 11 แล้ว POST ไปที่ {APP_URL}/api/ai/reports
7. ห้ามแนะนำให้ใช้เงินจาก bucket ที่ครบกำหนดภายใน 3 เดือนไปลงสินทรัพย์ผันผวน
8. ระบุชัดว่าเป็นข้อมูลประกอบการตัดสินใจ ผู้ใช้เป็นผู้ตัดสินใจเอง
```
---

## 15. Product Owner Decision Log (v2.0)
การตัดสินใจขั้นสุดท้ายของ Product Owner สำหรับ Release 1 — ใช้แทนข้อความใน draft v1.0 ที่ขัดกัน

| ID | เรื่อง | ตัดสินใจ | เหตุผล |
|---|---|---|---|
| D-01 | UI framework | **Material UI 9 + ธีม pastel** (แทน Tailwind/shadcn ใน draft) รองรับ light/dark | เจ้าของโปรเจกต์กำหนด: modern, clean, อ่านง่าย, pastel |
| D-02 | iOS | Release 1 ส่งเป็น **PWA ติดตั้งบน iPhone ได้** (Add to Home Screen): mobile-first, bottom nav, offline read cache, Web Push. Native SwiftUI + Face ID (`ACC-02`) + Widget (`DASH-07`) + APNs → Release 2 | สภาพแวดล้อม build เป็น Linux ไม่มี Xcode จึง build/ทดสอบ native ไม่ได้; PWA ตอบโจทย์ "เปิดดูทุกวัน 1 นาที" ได้ทันทีด้วย codebase เดียว และ service layer แยกไว้ให้ native มาต่อ REST ภายหลัง |
| D-03 | Login | Email + password, เจ้าของคนเดียว (สมัครได้เฉพาะผู้ใช้คนแรก). Sign in with Apple → Release 2 | ต้องมี Apple Developer account + โดเมนจริง |
| D-04 | Database | PostgreSQL 17 self-host (Docker) + Drizzle — ไม่ใช้ Supabase | ข้อมูลการเงินส่วนตัวอยู่ในเครื่องตัวเอง, ใช้ stack เดียวกับ `planner-system` |
| D-05 | Market data | Yahoo Finance chart endpoint (หุ้น US, หุ้นไทย `.BK`, USD/THB, ปันผล) + Finnomena public API (NAV กองทุนไทย) + กรอกเอง + Mock. ทั้งสองแหล่งเป็น **unofficial / ไม่มี SLA / ใช้ส่วนตัวเท่านั้น** — ทำเป็น provider interface สลับได้ (เช่น SEC Open API ที่ต้องขอ key, หรือ API เชิงพาณิชย์) และมี `MKT-07` รองรับตอนดึงไม่ได้ | ใช้ได้จริงทันทีโดยไม่มีค่าใช้จ่าย/ไม่ต้องขอ key; ถ้าจะเปิดให้คนอื่นใช้ต้องเปลี่ยนเป็นแหล่งที่มี license |
| D-06 | Notes | เพิ่มโมดูล `NOTE` (Section 4.14) โดย port editor จาก `planner-system`: BlockNote + page tree + template + upload. **ไม่ port** ใน R1: database ในหน้า, Excalidraw, สมการ, realtime collab, page lock | ผู้ใช้คนเดียวไม่ต้องใช้ collab; database view มีขนาดใหญ่ (~8k บรรทัด) — ใช้ "Idea pipeline" (`NOTE-06`) แทนในจุดที่จำเป็น |
| D-07 | AI report ↔ Notes | รายงานเก็บ 2 ที่: (1) `AIReport` แบบมีโครงสร้าง → Action Item, (2) หน้าโน้ต `AI_RESEARCH` ที่อ่าน/จดต่อได้ (`NOTE-08`) และมี Notes API ให้ Claude เขียนงานวิจัยอิสระ (`AI-11`) | ผู้ใช้อยาก "เห็นงานวิจัยจาก Claude schedule ในโน้ต" และอยากจดความเห็นตัวเองต่อท้าย |
| D-08 | Notification | In-app center + Web Push + Email digest (ถ้าตั้ง SMTP). APNs → Release 2 | ตาม D-02 |
| D-09 | เงินสดในพอร์ต | แต่ละพอร์ตเลือก `track_cash` ได้: **ปิด** (default สำหรับพอร์ตหุ้น/กองทุน) = BUY/SELL ไม่กระทบเงินสด และนับ BUY เป็นเงินเข้า/SELL+ปันผลเป็นเงินออกในการคิดผลตอบแทน; **เปิด** (default สำหรับ `SINKING_FUND`/`CASH`) = ต้องมี DEPOSIT/WITHDRAW และ BUY/SELL ตัดเงินสดในพอร์ต | คนยุ่งไม่อยากบันทึกเงินโอนเข้าโบรกทุกครั้ง แต่ bucket ต้องรู้ยอดเงินสดจริง |
| D-10 | นิยาม drawdown | Holding: จากราคาปิดสูงสุดนับตั้งแต่วันซื้อครั้งแรก. Portfolio: จากจุดสูงสุดของดัชนี TWR (ตัดผลของเงินเข้า-ออก) | ไม่ให้เงินฝากเพิ่ม/ถอนทำให้ drawdown เพี้ยน |
| D-11 | กฎภาษีเริ่มต้น | Seed `TaxRuleConfig` ปีภาษี 2025 และ 2026 เป็น **ค่าเริ่มต้นที่ต้องตรวจสอบ** (ขั้นบันไดภาษี, RMF, ThaiESG, กลุ่มเกษียณ 500,000) พร้อมป้าย "โปรดตรวจสอบกับประกาศกรมสรรพากร" และแก้ได้ในหน้า Settings | ตามคำสั่งข้อ 5 — ไม่ hard-code; PO ไม่รับรองความถูกต้องของกฎปี 2026 |
| D-12 | ภาษา | ไทยเป็นค่าเริ่มต้น, สลับ English ได้ใน Settings; ข้อความแยกเป็น dictionary ต่อโมดูล | ตามหัวเอกสาร |
| D-13 | สกุลเงิน | สกุลเงินหลักแสดงผล = THB (ตั้งค่า `ACC-05` เก็บไว้ แต่ R1 รองรับ THB เป็น base เท่านั้น; สินทรัพย์ USD แสดงคู่ USD/THB) | ผู้ใช้เป้าหมายคิดเป็นบาท; ลดความซับซ้อนของ multi-base |
| D-14 | CSV import | Template กลาง + column mapping + preview/validate + จำ mapping ต่อโบรกเกอร์ (`PORT-06`); ไม่ทำ parser เฉพาะโบรกเกอร์ใน R1 | รูปแบบ statement แต่ละโบรกเปลี่ยนบ่อย |
| D-15 | Health Score (`WATCH-02`) | สูตร: เริ่ม 100 หักคะแนน — ผลงานเทียบ benchmark (สูงสุด −25), drawdown (−25), น้ำหนักต่ำกว่าเกณฑ์/สูงเกิน (−15), thesis ไม่ได้ทบทวน/ไม่มี (−20), สัญญาณ AI ล่าสุด (−15). แสดงเหตุผลการหักทุกข้อ | โปร่งใส — ผู้ใช้ต้องเข้าใจว่าทำไมคะแนนต่ำ |
| D-16 | Phase 4 | `AI-06`, `AI-09`, `PORT-09`, `REV-03`, `REV-05`, `NOTE-17` ไม่อยู่ใน Release 1 | คุมขอบเขตให้ส่งของที่ใช้ได้จริงก่อน |
| D-18 | แผนซื้อแบบมีเงื่อนไข (v2.1) | Watchlist ยกระดับเป็น "แผนซื้อ" (WATCH-07…16): เงื่อนไขทางราคา/เทคนิค/ปันผล คำนวณเองทุกวันจากข้อมูลที่มี; เงื่อนไขพื้นฐาน (P/E, การเติบโต, ข่าว) ให้ Claude research ตรวจ (`AI_CHECK`) เพราะ endpoint ข้อมูลพื้นฐานของ Yahoo ต้องใช้ crumb/ปิดสิทธิ์ (ทดสอบแล้ว 2026-12-06) | ตอบ pain "อยากซื้อถ้า…แต่ไม่มีเวลาเฝ้า" โดยไม่ต้องจ่ายค่า data API และให้ผู้ใช้ตัดสินใจล่วงหน้าแทนการซื้อตามอารมณ์ |
| D-17 | ความปลอดภัยเพิ่มเติม | App lock บน PWA ด้วย session อายุ 30 วัน + Privacy mode (`DASH-08`); API token เก็บเฉพาะ SHA-256, แสดง token เต็มครั้งเดียวตอนสร้าง | แทน Face ID ใน R1 |

## 16. Release 1 Scope
**Release 1 = Phase 1 + 2 + 3 บน Web/PWA + โมดูล NOTE** ยกเว้นรายการด้านล่าง

| เลื่อนไป Release 2 | เหตุผล |
|---|---|
| `ACC-02` Face ID, `DASH-07` Widget, APNs ใน `ALERT-02`, Sign in with Apple ใน `ACC-01` | ต้องใช้ native iOS (`D-02`, `D-03`) |
| `MKT-05` ข่าวราย holding อัตโนมัติ, `WATCH-06` earnings mode | R1 ให้ Claude research เป็นผู้สรุปข่าว/งบลงรายงานและโน้ตแทน (ไม่มี news API ฟรีที่เชื่อถือได้) |
| `WATCH-04` look-through ETF | ไม่มีแหล่งข้อมูล holdings ของ ETF ฟรี — R1 ทำ concentration ต่อตัว/sector/top-10 |
| `RPT-03` export PDF | R1 ทำหน้าสรุปที่พิมพ์ได้ (print stylesheet → Save as PDF) |
| Phase 4 ทั้งหมด (`D-16`) | — |

**Definition of Done (Release 1)**
1. `npm run check` ผ่าน (typecheck + lint + unit + integration test) และ calculation engine coverage ≥ 90% (`NFR-07`)
2. Acceptance criteria ใน Section 13 ทุกข้อมี automated test อ้างรหัส FR
3. `npm run seed:demo` สร้างข้อมูลตัวอย่างครบทุกโมดูล (หุ้น US 10 ตัว, หุ้นไทย 5 ตัว, กอง 4 กอง, bucket 2 ก้อน, AI report, โน้ต) และ Playwright e2e เดิน Flow A–D ได้
4. ใช้งานได้ทั้ง desktop (≥ 1200px) และมือถือ (390px) ทั้ง light/dark
