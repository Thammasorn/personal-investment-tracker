#!/usr/bin/env bash
# AI-13 — run a Portracker research report with Claude Code headless (`claude -p`) from cron on the
# same machine as the app (an alternative to a cloud schedule, which cannot reach localhost).
#
# Usage:   scripts/claude-research.sh [REPORT_TYPE]        (default WEEKLY_PORTFOLIO_REVIEW)
# Types:   WEEKLY_PORTFOLIO_REVIEW | MONTHLY_STRATEGY_REVIEW | TAX_FUND_SWITCH_REVIEW |
#          SINKING_FUND_PLAN | EARNINGS_DIGEST | AD_HOC | DAILY_ASSET_RESEARCH (AI-15: every holding, every morning)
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
#
# The prompt comes from the app's Prompt Library (GET /api/ai/prompt) so it stays in sync with the
# app. Claude reads the snapshot and posts the report itself with curl; the token is never written
# into the prompt — it goes into a private curl config file (chmod 600, deleted on exit) that Claude
# passes with `curl -K <file>`, because headless permission checks refuse commands that expand
# shell variables such as $PORTRACKER_TOKEN.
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

echo "[claude-research] $(date '+%F %T') $TYPE → $URL"

# private curl config holding the Authorization header — Claude references the file, never the token
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
chmod 700 "$WORK"
CURLRC="$WORK/curlrc"
(umask 077; printf 'header = "Authorization: Bearer %s"\n' "$PORTRACKER_TOKEN" > "$CURLRC")

# 1. connectivity + token check (fails fast instead of spending a Claude run)
code=$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $PORTRACKER_TOKEN" "$URL/api/ai/snapshot")
if [[ "$code" != "200" ]]; then
  echo "[claude-research] snapshot returned HTTP $code — check the token (expired / revoked / scope) and that the app is running" >&2
  exit 1
fi

# 2. the standard prompt for this report type
json=$(curl -sf -G -H "Authorization: Bearer $PORTRACKER_TOKEN" \
  --data-urlencode "type=$TYPE" --data-urlencode "app_url=$URL" --data-urlencode 'token=<มีใน curl config แล้ว>' \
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
env -u PORTRACKER_TOKEN "$CLAUDE" "${args[@]}"

echo "[claude-research] $(date '+%F %T') done"
