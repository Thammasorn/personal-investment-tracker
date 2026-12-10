# Portracker

Personal investment planner & tracker for one owner — Thai-first, clean ink + lime Material UI (light & dark), web + installable
iPhone PWA. It turns scattered portfolios (US stocks, Thai stocks, tax-saving funds, money parked for
year-end payments) into one daily 1-minute check that only shows what needs attention, with a Notion-like
notebook and weekly research from Claude.

- **Spec:** [`requirements.md`](requirements.md) (v2.1 — §15 decision log, §16 Release 1 scope, §4.6.1 buy plans, §4.14 notes)
- **Engineering guide:** [`CLAUDE.md`](CLAUDE.md) · **plan & module map:** [`docs/PLAN.md`](docs/PLAN.md)
- **Claude research integration:** [`docs/AI-INTEGRATION.md`](docs/AI-INTEGRATION.md)

## What it does

| Area | Highlights |
|---|---|
| **ภาพรวม** dashboard | Net worth with today / MTD / YTD, "สิ่งที่ต้องทำวันนี้", portfolio traffic lights with reasons, movers, next 14 days, allocation, module cards, privacy mode |
| **สิ่งที่ต้องทำ** inbox | Every rule and AI recommendation becomes a card: รับ / ปฏิเสธ / เลื่อน + reason → decision journal. Accepting a trade suggestion only drafts `PENDING_CONFIRM` transactions — the app never places orders |
| **พอร์ตลงทุน** | Portfolios, holdings (avg cost, P&L, USD/THB with price-vs-FX split, drawdown), stock pages, 13 transaction types, fund switches, CSV import with saved broker mappings, quick add, export |
| **ติดตามหุ้น** | Health score 0–100 with reasons, monthly hygiene check, theses with review dates, concentration, **แผนซื้อ** conditional buy plans (price / technical / dividend conditions checked daily, fundamentals checked by Claude, tranches) |
| **เป้าหมาย & กลยุทธ์** | Goals with projections, Investment Policy per portfolio (templates, versions), drift + rebalance plan |
| **ลดหย่อนภาษี** | Room left per fund type with estimated saving, lots with unlock dates, fund monitor vs peers, year-end checklist, sell warnings — all rules editable per tax year |
| **เงินพักรอจ่าย** | Sinking funds (e.g. 18,000 / month for year-end tax funds): time-to-need ladder, placement plan with worst case, glide-down alerts, dividend calendar |
| **AI Research** | Token-protected snapshot / report / notes API for Claude scheduled tasks, MCP server for ad-hoc questions from Claude Code, reports page, prompt library |
| **โน้ต** | BlockNote editor, page tree, templates (idea, thesis, journal…), links to stocks/portfolios/goals, idea board, search, trash, Markdown |
| **ทบทวน & รายงาน** | Weekly (5 min) and monthly (15 min) review wizards, journal, TWR/XIRR vs benchmark, dividends, printable tax summary |
| **แจ้งเตือน** | Price / drawdown / XD rules, daily digest, quiet hours, Web Push |

## Run it

Requirements: Node ≥ 20.19, Docker.

```bash
npm install
cp .env.example .env              # then set BETTER_AUTH_SECRET (openssl rand -hex 32) and CRON_SECRET
npm run db:up                     # Postgres 17 on 127.0.0.1:54331
npm run db:push                   # create the schema
npm run seed:demo                 # optional demo data — real prices when MARKET_DATA_MODE=live (--offline forces synthetic data)
npm run dev                       # http://localhost:3210
```

Demo login: `demo@portracker.local` / `demo-portracker-2026`. Without the demo seed, the first visit opens
`/setup` to create the single owner account (sign-up closes after that).

Optional `.env`:
- **Web Push:** `node scripts/gen-vapid.mjs` → paste the three `VAPID` lines.
- **Email digest:** `SMTP_URL`, `SMTP_FROM`.
- **Market data:** `MARKET_DATA_MODE=live|mock`. Live uses Yahoo Finance's chart endpoint and Finnomena's
  public fund API. Both are unofficial and have no SLA, so they are for personal use only (decision D-05).
- **SEC Open Data (official Thai fund data):** `SEC_API_KEY` (free subscription key from api-portal.sec.or.th).
  With a key, Thai funds get official facts (risk level, tax-saving type, fees, fund fact sheet) on the
  instrument page, and NAVs / dividends fall back to the SEC when Finnomena fails. SEC NAVs lag by 2+ business
  days and do not cover every fund, so Finnomena stays the primary price source.
- **Financial Modeling Prep:** `FMP_API_KEY` (free sign-up at financialmodelingprep.com). Adds the next earnings
  date of US stocks (dashboard "upcoming", instrument page, Claude's research queue), fills US dividend pay dates
  (and dividends declared ahead of their ex-date), and backs up the S&P 500 / VIX closes behind Yahoo. The free
  plan covers only a fixed list of large US names (250 requests a day, `limit` ≤ 5); others answer HTTP 402 and
  are retried monthly — Settings → System lists what the plan does not cover. A paid plan needs no code change.
- **FRED (US economic data):** `FRED_API_KEY` is optional (free at fredaccount.stlouisfed.org/apikeys); without
  it the public CSV download is used. Six series — 10-year yield, 10y−2y curve, Fed funds, CPI, unemployment,
  high-yield spread — refresh with the prices and show on `/ideas` and in Claude's snapshot / ideas context.

### On iPhone

Open the app in Safari → Share → **Add to Home Screen**. Notifications need iOS 16.4+ and the installed app;
enable them under แจ้งเตือน → ช่องทาง & เวลา.

### Scheduled jobs

With `ENABLE_SCHEDULER=1` the app runs (Asia/Bangkok) prices → snapshots → rules at 06:10, 12:40, 18:40 and
22:15, dividends on Sundays and the daily digest check every 5 minutes. For an external cron instead:
`curl -X POST -H "Authorization: Bearer $CRON_SECRET" http://localhost:3210/api/cron/daily`
(also `prices`, `snapshots`, `rules`, `dividends`, `digest`). Manual: `npm run jobs:daily`.

### Claude weekly research

1. **ตั้งค่า → AI tokens:** create a token with `ai:read`, `ai:write` and `notes:*`.
2. **AI Research → Prompt Library:** copy the weekly prompt.
3. Schedule it, either as a Claude scheduled task (this needs a public URL, e.g. a tunnel) or with
   `scripts/claude-research.sh` from cron on this machine.

Reports land in AI Research, the inbox and the notebook. See [`docs/AI-INTEGRATION.md`](docs/AI-INTEGRATION.md).

### Ask Claude ad hoc (MCP)

Connect Claude Code once, then ask anything about the portfolio and let it save the research on the
instrument pages or in a note (the token page shows the command with your URL):

```bash
claude mcp add --scope user --transport http portracker http://127.0.0.1:3102/api/mcp --header "Authorization: Bearer ptk_…"
```

## Deploy (production on this machine)

A Docker Compose stack runs next to the dev setup, following the same pattern as planner-system: Postgres 17,
a one-shot `migrate`, the app on **127.0.0.1:3102** and a nightly `backup`. All data lives under one folder,
`DATA_DIR=/hdd1tb/portracker-data` (`postgres/`, `uploads/`, `backups/`).

```bash
# first time: .env.production holds the secrets (gitignored, chmod 600); see docker/docker-compose.prod.yml
docker compose -f docker/docker-compose.prod.yml --env-file .env.production up -d --build   # deploy / update
docker compose -f docker/docker-compose.prod.yml --env-file .env.production ps              # status
docker compose -f docker/docker-compose.prod.yml --env-file .env.production logs -f app     # logs
docker compose -f docker/docker-compose.prod.yml --env-file .env.production run --rm backup once   # backup now
```

- **Schema changes:** `npm run db:generate` creates a SQL migration in `drizzle/`. Commit it, then redeploy;
  `migrate` applies it on start.
- **First visit:** open `/setup` to create the single owner account.
- **Public HTTPS (needed for the iPhone app and push):**
  1. In Cloudflare Zero Trust → Tunnels → the tunnel this machine already runs, add a public hostname
     → `http://localhost:3102`.
  2. In `.env.production`, set `BETTER_AUTH_URL=https://<that hostname>`.
  3. Restart the app: `… up -d app`.
- **Restore a backup:**
  `docker compose … exec -T db pg_restore --clean --no-owner -U portracker -d portracker < /hdd1tb/portracker-data/backups/db-YYYYMMDD.dump`

## Develop

```bash
npm run check                     # typecheck + lint + all tests
npx vitest run --project unit     # calculation engine (src/domain, ≥ 90 % coverage enforced)
npx vitest run --project integration   # services against a throw-away Postgres DB per file
npm run test:e2e                  # Playwright flows A–D (needs the dev server + demo seed)
node scripts/dev/smoke.mjs        # every route renders
node scripts/dev/shots-all.mjs    # screenshot sweep: desktop / phone / dark + client errors
```

Stack: Next.js 16 · React 19 · MUI 9 + MUI X Charts · Drizzle + PostgreSQL 17 · Better Auth · BlockNote ·
decimal.js · Vitest · Playwright.

## Not in Release 1

Release 2 adds native iOS (Face ID, widget, APNs) and Sign in with Apple. Also deferred: automatic news per
holding, ETF look-through, server-side PDF, the AI track record, in-app AI chat and statement OCR
(requirements §16).

> Portracker is a personal organising tool, not investment advice. AI output is supporting information;
> you make every decision.
