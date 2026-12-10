# Portracker film — NOTE

Made with motionmaxxing (SKILL at /hdd1tb/tmp/motionmaxxing-src/repo). 27.6 s, 1920x1080, 30 fps, smooth clock,
shutter 180° x 8 sub-frames, grain 0.03. **No sound:** this machine has no ElevenLabs key, so there is no voice,
music or SFX (sound-sync.md §9). Plan and beats: `STORYBOARD.md`.

## The idea
A UI documentary of one real morning: five real portfolios collapse into one real number, the day's list shows
only what needs a decision, Claude's recommendation for the year-end tax money is read, and the line that says
pressing รับ only drafts the trade ("ยังไม่ส่งคำสั่งใด ๆ") is marked in lime — AI thinks, you decide. The logo
lands over the real net-worth line its arrow is drawn from.

## Beats and what each buys
1. 0–3.2 s hook — "เงินของคุณ อยู่หลายที่": five real portfolio cards land around the line, then collapse to one point.
2. 3.2–7.9 s proof — the real net worth ฿3,901,644.37 snaps from 1.7x; the real 3-month line draws; whip left.
3. 7.9–9.6 s turn — "ดูแค่เรื่อง ที่ต้องตัดสินใจ" slides in on the whip's direction.
4. 9.6–13.3 s proof — the real "สิ่งที่ต้องทำวันนี้" card; camera pushes onto Claude's item; cursor parks and presses.
5. 13.3–20.0 s proof (the point) — the real recommendation drawer: reason, risk, "ความมั่นใจของ AI: 85%", lime marker on the draft-only line.
6. 20.0–21.3 s proof — the real รับ / ปฏิเสธ buttons; cursor presses รับ (cut before release).
7. 21.3–25.0 s turn — Claude's 11 real report cards stream, dimmed, as the ground for "AI ช่วยคิด / คุณเป็นคนตัดสินใจ".
8. 25.0–27.6 s cta — the mark lands from 3.5x, the wordmark, the app's own tagline "พอร์ตของคุณ ในที่เดียว", the real line underneath; 1.1 s resolved hold.

## Real vs illustrative
- Real (captured from the demo instance at localhost:3103 with the demo account, 2x screenshots, cropped, not edited):
  portfolio cards, net-worth header, the to-do card, the AI recommendation drawer and its buttons, the AI report cards.
  All numbers and Thai UI copy are the demo data's own. The demo data itself is the seeded demo owner, not a real person's money.
- Rebuilt: the net-worth line (scenes 2 and 8) is drawn from the real `portfolio_snapshots` totals of the last 92 days in
  the app's chart colours — not a screenshot of the chart.
- Film copy (not in the app): "เงินของคุณ อยู่หลายที่", "ดูแค่เรื่อง ที่ต้องตัดสินใจ", "AI ช่วยคิด คุณเป็นคนตัดสินใจ".
  The tagline and logo are the brand's own (logo.jpeg, keyed to transparency). Cursor and lime marker are drawn.
- Nothing was clicked in the app: the press on รับ is staged; no transaction was drafted in the demo data.

## Gates (quoted from the scripts on final.mp4 / index.html)
- G0 render exists: PASS — duration 27.57 s matches --expect 27.60 s; audio none (not required).
- G2 no empty frame: PASS — no run of > 3 flat frames.
- G3 end card hold, CTA share: PASS — end hold 1.10 s (0.6-1.4); final shot 2.57 s = 9 % of the film (<= 25 %).
- G5 no page chrome: `lint.mjs` GATE G5: PASS (all C/D/P/T/V rules PASS; it cannot see text inside the screenshots).
- G1 (by eye, no script number): read-text frames are magnified — drawer body text ≈ 0.042 H, the to-do item ≈ 0.045 H
  after the push, the net worth ≈ 0.11 H; fragments are ≥ 0.55 W or cropped by the frame edge. The report montage in
  scene 7 is texture on purpose (dimmed, blurred, not meant to be read).
- G4 (by eye): one hero per frame. In the hook the five cards are cropped ground around the one line.
- Motion: mean luma change 3.1/255, below the human band (median 6.8, IQR 4.4-9.8) — a calm film; a question, not a gate.
- `Motion.selfTest`: ok, 24 samples, 159 elements, 0 mismatches.

## Sheet frames, one sentence each (look-final/sheet.jpg)
1–2. Real portfolio cards cropped top and bottom around the centred line "เงินของคุณ อยู่หลายที่"; hero = the line.
3–4. The white net-worth card with ฿3,901,644.37 and the lime line drawing in; hero = the number.
5. The card mid-whip leaving left; no hero, a transition.
6. "ดูแค่เรื่อง ที่ต้องตัดสินใจ" alone on the lit grey canvas — the most slide-like frame of the film (1.7 s).
7. The dark to-do card, three items; hero = the card.
8. Pushed in on "AI แนะนำ: ย้ายเงินพัก ..." with the cursor; hero = that item.
9. The drawer's title and reason; hero = the title.
10–12. The reasoning scrolled, then the lime marker under the draft-only line; hero = the marked line.
13–14. Dimmed report cards with "AI ช่วยคิด / คุณเป็นคนตัดสินใจ"; hero = the words.
15. The mark arriving from 3.5x, blurred, over the fading words — mid-transition.
16. The lockup on near-black with the faint lime line below; hero = the mark.

## Tooling notes (honest)
- Node is v20.19.6; the skill wants 22. render.mjs and lint.mjs ran with `node --experimental-websocket` (Node 20 has no
  global WebSocket). Chrome needed `TMPDIR=/hdd1tb/tmp/mm-tmp` because /tmp/Crashpad belongs to another user.
- ffmpeg is 4.4, which lacks `-fps_mode`; look.py was run from a copy (`tools/look.py`) with only that option replaced by
  the equivalent `-vsync passthrough`. Gate logic untouched.
- brand.mjs / fetch_logo.mjs / imagegen.py / voice.py were not used.

## What I would still improve
- Sound: a voice line per beat and one soft hit on the รับ press would carry the calm/decide contrast far better.
- Scene 3a is a centred line on a plain field; it would be stronger performed inside the product (e.g. the line
  becoming the to-do card's title).
- The hook's five cards are generic-looking at a glance; a closer, slower look at their real numbers would make the
  "many places" feel specific.
- Motion runs below the human band; a slower push in scene 2 could take more camera life.
- No vertical (1080x1350 / 1920) cut was made.
