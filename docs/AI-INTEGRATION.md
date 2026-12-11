# AI integration — API reference

Portracker receives research from Claude (scheduled tasks / routines in the cloud, or Claude Code
headless from cron on the same machine) and turns it into Action Inbox items and notebook pages.
Requirements: AI-01…05, 07, 08, 10…14, SET-01, NOTE-08/09, BR-08, BR-N3/N4, NFR-03/04 — plus the
proposed **AI-15** (daily asset research, AI follow-ups, level-by-level allocation review),
**AI-16** (MCP server for ad-hoc questions from Claude Code), **AI-18** (questions the owner leaves
for the AI on any AI screen) and **IDEA-01…09** (strategy lenses and the weekly stock-ideas scout,
see the last section) — none of them is in `requirements.md` yet.

```
Claude ──GET /api/ai/snapshot──▶ anonymised JSON
       ──research──▶ POST /api/ai/reports ──▶ ai_reports (raw + parsed)
                                            ├─ ai_recommendations ─▶ Action Inbox (source AI)
                                            ├─ note page "งานวิจัยจาก Claude / <YYYY-MM>" (NOTE-08)
                                            ├─ buy-plan AI_CHECK conditions (watchlist_signals, AI-14)
                                            ├─ dashboard "next 14 days": macro releases + earnings dates (upcoming_events, DASH-05)
                                            └─ notification "รายงานใหม่พร้อมแล้ว: N เรื่องควรพิจารณา"
       ──POST/GET /api/ai/notes…──▶ free research in the notebook (AI-11)
       ──GET /api/ai/research-queue──▶ what to look at this morning (AI-15)
                                    └─ POST DAILY_ASSET_RESEARCH ─▶ ai_asset_analyses (instrument card, /ai/assets)
                                                                 ├─ action changed ─▶ recommendation ─▶ Action Inbox
                                                                 └─ follow_ups ─▶ ai_follow_ups (checked on their due date)
       ──GET /api/ai/ideas-context──▶ styles, market regime, US economy, lens facts, exclude list (IDEA-08)
                                    └─ POST STOCK_IDEAS ─▶ stock_ideas (cards on /ideas) + ONE inbox card (IDEA-06)
       ──GET /api/ai/goal-context──▶ a goal, its funding, risk model, Monte Carlo, mix options (GOAL-10)
                                    └─ POST GOAL_PLAN_REVIEW ─▶ goal_reviews (goal page, re-simulated) + recommendations
       ──GET /api/ai/questions──▶ what the owner left for the AI, with the facts of the place it was asked from (AI-18)
                                    └─ question_answers in ANY report ─▶ ai_questions (answer shown where it was asked) + notification
Claude Code ──MCP POST /api/mcp──▶ the same services as tools (AI-16): ask about the portfolio, save notes on instrument pages
User accepts an AI item ─▶ PENDING_CONFIRM draft transactions ─▶ user confirms after trading (AI-05, BR-08)
```

The app never places orders.

## Authentication (SET-01, NFR-03, NFR-04)

Create a token at **Settings → API token** (`/settings/tokens`). The full token (`ptk_…`) is
shown once; only its SHA-256 is stored. Send it as a bearer token:

```
Authorization: Bearer ptk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

| Scope         | Allows                                                    |
|---------------|-----------------------------------------------------------|
| `ai:read`     | `GET /api/ai/snapshot`, `GET /api/ai/reports`, `GET /api/ai/prompt`, `GET /api/ai/research-queue`, `GET /api/ai/goal-context`, `GET /api/ai/questions`, `GET /api/ai/instrument` |
| `ai:write`    | `POST /api/ai/reports`, `POST /api/ai/runs`               |
| `notes:read`  | `GET /api/ai/notes/{id}`, `GET /api/ai/notes/search`      |
| `notes:write` | `POST /api/ai/notes`, `POST /api/ai/notes/{id}/append`    |

| Status | `code`                | Meaning                                         |
|--------|-----------------------|-------------------------------------------------|
| 401    | `UNAUTHENTICATED`     | header missing / token unknown                  |
| 401    | `TOKEN_REVOKED` / `TOKEN_EXPIRED` | token no longer valid               |
| 403    | `FORBIDDEN`           | token lacks the scope (`required` names it)     |
| 429    | `RATE_LIMITED`        | > 120 calls / minute per token (`Retry-After`)  |
| 413    | `PAYLOAD_TOO_LARGE`   | body > 3 MB                                     |
| 400    | `INVALID_JSON`        | body is not JSON                                |
| 422    | `INVALID_REPORT` / `VALIDATION` | schema error, message says what to fix |

Every call with a recognised token updates `lastUsedAt` and writes an `ai_audit_logs` row
(method, path, status, payload bytes — request size for writes, response size for reads, error
message). The last 20 calls are listed on the tokens page. Errors are JSON:
`{ "ok": false, "code": "…", "error": "ข้อความภาษาไทย" }`.

## `GET /api/ai/snapshot` (AI-01, `ai:read`)

Anonymised portfolio state. No user name, e-mail, account number or institution; user-written
labels and thesis texts are scrubbed of e-mails, digit runs of 6+ and the owner's name. Shape:
`AiSnapshot` in `src/domain/ai-report.ts`; `version` changes only on breaking changes.

```bash
curl -s -H "Authorization: Bearer $PORTRACKER_TOKEN" http://localhost:3210/api/ai/snapshot
```

```jsonc
{
  "version": 1,
  "as_of": "2026-12-06",
  "generated_at": "2026-12-06T00:05:00.000Z",
  "base_currency": "THB",
  "usd_thb": 34.12,
  "risk_level": 4,
  "totals": { "value_thb": 2450000, "cost_thb": 2010000, "unrealized_pct": 21.9, "ytd_pct": 8.4 },
  "portfolios": [{
    "ref": "us-stock-1",              // use as portfolio_ref (the "id" works too)
    "id": "5b0c…",
    "type": "US_STOCK", "label": "หุ้น US เติบโต", "currency": "USD",
    "value_thb": 1200000, "cost_thb": 950000, "weight_of_total_pct": 49, "unrealized_pct": 26.3,
    "drawdown_pct": -6.1, "ytd_pct": 12.2, "cash": 0, "price_as_of": "2026-12-05",
    "ips": { "objective": "…", "horizon_months": 240, "rebalance_band_pct": 5, "drawdown_limit_pct": 25,
             "max_holdings": 15, "monthly_dca_thb": 20000,
             "targets": [{ "label": "VOO", "symbol": "VOO", "target_pct": 30, "actual_pct": 33.4, "drift_pct": 3.4 }] },
    "drift": { "out_of_band": false, "max_abs_drift_pct": 3.4 },
    // GOAL-08: one portfolio can hold money for several goals. A goal owns a share (%), so its slice moves
    // with the market and with every deposit / withdrawal; unassigned_pct has no goal yet.
    "goals": [{ "goal_ref": "goal-1", "label": "เกษียณ", "share_pct": 70, "value_thb": 840000 },
              { "goal_ref": "goal-2", "label": "แต่งงาน", "share_pct": 30, "value_thb": 360000 }],
    "unassigned_pct": 0,
    // WATCH-03 monthly hygiene flags — facts only. The app does not pick what to merge or cut:
    // decide per holding (merge = two-leg REBALANCE with target.trades, cut = TRIM pct 100,
    // add = ADD, keep = HOLD with a reason). Same sector ≠ same business.
    "hygiene_flags": [
      { "type": "OVERLAP", "overlap_kind": "SECTOR", "symbols": ["TSM", "MSFT", "CRWD"], "reason": "กลุ่ม Technology มี 3 ตัว รวม 30.6% ของพอร์ต — …" },
      { "type": "TOO_SMALL", "overlap_kind": null, "symbols": ["DIS"], "reason": "DIS หนักแค่ 1.0% ของพอร์ต (เกณฑ์ 2.0%) — …" }
    ],
    "holdings": [{
      "symbol": "TSLA", "market": "US", "asset_class": "EQUITY", "currency": "USD", "sector": "Consumer Discretionary",
      "fund_type": null, "quantity": 24, "avg_cost": 231.5, "price": 410.65, "price_date": "2026-12-05",
      "weight_pct": 6.8, "value_thb": 336000, "unrealized_pct": 77.4, "drawdown_pct": -18.2, "health_score": 48,
      "thesis": { "role": "SPECULATIVE", "reason": "…", "target_price": 600, "exit_condition": "…", "next_review_date": "2026-10-22" }
    }]
  }],
  "tax": {
    "tax_year": 2026, "has_config": true, "marginal_rate_pct": 20, "total_room_thb": 95000,
    "rooms": [{ "fund_type": "RMF", "cap_thb": 500000, "bought_thb": 90000, "room_thb": 60000 }],
    "cutoff_date": "2026-12-26",
    "lots": [{ "symbol": "K-TNZ-ThaiESG", "fund_type": "THAIESG", "units": 9800.12, "value_thb": 121000,
               "acquired": "2024-12-18", "eligible_sell_date": "2029-12-18", "status": "LOCKED" }],
    "funds": [{ "symbol": "K-TNZ-ThaiESG", "fund_type": "THAIESG", "amc": "KAsset", "value_thb": 121000,
                "unrealized_pct": -9.8, "drawdown_pct": -14.2, "return_3m_pct": -4.1, "return_6m_pct": -7.9,
                "return_1y_pct": -9.6, "switch_signal": true,
                "switch_reasons": ["DRAWDOWN"],  // TAX-06 rule trigger only (DRAWDOWN / UNDERPERFORM) — no destination
                                                 // is picked: recommend SWITCH_FUND from/to/amount_thb yourself
                "peers": [{ "symbol": "B-TOP-THAIESG", "same_type": true, "return_3m_pct": 1.2, "return_6m_pct": 2.4, "return_1y_pct": 3.8 }] }]
  },
  "buckets": [{
    "ref": "bucket-1", "id": "9e1d…", "purpose": "TAX_FUND", "label": "ลดหย่อนปลายปี", "portfolio_ref": "sinking-fund-1",
    "target_thb": 216000, "balance_thb": 180000, "due_date": "2026-12-20", "months_left": 0,
    "monthly_contribution_thb": 18000, "projected_shortfall_thb": 18000, "safe_thb": 150000, "volatile_thb": 30000,
    "idle_cash_thb": 0, "volatile_pct": 16.7,
    "ladder": { "min_months": 0, "max_months": 3, "max_risky_pct": 0, "allowed": ["MONEY_MARKET", "DEPOSIT", "CASH"] },
    "glide_down": "CRITICAL"
  }],
  "goals": [{ "ref": "goal-1", "label": "เกษียณ", "category": "RETIREMENT", "target_thb": 20000000, "target_date": "2050-01-01",
              "current_thb": 2100000, "progress_pct": 10.5, "verdict": "ON_TRACK", "required_monthly_thb": 25000,
              // GOAL-08: where the goal's money is — its share of each portfolio (the rest of that portfolio may
              // belong to other goals) and its sinking-fund buckets (whole). current_thb is the sum.
              "funding": [{ "kind": "PORTFOLIO", "label": "หุ้น US เติบโต", "portfolio_ref": "us-stock-1", "share_pct": 70, "value_thb": 840000 },
                          { "kind": "PORTFOLIO", "label": "กองทุนลดหย่อนภาษี", "portfolio_ref": "tax-fund-1", "share_pct": 100, "value_thb": 1260000 }],
              "monthly_contribution_thb": 36000, "monthly_now_thb": 36000, "expected_return_pct": 5,
              "contribution_growth_pct": 3, "projected_thb": 21400000, "shortfall_date": null,
              // GOAL-07: what the owner plans ahead — the projection above already follows these month by month.
              // Amounts are signed (+ into the goal, − out); instalments_left null = from then on.
              "planned_events": [
                { "label": "ซื้อรถ", "kind": "PURCHASE", "date": "2028-12-09", "lump_sum_thb": -250000,
                  "monthly_thb": -12000, "monthly_from": "2029-01-09", "instalments_left": 60, "status": "UPCOMING" },
                { "label": "หนี้บ้านหมด", "kind": "DEBT_END", "date": "2030-12-09", "lump_sum_thb": 0,
                  "monthly_thb": 40000, "monthly_from": "2030-12-09", "instalments_left": null, "status": "UPCOMING" }] }],
  "open_actions": [{ "kind": "REBALANCE", "severity": "NORMAL", "title": "…", "source": "RULE" }],
  "recent_reports": [{ "report_id": "2026-W48-weekly", "type": "WEEKLY_PORTFOLIO_REVIEW", "received": "2026-11-29" }],
  "watchlist": [{                      // AI-14 buy plans (WATCH-10)
    "symbol": "AMD", "market": "US", "name": "Advanced Micro Devices", "status": "WATCHING", "match": "ALL",
    "planned_amount_thb": 30000, "last_price": 138.2, "price_date": "2026-12-05", "reason": "…",
    "conditions": [
      { "id": "c1", "type": "PRICE_BELOW", "text": "ราคาต่ำกว่า 130 USD", "state": "NOT_MET", "current_value": "138.2" },
      { "id": "c2", "type": "AI_CHECK", "text": "P/E ต่ำกว่า 25", "state": "UNKNOWN", "current_value": null }
    ]
  }],
  "us_macro": {                        // MKT-08 (proposed): US economy from FRED — facts; null before the first refresh
    "source": "FRED", "as_of": "2026-12-08",
    "indicators": [
      { "key": "YIELD_10Y", "series_id": "DGS10", "text": "ผลตอบแทนพันธบัตรรัฐบาลสหรัฐฯ อายุ 10 ปี (%)",
        "value": 5.01, "as_of": "2026-12-08", "change_1m": 0.15, "change_1y": 0.84 },
      { "key": "CURVE_10Y2Y", "series_id": "T10Y2Y", "value": 0.14, "inverted": false, "…": "…" },
      { "key": "UNEMPLOYMENT", "series_id": "UNRATE", "value": 4.0, "sahm": { "value": -0.03, "triggered": false }, "…": "…" }
    ]                                  // also FED_FUNDS (DFF), INFLATION (CPI year on year), HY_SPREAD (BAMLH0A0HYM2)
  },
  "notes": []                          // names of module sections that were unavailable
}
```

Sections whose module is unavailable are empty/null and named in `notes`. `us_macro` values are
percentages (or percentage points for the curve and changes); monthly series (inflation,
unemployment) lag a month or so — read `as_of` per indicator.

## `POST /api/ai/reports` (AI-02/03/12/14, `ai:write`)

Body = the §11 report JSON. Required: `report_id`, `type`, `summary` (array of strings, or one
string split on new lines). Enum values are case-insensitive; numbers may be numeric strings.

| Field | Type | Notes |
|---|---|---|
| `report_id` | string ≤ 200 | idempotency key per user, e.g. `2026-W49-weekly` |
| `type` | `WEEKLY_PORTFOLIO_REVIEW` · `MONTHLY_STRATEGY_REVIEW` · `TAX_FUND_SWITCH_REVIEW` · `SINKING_FUND_PLAN` · `EARNINGS_DIGEST` · `AD_HOC` · `DAILY_ASSET_RESEARCH` (AI-15) · `STOCK_IDEAS` (IDEA-06) · `GOAL_PLAN_REVIEW` (GOAL-10) · `QUESTION_ANSWERS` (AI-18) | AI-03 |
| `period` | `{ start?, end? }` `YYYY-MM-DD` | |
| `generated_at` | ISO timestamp | |
| `summary` | string[] (1–20) | first 3 lines are shown in lists |
| `market_context` | string | |
| `body_markdown` | Markdown ≤ 500 kB | AI-12: rendered on the report page and in the note |
| `portfolio_findings[]` | `{ portfolio_ref?, status?: GREEN\|YELLOW\|RED, finding, metrics? }` | `portfolio_ref` = snapshot `ref` or `id` |
| `holding_findings[]` | `{ symbol, market?, signal?, finding, sources?[] }` | |
| `recommendations[]` | see below | each → one inbox item |
| `watchlist_signals[]` | `{ symbol, market?, condition_id?, met: true\|false\|null, value?, note?, sources?[] }` | AI-14: verdicts on AI_CHECK conditions of buy plans; `null` = not enough data |
| `upcoming_events[]` | `{ kind: MACRO\|EARNINGS, date, time?: "HH:mm" (Bangkok), title?, symbol?, market?, country?, importance?: HIGH\|MEDIUM\|LOW, note?, sources?[] }` | DASH-05: market calendar; `title` or `symbol` required. See below |
| `asset_analyses[]` | see AI-15 below | per-instrument research (any report type; `DAILY_ASSET_RESEARCH` is made for it) |
| `follow_ups[]` / `follow_up_results[]` | see AI-15 below | tasks for a future run / answers to the due ones |
| `allocation_review` | see AI-15 below | level-by-level concentration review + rotation plan (weekly / monthly) |
| `question_answers[]` | see AI-18 below | answers to the questions the owner left for the AI (any report type) |
| `disclaimer` | string | |

Unknown extra fields are kept in the stored raw payload.

**Text fields.** The owner reads on a phone, so the prompts (`WRITING_RULES` in
`src/modules/ai/prompts.ts`) ask for long text — `rationale`, `risks`, `thesis_check`, `finding`,
`market_context`, `reason` — as plain text with one short point per line: `"- สรุป: …\n- เหตุผล: …"`,
at most 5 points, conclusion first, no Markdown. The app (`<ReadableText>` → `readableBlocks` in
`src/domain/ai-text.ts`) shows lines starting with `- ` / `•` / `1)` as a list and puts the lead
before `": "` in bold; an older one-line `1) … 2) … 3) …` is split into a numbered list too. Short
fields (`headline`, each `summary` line, `news[].summary`, `*_evidence`, `risks[].text`, `note`)
stay one sentence. Markdown belongs in `body_markdown` only.

**Recommendation**

| Field | Notes |
|---|---|
| `kind` | `SWITCH_FUND` · `REBALANCE` · `TRIM` · `ADD` · `HOLD` · `REVIEW_THESIS` · `MOVE_BUCKET_TO_SAFE` |
| `severity` | `INFO` · `NORMAL` · `CRITICAL` (also `LOW`/`MEDIUM`/`HIGH`); default `NORMAL`, `HOLD` → `INFO` |
| `target` | `from`, `to` (SWITCH_FUND), `symbol`, `market`, `amount_thb`, `units`, `pct` (TRIM: % of position), `portfolio_ref`, `bucket_ref` (snapshot `ref` / `id`), `trades[]` (`{ symbol, side: BUY\|SELL, amount_thb?, units? }`, REBALANCE) |
| `rationale`, `risks` | shown in the inbox and the note |
| `confidence` | 0–1 (0–100 accepted) |
| `sources[]` | only `http(s)` links are kept |

**Responses**

```jsonc
// 201 Created — first time this report_id is seen
{ "ok": true, "status": "created", "id": "f22c…", "report_id": "2026-W49-weekly",
  "recommendations": 4, "action_items": 4, "note_page_id": "8a1b…", "url": "/ai/f22c…",
  "watchlist_signals": { "applied": 1, "ignored": [] } }
// 200 OK — same report_id again: nothing is created (BR-N4)
{ "ok": true, "status": "duplicate", "id": "f22c…", … , "watchlist_signals": { "applied": 0, "ignored": [] } }
// 422 — missing / invalid fields
{ "ok": false, "code": "INVALID_REPORT", "error": "ขาดข้อมูลที่จำเป็น: report_id, type",
  "missing": ["report_id", "type"], "issues": [{ "path": "report_id", "message": "…" }] }
```

What happens on 201:

1. `ai_reports` stores the body exactly as received (`payload`, BR-N3) plus parsed columns.
2. Each recommendation → `ai_recommendations` (instrument resolved by symbol, `price_at_rec` =
   latest price for the AI-06 track record) and an Action Inbox item: source `AI`, kind
   `SWITCH_FUND` (TAX-06, with the same-fund-type check and switching cautions) or
   `AI_RECOMMENDATION`, dedupe key `ai:rec:<recommendationId>`, `ref.href = /ai/<id>#rec-N`,
   payload with target / rationale / risks / confidence / sources.
3. A note page of type `AI_RESEARCH` under **งานวิจัยจาก Claude / YYYY-MM** (summary, findings,
   recommendations, full analysis, sources, a "บันทึกของฉัน" section) linked to the report, the
   instruments and the portfolios it mentions. The user may edit it; the raw JSON stays in the report.
4. `watchlist_signals` are handed to the WATCH module (`applyAiWatchlistSignals`), which updates the
   matching AI_CHECK conditions and re-evaluates the plans; unknown symbols / ids come back in `ignored`.
5. A notification "รายงานใหม่พร้อมแล้ว: N เรื่องควรพิจารณา" (N = recommendations other than HOLD).
6. `upcoming_events` stay in the raw payload. The dashboard's "next 14 days" card reads them from the
   **latest report that has a non-empty list**, so a newer report replaces the older list as a whole.
   Events dated in the next 14 days are shown and `LOW` ones are skipped. An `EARNINGS` row links to the
   instrument page when the symbol is known, and every other row links to the report. The note page gets
   a section "เหตุการณ์ที่ต้องจับตา".

```bash
curl -s -X POST http://localhost:3210/api/ai/reports \
  -H "Authorization: Bearer $PORTRACKER_TOKEN" -H "Content-Type: application/json" \
  -d '{"report_id":"2026-W49-weekly","type":"WEEKLY_PORTFOLIO_REVIEW","summary":["…","…","…"],
       "recommendations":[{"kind":"SWITCH_FUND","target":{"from":"K-TNZ-ThaiESG","to":"B-TOP-THAIESG","amount_thb":40000},
       "rationale":"…","risks":"…","confidence":0.7,"sources":["https://…"]}],
       "watchlist_signals":[{"symbol":"AMD","condition_id":"c2","met":false,"value":"P/E 31.8","note":"…","sources":["https://…"]}]}'
```

## AI-15 (proposed) — daily asset research, follow-ups, allocation review

Every morning Claude Code (local cron, `scripts/claude-research.sh DAILY_ASSET_RESEARCH`, 06:30)
looks at every held stock / ETF / Thai fund and every active buy plan, summarises the news, gives an
action, and once a week per instrument runs a full **top-down** analysis: industry cycle stage,
money flowing in or out, leader / laggard vs peers, cheap / expensive vs peers (funds: what they
invest in, peer rank in the AIMC category, fees, drawdown, AUM trend). The user edits the analysis
frameworks (stock / ETF / fund / portfolio) and per-instrument instructions in the app.

### `GET /api/ai/research-queue` (`ai:read`)

```jsonc
{
  "ok": true, "version": 1, "as_of": "2026-12-08", "enabled": true,
  "settings": { "full_refresh_days": 7, "max_full_per_run": 5, "include_watchlist": true },
  "frameworks": { "STOCK": "…", "ETF": "…", "FUND": "…", "PORTFOLIO": "…" },   // user-edited or default
  "items": [{
    "symbol": "NVDA", "market": "US", "name": "NVIDIA", "kind": "STOCK",      // STOCK | ETF | FUND
    "source": "HOLDING", "portfolio_refs": ["us-stock-1"], "weight_of_total_pct": 5.1,
    "depth": "FULL",                                                          // NEWS | FULL
    "last_full_date": "2026-11-30", "last_action": "HOLD", "last_headline": "…",
    "instructions": "เทียบกับ AMD และ AVGO เสมอ",                              // per-instrument, from the user
    "follow_ups_due": [{ "id": "…", "due_date": "2026-12-08", "task": "เช็คงบ Q3", "check_depth": "FULL" }],
    "next_earnings": { "date": "2027-02-24", "eps_estimated": 2.87 },        // MKT-05, from FMP; null = unknown
    "last_earnings": { "date": "2026-11-17", "eps_actual": 2.95, "eps_estimated": 2.81 }
  }],
  "general_follow_ups_due": [{ "id": "…", "due_date": "…", "task": "ผลประชุม FOMC", "reason": null }],
  "open_follow_ups": [{ "id": "…", "key": "fomc-2026-12", "symbol": null, "due_date": "…", "task": "…" }]
}
```

`next_earnings` / `last_earnings` come from Financial Modeling Prep for US stocks its plan covers
(null otherwise — find the date in research as before). Use the date for WATCH-06-style checks: a
FULL look the day after results, a follow-up before them.

Depth is decided by the app: due follow-ups with `check_depth: FULL` always, then never-analysed
instruments, then the oldest FULL older than `full_refresh_days` (larger weight first) — at most
`max_full_per_run` per run; everything else is NEWS. Claude may raise a NEWS item to FULL on big
news. Cash-like holdings (money market, deposits, cash) are not researched.

### `asset_analyses[]`

| Field | Notes |
|---|---|
| `symbol`, `market` | as in the queue; unknown symbols come back in `assets.ignored` |
| `kind`, `depth` | `STOCK`/`ETF`/`FUND`, `NEWS`/`FULL` |
| `action` **required** | `BUY ADD HOLD TRIM SELL SWITCH WATCH AVOID` (aliases: REDUCE→TRIM, ACCUMULATE→ADD, …) |
| `headline` **required** | one Thai line: what happened, what to do |
| `conviction` | 1–5 |
| `pct` / `amount_thb` / `switch_to` | TRIM % of the position · ADD / BUY amount · SWITCH destination fund (same tax type) |
| `news[]` | `{ date, title, summary, impact: POS|NEG|NEUTRAL, url }` |
| `top_down` | `{ industry, stage: EMERGING|GROWTH|MATURE|DECLINE, flow: INFLOW|NEUTRAL|OUTFLOW, position: LEADER|CHALLENGER|LAGGARD, valuation_vs_peers: CHEAP|FAIR|EXPENSIVE, *_evidence, metrics{}, peers[], fair_value, upside_pct }` |
| `fund` | `{ category, underlying, master_fund, peer_rank, fee_pct, return_1y_pct, return_3y_pct, volatility_pct, max_drawdown_pct, sharpe, aum_trend, peers[] }` |
| `composition` | ETF / fund look-through: `{ top_holdings[{symbol,weight_pct}], sectors[{key,weight_pct}], countries[], currencies[] }` |
| `risks[]`, `risk_level`, `thesis_check`, `rationale`, `sources[]` | |

Descriptive labels Claude spells differently are dropped instead of failing the report; only
`symbol`, `action` and `headline` are strict. One row per instrument per day
(`ai_asset_analyses`, a same-day re-run updates it). When the action **changes into something to
do** (BUY / ADD / TRIM / SELL / SWITCH, compared with the latest earlier day) a recommendation is
created through the normal path (Action Inbox item linking to the instrument page, drafts on
accept); repeating the same advice the next day creates nothing. `DAILY_ASSET_RESEARCH` creates no
note page and notifies only when an action changed (`AI ไล่ดูวันนี้: N ตัวเปลี่ยนคำแนะนำ`).
Response: `assets: { stored, changed, ignored[] }`.

### `follow_ups[]` / `follow_up_results[]` (any report type)

```jsonc
"follow_ups": [{ "key": "nvda-2027q1-earnings", "symbol": "NVDA", "due_date": "2027-02-26",
                 "task": "เช็คงบ: รายได้ data center ยังโต > 50% ไหม", "reason": "…", "check_depth": "FULL" }],
"follow_up_results": [{ "id": "<id or key>", "status": "DONE | RESCHEDULE | CANCEL", "result": "…", "new_due_date": "…" }]
```

`key` makes creation idempotent (an open one is refreshed, a closed one is never reopened); past
dates and unknown symbols are ignored; at most 10 open per instrument (and 10 general). Open
follow-ups overdue by 14 days without an answer expire (daily AI rules). The user can add / cancel
follow-ups on the instrument page and on `/ai/assets`; the next 14 days show on the dashboard.
Response: `follow_ups: { created, resolved, ignored[] }`.

### `allocation_review` (weekly / monthly)

The snapshot carries `exposures` computed by the app — all portfolios together and each portfolio,
by asset class / sector / country / currency / company, ETFs and funds looked through with the
latest `composition`, and `flags` over the user's thresholds (`maxSingleNamePct` 15,
`maxSectorPct` 35, `maxCountryPct` 70, `maxCurrencyPct` 70 for one foreign currency — Settings →
thresholds) — and `allocation_framework` (the user's PORTFOLIO framework).

```jsonc
"allocation_review": {
  "levels": [{ "level": "TOTAL | PORTFOLIO", "portfolio_ref": "us-stock-1", "verdict": "GREEN | YELLOW | RED",
               "headline": "…", "concentrations": [{ "dimension": "SECTOR", "key": "Technology", "weight_pct": 31, "verdict": "OK | WATCH | TOO_HIGH", "comment": "…" }],
               "risks": [{ "type": "CONCENTRATION", "level": "HIGH", "text": "…" }],
               "scenarios": [{ "name": "หุ้นเทคร่วง 30%", "impact_pct": -12.5, "note": "…" }] }],
  "rotation_plan": [{ "from": { "symbol": "TSLA", "portfolio_ref": "us-stock-1" }, "to": { "symbol": "VOO", "category": "ETF ทั้งตลาด US" },
                      "amount_thb": 90000, "pct": null, "reason": "…", "risks": "…",
                      "priority": "NOW | PREPARE", "trigger": "(PREPARE) ถ้า …", "due_date": "…", "confidence": 0.6 }]
}
```

`NOW` rows become recommendations (two-leg REBALANCE; between tax funds of the same type a
SWITCH_FUND; without a destination symbol a TRIM). `PREPARE` rows become follow-ups
(`key = rotation:<from>:<to>`, due in 7 days unless `due_date`) that the daily run checks until the
trigger happens. The block stays in the raw payload; `/ai/portfolio` reads the latest report that
has one. Independently of Claude, the WATCH rules raise a **CONCENTRATION** inbox item
(`concentration:<dimension>:<key>`) for every total-level flag and expire it when the weight is
back under the line.

### Pages

- `/ai/assets` — table (phones: cards) of every researched instrument: advice (+ changed badge),
  latest headline, industry stage, flows, leader / laggard, valuation vs peers, risk; follow-ups.
- `/instruments/<id>` — card "AI วิเคราะห์ล่าสุด": advice, news, top-down tiles, peers, risks,
  30-day advice history, follow-ups, "คำสั่งเฉพาะตัวนี้" (per-instrument instructions).
- `/ai/portfolio[?pf=<id>]` — level by level: exposure bars with the threshold line, look-through
  table, the AI's view and scenarios, rotation plan with the status of each row.
- `/ai/prompts#research-settings` — edit the four frameworks, full-refresh cadence, max FULL per
  run, include buy plans. Claude reads the frameworks at run time, so no prompt re-copy is needed.

## AI-16 (proposed) — MCP server: ad-hoc questions from Claude

`POST /api/mcp` is a remote MCP server (Streamable HTTP, stateless, plain JSON answers; protocol
versions 2025-11-25 / 2025-06-18 / 2025-03-26). Use it to ask Claude anything about the portfolio
and have it write the answer back into the app, without a scheduled prompt.

```bash
# once, on the machine with Claude Code (token from Settings → API token, all 4 scopes)
claude mcp add --scope user --transport http portracker http://localhost:3210/api/mcp \
  --header "Authorization: Bearer ptk_…"
# production: http://127.0.0.1:3102/api/mcp (or the tunnel's https URL)
```

Then ask, e.g. *"ดูพอร์ตแล้วบอกว่า NVDA หนักเกินไปไหม แล้วจดสรุปไว้ที่หน้า NVDA"*.

| Tool | Scope | What it does |
|---|---|---|
| `get_portfolio_snapshot` | `ai:read` | the AI-01 snapshot; `sections` / `portfolio` (ref or id) keep it small |
| `get_instrument` | `ai:read` | one instrument by `symbol` (+ `market`): facts, price, position per portfolio, trades, dividends, buy plan, latest AI analysis + 30-day history + follow-ups, linked notes (with `notes:read`) |
| `list_ai_reports` | `ai:read` | recent reports |
| `search_notes` | `notes:read` | words in title / body; `symbol` → only notes linked to that instrument |
| `read_note` | `notes:read` | a page as Markdown |
| `create_note` | `notes:write` | new page; every instrument in `symbols` shows it in its "โน้ตที่เกี่ยวข้อง" card; default folder **งานวิจัยจาก Claude** |
| `append_to_note` | `notes:write` | add Markdown to the end of a page |
| `submit_report` | `ai:write` | the `POST /api/ai/reports` JSON (use `type: AD_HOC`): recommendations → inbox, `asset_analyses` → the instrument's AI card |
| `get_open_questions` | `ai:read` | AI-18: the questions the owner left in the app, with scope, thread, context and read_more |
| `answer_questions` | `ai:write` | AI-18: `{ answers: [{ id, answer, detail_markdown?, sources? }] }` → shown where each was asked + notification |

- Same token, rate limit and audit log as the REST API; the audit path names the call
  (`/api/mcp tools/call create_note`). Any active token connects; `tools/list` only shows the
  tools its scopes allow, and calling another one returns a tool error naming the missing scope.
- Tool failures (unknown symbol, validation) come back as `isError` results with a Thai message, so
  Claude can correct the call. `GET` / `DELETE` → 405 (no server stream, no sessions). A request
  with an `Origin` header of another host is refused (403).
- The `initialize` answer carries instructions for Claude (write in Thai for a non-expert, link
  symbols, send actions through `submit_report`, the app never trades).
- Claude Desktop: `npx mcp-remote <url> --header "Authorization: Bearer ptk_…"` as a stdio server.
  claude.ai web connectors need OAuth, which the app does not offer.

## AI-18 (proposed) — "ถาม AI เรื่องนี้": questions the owner leaves for the AI

On every screen with AI output there is a card **ถาม AI เรื่องนี้**: the owner writes a question, an
opinion or a request and sends it; a later Claude run reads it and the reply appears in the same place
(plus a notification). The card is a mailbox, not a chat: each subject is one row under the composer
(new reply / waiting / answered, with a one-line preview of the reply), opened to read the question,
the reply and the follow-ups, which stay in the same thread. A reply counts as read once its row is
open and in view. An answer can be kept as a note, and the tab **งานวิจัย AI → คำถามของฉัน**
(`/ai/questions`) is the whole mailbox (all / unread / waiting / answered) and takes general questions.

| Scope | Asked from | `context` sent with the question | `read_more` |
|---|---|---|---|
| `INSTRUMENT` | instrument page | instrument facts, positions (with thesis), buy plan, latest / last FULL AI analysis, per-instrument instruction | `/api/ai/instrument?symbol=&market=`, snapshot |
| `ALLOCATION` | `/ai/portfolio` (all portfolios) | totals, portfolio list, thresholds, total-level flags and top slices | snapshot |
| `PORTFOLIO` | `/ai/portfolio?pf=` | that portfolio as in the snapshot, its exposure flags | snapshot |
| `GOAL` | goal page | the goal as in the snapshot + the tax position (rate, room, cut-off) | `/api/ai/goal-context?goal=`, snapshot |
| `TAX` | tax planner | `snapshot.tax` without the lots (their count instead) | snapshot |
| `BUCKET` | sinking-fund bucket page | the bucket as in the snapshot | snapshot |
| `IDEAS` | `/ideas` | — | `/api/ai/ideas-context`, snapshot |
| `REPORT` | one AI report | summary, market context, recommendations, 4 kB of the body | snapshot |
| `ACTION` | an AI item in the inbox | the item: kind, title, body, target, rationale, risks, trades | instrument (when it has one), snapshot |
| `GENERAL` | `/ai/questions` | risk level, totals, portfolio list | snapshot |

### Using the AI efficiently

- **Nothing waiting, no run.** The on-demand runner polls `GET /api/ai/research-queue?pending=1`
  (no Claude involved); `pending` now also counts urgent questions and `next` is
  `QUESTION_ANSWERS` when only questions wait.
- **One run answers everything that is open** (at most 8, urgent first, oldest first; `remaining`
  says how many are left) — and *every* prompt (daily, weekly, monthly, tax, sinking fund, ideas,
  goal review, the on-demand ones) reads the questions and answers them on the way. A question the
  owner marks **ไม่รีบ** (`NEXT_RUN`) therefore never costs a run of its own; **ตอบเลย** (`NOW`) wakes
  the runner.
- **The facts ride along.** Each question carries the `context` of its place, so the answers-only
  run does not start by reading the whole portfolio; `read_more` is fetched only when needed and the
  web only when the question needs something from outside the app.
- **No loops.** `GET /api/ai/questions` counts how often a question was handed out; an urgent one
  handed out twice without an answer stops waking the runner (it still rides along with later runs)
  and every open question expires after 14 days (daily AI rules). At most 20 wait at once.
- **Short first.** `answer` is at most ~6 short points with the direct answer first;
  `detail_markdown` (a table, a calculation) only when it is needed.

### `GET /api/ai/questions` (`ai:read`)

```jsonc
{
  "ok": true, "version": 1, "as_of": "2026-12-09", "remaining": 0,
  "questions": [{
    "id": "8f0c…",                                 // → question_answers[].id
    "asked_at": "2026-12-09T07:12:00.000Z", "urgency": "NOW",   // NOW | NEXT_RUN
    "scope": { "type": "GOAL", "about": "เป้าหมาย \"เกษียณ\"", "goal_id": "1a2b…", "goal_ref": "goal-1" },
    "question": "ควรลงทุนหุ้นรายตัวหรือซื้อกองทุนดี เมื่อเทียบข้อจำกัดด้านภาษีเงินได้",
    "thread": [{ "question": "…", "answer": "…", "answered_at": "…" }],   // earlier turns, oldest first (≤ 4)
    "context": { "risk_level": 4, "goal": { /* as in the snapshot */ }, "tax": { "marginal_rate_pct": 20, "total_room_thb": 95000, "rooms": [], "cutoff_date": "2026-12-26" } },
    "read_more": ["/api/ai/goal-context?goal=1a2b…", "/api/ai/snapshot"]
  }]
}
```

Question and thread texts are scrubbed like the snapshot (e-mails, digit runs of 6+, the owner's
name). A scope whose record was deleted says so in `about` and has no context.

### `question_answers[]` (any report type)

```jsonc
"question_answers": [{
  "id": "<id from GET /api/ai/questions>",        // `question_id` is accepted too
  "answer": "- สรุป: …\n- เหตุผล: …\n- ตัวเลข: …",     // plain text, "- " points, the direct answer first (a string[] is joined)
  "detail_markdown": "| ทางเลือก | ภาษี | … |",     // optional
  "sources": ["https://…"]
}]
```

Each answer closes its question (`ANSWERED`), is shown in its thread and announced with a
notification that links to the place it was asked from (`…#ask-ai`; more than three answers in one
report become one notification linking to `/ai/questions`). An unknown id, or a question already
closed, comes back in `questions.ignored` — never an error. Response: `questions: { answered, ignored[] }`.
If the answer leads to something to do, the report also carries it in `recommendations` (inbox).

A report of type **`QUESTION_ANSWERS`** (`GET /api/ai/prompt?type=QUESTION_ANSWERS`, report id
`<date>-answers-<HHmm>`) is the answers-only run: no note page (the owner keeps an answer with
**เก็บเป็นโน้ต** → a page in *งานวิจัยจาก Claude / ถาม-ตอบกับ AI* linked to the instrument / portfolio /
goal / bucket / report), and the "รายงานใหม่" notification only when it also has something to decide.
Its page lists the questions it answered.

### `GET /api/ai/instrument?symbol=NVDA&market=US` (`ai:read`)

The answer of the MCP tool `get_instrument` over REST, for runs that only have curl. `market` only
when the symbol exists in several; unknown symbol → 404 with near matches.

### Other ways in

- **MCP:** `get_open_questions` (`ai:read`) and `answer_questions` (`ai:write`, `{ answers: [...] }`,
  stored without a report) — in Claude Code: *"ตอบคำถามที่ฝากไว้ในแอป"*. `submit_report` accepts
  `question_answers` too.
- **Cloud routines:** paste the "ตอบคำถามที่ฝากไว้" prompt from `/ai/prompts` into a routine that runs
  every hour or two; prompts copied before AI-18 keep working but do not answer questions until they
  are copied again.
- The question typed in the **ขอให้ AI วิเคราะห์** dialog of an instrument is stored as a question of
  that instrument (answered in its thread) next to the re-analysis request.

## `GET /api/ai/reports?limit=10` (`ai:read`)

Recent reports (`report_id`, `type`, `period`, `received_at`, `summary`, `recommendations`) — lets a
task check what it already sent.

## `GET /api/ai/prompt?type=…&app_url=…&token=…` (`ai:read`)

The Prompt Library prompt (AI-07) of one report type, used by `scripts/claude-research.sh`. `token`
defaults to the literal `$PORTRACKER_TOKEN` so the token never appears in the prompt.

## Notes API (AI-11 / NOTE-09)

| Call | Scope | Body / query | Response |
|---|---|---|---|
| `POST /api/ai/notes` | `notes:write` | `{ title, markdown?, type?, parent_id?, icon?, links?: [{entity_type, entity_id}], symbols?: string[], tags?: string[] }` | 201 `{ ok, id, url }` |
| `POST /api/ai/notes/{id}/append` | `notes:write` | `{ markdown }` | `{ ok, id, version }` |
| `GET /api/ai/notes/{id}` | `notes:read` | — | `{ ok, id, title, type, parent_id, updated_at, version, links, markdown, url }` |
| `GET /api/ai/notes/search?q=&type=&limit=` | `notes:read` | — | `{ ok, results: [{ id, title, type, excerpt, updated_at, url }] }` |

`type` ∈ `GENERAL IDEA THESIS RESEARCH JOURNAL REVIEW AI_RESEARCH` (default `RESEARCH`);
`entity_type` ∈ `INSTRUMENT PORTFOLIO GOAL BUCKET AI_REPORT`; `symbols` are linked as instruments.
Without `parent_id` the page goes into the **งานวิจัยจาก Claude** folder.

```bash
curl -s -X POST http://localhost:3210/api/ai/notes -H "Authorization: Bearer $PORTRACKER_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"เจาะลึก TSLA","markdown":"## มุมมอง\n\n- …","symbols":["TSLA"]}'
```

## Accepting a recommendation (AI-05, BR-08)

In the inbox, **รับ** on an AI item calls `onAcceptAiAction` (`src/server/ai/accept.ts`) before the
decision is stored. It drafts `PENDING_CONFIRM` transactions (`source = AI_DRAFT`,
`action_item_id` set) through the ledger write service; positions do not change until the user
confirms them after trading at the broker / AMC.

| Kind | Drafts |
|---|---|
| `SWITCH_FUND` | linked `SWITCH_OUT` + `SWITCH_IN` (same `link_group_id`); units = `amount_thb` ÷ latest NAV (capped at the units held; whole position when no amount); units in = value out ÷ NAV of the target fund |
| `TRIM` | one `SELL` (`units`, or `pct` of the position, or `amount_thb`) |
| `ADD` | one `BUY` (`units` or `amount_thb`) in the portfolio holding it / `portfolio_ref` / the matching portfolio type |
| `REBALANCE` | `target.trades`, else the instrument legs of the IPS drift plan of the portfolio |
| `MOVE_BUCKET_TO_SAFE` | `SELL` of the bucket's volatile holdings, largest first, up to `amount_thb` (all when absent) |
| `HOLD`, `REVIEW_THESIS` | none |

When a draft cannot be computed (unknown fund, no price, not held) the item is accepted without
drafts. Accepting twice never creates duplicate drafts.

## Expected schedule and AI_STALE (AI-07 / AI-10)

`/ai/prompts` stores the expected cadence per report type in `user_settings.ai_schedule`
(defaults: weekly 7 days, monthly 31, tax 31 — weekly in Oct–Dec; others off). While the user has
an active token, the daily rules raise **AI_STALE** (`ai:stale:<type>:<last date|none>`) when a
report is more than its period + 2 days late; it expires once a report arrives.

## Running Claude

**A. Claude scheduled task / routine (cloud).** Paste the prompt from `/ai/prompts` and set the
recommended schedule (weekly Saturday 07:00; monthly on the 1st; tax monthly and weekly Oct–Dec).
The cloud cannot reach `localhost`: expose the app over HTTPS (Cloudflare Tunnel, Tailscale Funnel)
and use that URL as the app URL.

**B. Local cron (AI-13).** `scripts/claude-research.sh <TYPE>` checks the token, fetches the prompt
from `/api/ai/prompt`, and runs `claude -p` with only `curl`, web search and web fetch allowed:

```bash
export PORTRACKER_TOKEN=ptk_…            # ai:read + ai:write
export PORTRACKER_URL=http://localhost:3210
scripts/claude-research.sh WEEKLY_PORTFOLIO_REVIEW
scripts/claude-research.sh DAILY_ASSET_RESEARCH      # AI-15, every morning (30 6 * * *)
scripts/claude-research.sh STOCK_IDEAS               # IDEA-06, weekly scout (0 8 * * 6)
scripts/claude-research.sh QUESTION_ANSWERS          # AI-18, only the questions left for the AI
```

See the header of the script for crontab lines.

## Run status and "ask AI now" (AI-10, AI-17 proposed)

The app runs no AI itself, so two small contracts keep the user informed:

- **Runs report back.** `scripts/claude-research.sh` posts to `POST /api/ai/runs` (scope `ai:write`):
  `{"status":"STARTED","type":"<report type | ON_DEMAND>"}` → `201 {run_id}`, then
  `{"status":"OK" | "FAILED","run_id":"…","message":"…"}`. Runs are kept in `job_runs` as `ai:<TYPE>`.
  The AI pages show the stage (no token → waiting for the first call → waiting for the first report →
  connected, or *last run failed* with the reason), and a failed run raises the inbox item
  `ai:run-failed:<type>:<date>` until a later run of that type succeeds. A run that exits cleanly but
  delivers no new report counts as failed.
- **"ขอให้ AI วิเคราะห์".** The button stores a follow-up made by the user that is due today, with key
  `now:<instrumentId>:<date>` (free questions: `now:q:…`), depth FULL — no new table. Such an instrument
  joins the research queue even when it is neither held nor followed (`source: "REQUEST"`,
  `requested: true`).
  - `GET /api/ai/research-queue?pending=1` → `{pending, symbols}` — cheap, for polling.
  - `GET /api/ai/research-queue?only=requested` → the queue cut down to those requests.
  - `GET /api/ai/prompt?type=DAILY_ASSET_RESEARCH&only=requested` → the daily prompt for that queue
    (its own `report_id`, so it never collides with the morning run).
  - `scripts/claude-research.sh ON_DEMAND` (cron every 10 minutes) checks `pending` first and exits
    without starting Claude when nothing waits; one run at a time (`flock`). Order: a goal review
    request, then instrument requests, then — when only urgent questions wait (AI-18) — a
    `QUESTION_ANSWERS` run.
  - The request closes when a report answers it in `follow_up_results` (status `DONE`); the user gets a
    notification that links to the instrument page.

## IDEA-01…09 (proposed) — strategy lenses and the weekly stock-ideas scout

Background and sources: `docs/research/stock-selection.md`. The principle is the same as for hygiene
flags: **the app states facts, Claude proposes, the owner decides.**

- **Lenses (IDEA-01).** `@/domain/lenses` looks at one stock or ETF as nine schools of stock
  selection would — `MOMENTUM`, `GROWTH`, `GARP` (Lynch's dividend-adjusted PEG), `VALUE`, `QUALITY`
  (profitability, steadiness, cash conversion, debt, dilution), `FSCORE` (Piotroski's nine signals),
  `DIVIDEND`, `LOW_VOL` (volatility and beta against the market index, deepest fall) and `CANSLIM` —
  ETFs get `MOMENTUM`, `DIVIDEND` and `LOW_VOL` only. It returns a checklist
  per lens: each check has the measured value, the threshold and `PASS` / `FAIL` / `UNKNOWN`. Nothing
  is stored; `/ideas` and the lens card on the instrument page derive it on read from prices,
  dividends and stored fundamentals. Thresholds: `DEFAULT_LENS_THRESHOLDS`, overridable per user
  (`user_settings.idea_settings.thresholds`).
- **Fundamentals (IDEA-02).** `instrument_fundamentals` holds the latest statements per listed stock
  from Yahoo's fundamentals time series (unofficial, D-05; no crumb needed): revenue, net income,
  equity, debt, cash flows, dividends paid, ordinary shares outstanding, total / current assets,
  current liabilities, gross profit, EBIT, long-term debt and — where the source has
  them — quarter-end P/E · P/B · P/S (banks have no current / non-current split, gross profit or EBIT;
  `FSCORE` and the cash-flow / debt checks are `UNKNOWN` for financial sectors). EPS and market-cap series are empty at the source, so P/E, P/B,
  P/S and earnings per share are worked out from the share count and the latest price (only when the
  company reports in the currency it trades in; otherwise the source's quarter-end ratio is moved to
  today's price, and net income stands in for EPS with `proxy: true`). Refreshed a few symbols per
  price run, weekly per symbol; `POST /api/cron/fundamentals` does all that are due. A row stored
  before a series was added is due at once, so new checks do not wait a week.
- **Market regime (IDEA-04).** `^GSPC` and `^VIX` (as `INDEX` instruments) and `TDEX.BK` — the SET50 ETF,
  because the source has no history for the SET index itself — are tracked;
  `marketRegime()` reports `UPTREND` / `CAUTION` / `DOWNTREND` from the 200-day and 10-month averages,
  the fall from the 1-year high, VIX (US) and the breadth of the owner's own list.
- **Volume.** `price_history.volume` (nullable) is filled for listed instruments; run
  `POST /api/cron/backfill-volume` once after deploying to fill ~14 months of old rows.

### `GET /api/ai/ideas-context` (`ai:read`, IDEA-08)

What Claude reads before proposing ideas (also the MCP tool `get_stock_ideas_context`). No names,
e-mails or amounts.

| Field | Notes |
|---|---|
| `styles[]`, `style_note` | lenses the owner picked on `/ideas` ("สไตล์ของฉัน") and a free note — empty = no preference |
| `thresholds`, `lens_guide` | the numbers each check is held against; one line on what each lens looks at |
| `check_guide` | `{ <CODE>: { text, threshold, unit } }` — what each lens check of `universe[]` measures (said once, not per instrument) |
| `market_regime[]` | `{ market: US\|TH, index, state, as_of, checks[] }` |
| `us_macro` | US economy from FRED — same shape as the snapshot's `us_macro` (MKT-08 proposed); null before the first refresh |
| `universe[]` | every stock / ETF held, followed or on a buy plan: `{ symbol, market, held, followed, weight_of_total_pct, lenses: { <LENS>: { fit, passed, known, total, checks[] } } }` |
| `exclude[]` | `"MARKET:SYMBOL"` — held, followed, planned, or dismissed in the last 90 days: do not propose |
| `recent_ideas[]`, `max_ideas` | earlier ideas with their status; how many to send |

`version` is 2. A market-regime check is `{ code, text, state, value, threshold, unit, as_of, proxy?, note? }`;
a lens check of `universe[]` is the short form `{ code, state, value, as_of?, proxy?, note? }` — look the
code up in `check_guide` (nine lenses for every name would otherwise repeat the same sentences
thousands of times). `UNKNOWN` means the
app has no data (short history, no statements, "I" of CANSLIM) — Claude may fill the gap in research.

### `ideas[]` in a `STOCK_IDEAS` report (IDEA-06)

| Field | Notes |
|---|---|
| `symbol`, `market` | required symbol; `market` `US` · `SET` · `MAI` (default `US`; a `.BK` suffix means `SET`) |
| `name`, `lenses[]` | lenses the idea fits (aliases such as `INCOME`, `PEG`, `MOAT`, `PIOTROSKI`, `LOW_BETA`, `TREND` are accepted) |
| `headline` | required, one sentence |
| `why`, `risks`, `what_to_check`, `entry_note` | plain text, "- " points like every long field |
| `conviction`, `price`, `sources[]` | 1–5 (0–1 and 0–100 are rescaled); latest price in the trading currency; http(s) links |

Ingest (`@/server/ideas/ingest`, used by the REST route and MCP `submit_report`): the report is stored
like any other (note page, `holding_findings`, follow-ups), then each idea becomes a `stock_ideas` row.
Invalid rows, repeats, more than 8, and names in `exclude` are skipped and listed in the response:
`ideas: { stored, ignored: [{ symbol, reason: INVALID | DUPLICATE | TOO_MANY | ALREADY_KNOWN }] }`.
The report raises **one** inbox card (`kind STOCK_IDEAS`, `ideas:report:<id>`, links to `/ideas`) and
one notification — never one per idea. `ideas` in any other report type is ignored.

On `/ideas` the owner picks per idea: **ติดตาม** (the instrument is created if new, joins
"หุ้นที่ติดตาม" and the daily research queue), **เก็บเป็นโน้ตไอเดีย** (an `IDEA` note, NOTE-06) or
**ไม่สนใจ**. None of them trades (BR-08). The card expires when every idea of the newest report is
decided. The expected-schedule entry for `STOCK_IDEAS` is off by default, so `AI_STALE` stays quiet
until the owner turns it on in `/ai/prompts`.

## GOAL-09 / GOAL-10 (proposed) — chance of reaching a goal, and "ขอ AI ช่วยปรับพอร์ตให้ถึงเป้า"

**Monte Carlo (GOAL-09).** The app simulates each goal's saved plan (contribution, yearly step-up,
planned events) with what the funding portfolios hold today. Every holding falls into a risk group
(`EQUITY_TH`, `EQUITY_INTL`, `MIXED`, `BOND`, `CASH_LIKE`, `OTHER`); each group starts from a long-run
assumption (`DEFAULT_CMA`) nudged toward 36 months of the holdings' own history. `risk_cap_vol_pct` is
"not too risky": the lower of what the ACC-03 risk level allows and what the time left allows. The
snapshot carries it as `goals[].monte_carlo` (and `goals[].id`). A goal below `goalLowChancePct`, or
above its cap, gets a `GOAL_LOW_CHANCE` inbox item (`goal-chance:<goalId>:<YYYY-MM>`) — facts only.

**AI review (GOAL-10).** The goal page button stores a follow-up with key `now:goal:<goalId>:<date>`.
It is not part of the research queue or the snapshot's `follow_ups`.
- `GET /api/ai/research-queue?pending=1` → also `{next: "GOAL_PLAN_REVIEW", goal_id}` when a goal
  request waits; `scripts/claude-research.sh ON_DEMAND` then runs that goal first.
- `GET /api/ai/prompt?type=GOAL_PLAN_REVIEW&goal=<id>` → the prompt; `GET /api/ai/goal-context?goal=<id>`
  (or MCP `get_goal_context`) → the goal, its funding (share %, holdings, IPS, `shared_with`), the risk
  model, `simulation` and `mix_options` (20/40/60/80 % growth assets).
- Claude answers with `goal_reviews[]` (`goal_ref` = the goal's id, `summary`, `proposed_mix`,
  optional `monthly_contribution_thb` / `target_date` / `target_thb`, `rationale`, `risks`, `steps`)
  and recommendations with `target.goal_ref`. A review whose `goal_ref` is not a goal id is reported
  back in `goalReviews.ignored`.
- Ingest closes the goal's request, notifies with a link to the goal page, links the note page to the
  goal, and points the recommendations' inbox items at `/goals/<id>#ai`. The goal page re-runs the
  Monte Carlo on the proposal (before → after) and warns when it goes beyond the cap.
