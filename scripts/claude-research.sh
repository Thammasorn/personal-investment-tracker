#!/usr/bin/env bash
# AI-13 — run a Portracker research report with Claude Code headless (`claude -p`) from cron on the
# same machine as the app (an alternative to a cloud schedule, which cannot reach localhost).
#
# Usage:   scripts/claude-research.sh [REPORT_TYPE]        (default WEEKLY_PORTFOLIO_REVIEW)
# Types:   WEEKLY_PORTFOLIO_REVIEW | MONTHLY_STRATEGY_REVIEW | TAX_FUND_SWITCH_REVIEW |
#          SINKING_FUND_PLAN | EARNINGS_DIGEST | AD_HOC | DAILY_ASSET_RESEARCH (AI-15: every holding, every morning)
#          STOCK_IDEAS (IDEA-06: weekly scout — new names that fit the owner's styles, shown on /ideas)
#          QUESTION_ANSWERS (AI-18: answers the questions left in "ถาม AI เรื่องนี้" — every other run answers them too)
#          ON_DEMAND (AI-17: only what the user asked for with "ขอให้ AI วิเคราะห์" or left as an urgent
#          question — run it every few minutes; it exits at once, without starting Claude, when nothing is
#          waiting). A waiting "ขอ AI ช่วยปรับพอร์ตให้ถึงเป้า" request (GOAL-10) runs first, as GOAL_PLAN_REVIEW
#          of that goal; then the instrument requests; with only questions waiting it runs QUESTION_ANSWERS
#
# Environment
#   PORTRACKER_TOKEN   required — API token (Settings → API token) with ai:read + ai:write (+ notes:* optional)
#   PORTRACKER_URL     default http://localhost:3210
#   CLAUDE_BIN         default `claude` (Claude Code CLI, logged in once interactively)
#   CLAUDE_MODEL       optional — passed as --model
#   EXTRA_INSTRUCTIONS optional — appended to the prompt (e.g. the AD_HOC research topic)
#
# Example crontab (machine time = Asia/Bangkok):
#   PORTRACKER_TOKEN=ptk_...
#   0 7 * * 6     /path/to/portracker/scripts/claude-research.sh WEEKLY_PORTFOLIO_REVIEW  >> ~/claude-research.log 2>&1
#   0 7 1 * *     /path/to/portracker/scripts/claude-research.sh MONTHLY_STRATEGY_REVIEW  >> ~/claude-research.log 2>&1
#   0 8 2 1-9 *   /path/to/portracker/scripts/claude-research.sh TAX_FUND_SWITCH_REVIEW   >> ~/claude-research.log 2>&1
#   0 8 * 10-12 6 /path/to/portracker/scripts/claude-research.sh TAX_FUND_SWITCH_REVIEW   >> ~/claude-research.log 2>&1
#   30 6 * * *    /path/to/portracker/scripts/claude-research.sh DAILY_ASSET_RESEARCH     >> ~/claude-research.log 2>&1
#   0 8 * * 6     /path/to/portracker/scripts/claude-research.sh STOCK_IDEAS              >> ~/claude-research.log 2>&1
#   */10 * * * *  /path/to/portracker/scripts/claude-research.sh ON_DEMAND                >> ~/claude-research.log 2>&1
#
# The prompt comes from the app's Prompt Library (GET /api/ai/prompt) so it stays in sync with the
# app. Claude reads the snapshot and posts the report itself with curl; the token is never written
# into the prompt — it goes into a private curl config file (chmod 600, deleted on exit) that Claude
# passes with `curl -K <file>`, because headless permission checks refuse commands that expand
# shell variables such as $PORTRACKER_TOKEN.
#
# Every run reports itself to the app (POST /api/ai/runs: started → ok / failed with the reason), so
# the AI page shows whether it worked — the log file is only for the details.
set -euo pipefail

TYPE="${1:-WEEKLY_PORTFOLIO_REVIEW}"
URL="${PORTRACKER_URL:-http://localhost:3210}"
URL="${URL%/}"
CLAUDE="${CLAUDE_BIN:-claude}"

if [[ -z "${PORTRACKER_TOKEN:-}" ]]; then
  echo "[claude-research] PORTRACKER_TOKEN is not set" >&2
  exit 2
fi
command -v "$CLAUDE" >/dev/null 2>&1 || { echo "[claude-research] '$CLAUDE' not found — install Claude Code or set CLAUDE_BIN" >&2; exit 2; }
command -v curl >/dev/null 2>&1 || { echo "[claude-research] curl not found" >&2; exit 2; }

command -v node >/dev/null 2>&1 || { echo "[claude-research] node not found" >&2; exit 2; }

# private curl config holding the Authorization header — Claude references the file, never the token
WORK=$(mktemp -d)
chmod 700 "$WORK"
CURLRC="$WORK/curlrc"
(umask 077; printf 'header = "Authorization: Bearer %s"\n' "$PORTRACKER_TOKEN" > "$CURLRC")

# run bookkeeping in the app: `finish OK|FAILED <message>` closes the run that `RUN_ID` names
RUN_ID=""
field() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=JSON.parse(s)[process.argv[1]];process.stdout.write(v==null?"":String(v))}catch{}})' "$1"; }
finish() {
  [[ -z "$RUN_ID" ]] && return 0
  local body
  body=$(STATUS="$1" MSG="${2:-}" RUN="$RUN_ID" node -e 'process.stdout.write(JSON.stringify({status:process.env.STATUS,run_id:process.env.RUN,message:process.env.MSG||null}))')
  curl -s -m 20 -o /dev/null -K "$CURLRC" -X POST -H 'Content-Type: application/json' --data-binary "$body" "$URL/api/ai/runs" || true
  RUN_ID=""
}
trap 'code=$?; [[ $code -ne 0 ]] && finish FAILED "สคริปต์หยุดกลางทาง (exit $code) — ดูรายละเอียดใน log ของเครื่องที่รัน"; rm -rf "$WORK"' EXIT

# ON_DEMAND: one at a time, and nothing to do (not even a log line) when no request waits
PROMPT_TYPE="$TYPE"
PROMPT_EXTRA=()
if [[ "$TYPE" == "ON_DEMAND" ]]; then
  exec 8>"${TMPDIR:-/tmp}/portracker-on-demand.lock"
  if command -v flock >/dev/null 2>&1; then flock -n 8 || exit 0; fi
  queue=$(curl -s -m 20 -K "$CURLRC" "$URL/api/ai/research-queue?pending=1")
  pending=$(printf '%s' "$queue" | field pending)
  [[ "${pending:-0}" =~ ^[0-9]+$ && "${pending:-0}" -gt 0 ]] || exit 0
  # GOAL-10: a goal review request ("ขอ AI ช่วยปรับพอร์ตให้ถึงเป้า") goes first, one goal per run
  next=$(printf '%s' "$queue" | field next)
  if [[ "$next" == "GOAL_PLAN_REVIEW" ]]; then
    PROMPT_TYPE="GOAL_PLAN_REVIEW"
    PROMPT_EXTRA=(--data-urlencode "goal=$(printf '%s' "$queue" | field goal_id)")
  elif [[ "$next" == "QUESTION_ANSWERS" ]]; then
    # AI-18: only questions wait — a short run that answers them, no instrument is re-analysed
    PROMPT_TYPE="QUESTION_ANSWERS"
  else
    PROMPT_TYPE="DAILY_ASSET_RESEARCH"
    PROMPT_EXTRA=(--data-urlencode "only=requested")
  fi
fi

echo "[claude-research] $(date '+%F %T') $TYPE → $URL"

# 1. connectivity + token check (fails fast instead of spending a Claude run)
code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $PORTRACKER_TOKEN" "$URL/api/ai/snapshot")
if [[ "$code" != "200" ]]; then
  echo "[claude-research] snapshot returned HTTP $code — check the token (expired / revoked / scope) and that the app is running" >&2
  exit 1
fi
RUN_ID=$(curl -s -m 20 -K "$CURLRC" -X POST -H 'Content-Type: application/json' --data-binary "{\"status\":\"STARTED\",\"type\":\"$TYPE\"}" "$URL/api/ai/runs" | field run_id) || RUN_ID=""
latest_report() { curl -s -m 20 -K "$CURLRC" "$URL/api/ai/reports?limit=1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(JSON.parse(s).reports[0]?.id??"")}catch{}})'; }
before=$(latest_report || true)

# 2. the standard prompt for this report type
json=$(curl -sf -G -H "Authorization: Bearer $PORTRACKER_TOKEN" \
  --data-urlencode "type=$PROMPT_TYPE" --data-urlencode "app_url=$URL" --data-urlencode 'token=<มีใน curl config แล้ว>' "${PROMPT_EXTRA[@]}" \
  "$URL/api/ai/prompt")
prompt=$(printf '%s' "$json" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);if(!j.ok){console.error(j.error);process.exit(1)}process.stdout.write(j.prompt)})')

if [[ -n "${EXTRA_INSTRUCTIONS:-}" ]]; then
  prompt="$prompt

คำสั่งเพิ่มเติมจากผู้ใช้:
$EXTRA_INSTRUCTIONS"
fi
prompt="$prompt

หมายเหตุการรัน: ใช้คำสั่ง curl ผ่าน Bash เพื่อเรียก API และใส่ -K $CURLRC ในทุกคำสั่ง curl ที่เรียก $URL — ไฟล์นี้มี header Authorization อยู่แล้ว ไม่ต้องใส่ header Authorization เอง อย่าใช้ตัวแปร shell และอย่าอ่านหรือพิมพ์เนื้อหาไฟล์นั้น
ส่ง JSON รายงาน: ใช้เครื่องมือ Write เขียนลงไฟล์ $WORK/report.json (เขียนได้เฉพาะในโฟลเดอร์นี้) แล้วส่งด้วย curl -s -K $CURLRC -X POST -H 'Content-Type: application/json' --data-binary @$WORK/report.json $URL/api/ai/reports
ตอบกลับสั้น ๆ ว่าส่งรายงานสำเร็จหรือไม่พร้อม HTTP status"

# 3. headless Claude Code run: may only use curl, web search, web fetch and write files inside $WORK
#    (the report JSON is too large for a command line). Edit rules cover Write; `//` = absolute path.
args=(-p "$prompt" --allowedTools "Bash(curl:*)" "WebSearch" "WebFetch" "Edit(/$WORK/**)" --add-dir "$WORK" --output-format text)
[[ -n "${CLAUDE_MODEL:-}" ]] && args+=(--model "$CLAUDE_MODEL")
set +e
env -u PORTRACKER_TOKEN "$CLAUDE" "${args[@]}"
code=$?
set -e

# 4. tell the app how it went: Claude exiting cleanly is not enough — a new report must have arrived
if [[ $code -ne 0 ]]; then
  finish FAILED "Claude Code จบด้วยข้อผิดพลาด (exit $code) — อาจหลุดจากการล็อกอินหรือใช้งานเกินโควตา"
elif [[ "$(latest_report || true)" == "$before" ]]; then
  finish FAILED "Claude ทำงานจบแต่ไม่มีรายงานใหม่เข้าแอป — ดูรายละเอียดใน log ของเครื่องที่รัน"
else
  finish OK ""
fi

echo "[claude-research] $(date '+%F %T') done (exit $code)"
exit $code
