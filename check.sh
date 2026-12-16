#!/usr/bin/env bash
# One command that checks everything about the GA6 night-chart watcher.
#   bash check.sh            (or ./check.sh)
#   REPO=owner/name bash check.sh
# Exit code: 0 = healthy/solved, 1 = something needs attention.
set -uo pipefail

REPO="${REPO:-23f2003773/ga6-night-chart}"
PAGE_URL="${PAGE_URL:-https://23f2003773.github.io/ga6-night-chart/}"
RAW="https://raw.githubusercontent.com/$REPO/main"
CLOSE_IST="2026-12-20 23:59:59 +0530"

BOLD=""; DIM=""; RED=""; GRN=""; YEL=""; NC=""
if [ -t 1 ]; then
  BOLD=$'\033[1m'; DIM=$'\033[2m'; RED=$'\033[31m'; GRN=$'\033[32m'; YEL=$'\033[33m'; NC=$'\033[0m'
fi
hdr(){ printf '\n%s%s%s\n' "$BOLD" "$*" "$NC"; }
ok(){  printf '  %s✔%s %s\n' "$GRN" "$NC" "$*"; }
warn(){ printf '  %s!%s %s\n' "$YEL" "$NC" "$*"; }
bad(){ printf '  %s✘%s %s\n' "$RED" "$NC" "$*"; }
info(){ printf '  %s\n' "$*"; }

have(){ command -v "$1" >/dev/null 2>&1; }
have gh || { bad "gh CLI not found — install it to check runs/secrets"; }
have curl || { bad "curl not found"; exit 1; }

TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
VERDICT=0

hdr "GA6 night chart — health check"
info "repo : $REPO"
info "time : $(date -u '+%Y-%m-%d %H:%M:%S UTC')  ($(date '+%Y-%m-%d %H:%M:%S %Z'))"

# ---------------------------------------------------------------- question window
hdr "1. Question window"
if close_ts=$(date -d "$CLOSE_IST" +%s 2>/dev/null); then
  now_ts=$(date +%s); days=$(( (close_ts - now_ts) / 86400 )); hours=$(( ((close_ts - now_ts) % 86400) / 3600 ))
  if [ "$close_ts" -gt "$now_ts" ]; then
    ok "GA6 closes $CLOSE_IST  (in ${days}d ${hours}h)"
  else
    warn "GA6 window closed $CLOSE_IST — the workflow can be disabled"
  fi
else
  warn "could not compute the close time (date -d unsupported?)"
fi

# ---------------------------------------------------------------- published status
hdr "2. Published status (status.json)"
if curl -fsS --max-time 25 "$RAW/status.json?x=$(date +%s)" -o "$TMP/status.json" 2>/dev/null; then
  read -r UPDATED ACTIVE SCORE NOTE AGE HOST < <(python3 - "$TMP/status.json" <<'PY'
import calendar, json, sys, time
d = json.load(open(sys.argv[1]))
u = d.get("updated") or ""
try:
    age = int(time.time() - calendar.timegm(time.strptime(u, "%Y-%m-%dT%H:%M:%SZ")))
except Exception:
    age = -1
print(u, int(bool(d.get("active"))), d.get("score", 0), (d.get("note") or "-").replace(" ", "_"), age, d.get("host") or "actions")
PY
)
  info "updated : $UPDATED  (age ${AGE}s)"
  info "active  : $ACTIVE   score: $SCORE   note: ${NOTE//_/ }"
  info "host    : $HOST"
  AWS_FRESH=0; [ "$HOST" = "aws" ] && [ "$AGE" -ge 0 ] && [ "$AGE" -lt 1200 ] && AWS_FRESH=1
  [ "$AWS_FRESH" = 1 ] && ok "AWS primary (systemd ga6-watch) is publishing"
  if [ "$SCORE" -ge 1 ] 2>/dev/null; then
    ok "SOLVED — full mark recorded"
  elif [ "$AGE" -lt 0 ]; then
    warn "could not parse the updated timestamp"
  elif [ "$AGE" -lt 1200 ]; then
    ok "fresh — watcher is publishing (≤20 min old)"
  elif [ "$AGE" -lt 2100 ]; then
    warn "getting old (<35 min) — still inside the watchdog threshold"
  else
    bad "stale (${AGE}s) — watchdog should dispatch a new run; check it"
    VERDICT=1
  fi
  if [ "$ACTIVE" = "1" ]; then warn "chart is OPEN right now — extraction in progress"; fi
else
  bad "status.json is unreachable — no successful run has published yet"
  VERDICT=1
fi

# ---------------------------------------------------------------- logs
hdr "3. Activity log (logs.txt)"
if curl -fsS --max-time 25 "$RAW/logs.txt?x=$(date +%s)" -o "$TMP/logs.txt" 2>/dev/null; then
  lines=$(wc -l < "$TMP/logs.txt")
  info "lines: $lines   size: $(wc -c < "$TMP/logs.txt") bytes"
  info "last checks:"
  grep -E "no chart open|chart is OPEN|graded|solved|poll window ended|full mark" "$TMP/logs.txt" | tail -4 | sed 's/^/    /'
  errs=$(grep -ciE "status error|attempt failed|Traceback|HTTP 429|HTTP 403|could not extract" "$TMP/logs.txt" || true)
  if [ "${errs:-0}" -gt 0 ]; then
    warn "$errs error-ish line(s) in history — most recent:"
    grep -iE "status error|attempt failed|Traceback|HTTP 429|HTTP 403|could not extract" "$TMP/logs.txt" | tail -2 | sed 's/^/    /'
  else
    ok "no status/extraction errors logged"
  fi
  # 30-second cadence sanity check on the last two checks
  gap=$(tail -20 "$TMP/logs.txt" | grep "no chart open" | tail -2 | awk '{print $2}' | python3 -c '
import sys
ts=[l.strip() for l in sys.stdin if l.strip()]
if len(ts)<2: print(-1); raise SystemExit
h=lambda s:sum(int(x)*m for x,m in zip(s.split(":"),(3600,60,1)))
print(h(ts[-1])-h(ts[-2]))' 2>/dev/null)
  if [ "${gap:-0}" -ge 25 ] 2>/dev/null && [ "${gap:-0}" -le 45 ] 2>/dev/null; then
    ok "poll cadence is ${gap}s (target 30s)"
  elif [ "${gap:-0}" -ge 0 ] 2>/dev/null; then
    warn "last poll spacing was ${gap}s (target 30s)"
  fi
else
  bad "logs.txt unreachable"
  VERDICT=1
fi

# ---------------------------------------------------------------- page
hdr "4. Public dashboard"
code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 -L "$PAGE_URL" || echo 000)
if [ "$code" = "200" ]; then ok "$PAGE_URL → HTTP 200"; else bad "$PAGE_URL → HTTP $code"; VERDICT=1; fi
for f in status.json logs.txt report.json; do
  c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$PAGE_URL$f?x=$(date +%s)" || echo 000)
  case "$f:$c" in
    *:200) ok "$f served" ;;
    report.json:404) info "report.json not published yet (expected until the chart opens)" ;;
    *) warn "$f → HTTP $c" ;;
  esac
done

# ---------------------------------------------------------------- runs
if have gh; then
  hdr "5. Watcher runs (latest 5)"
  if gh run list --repo "$REPO" --workflow watch.yml --limit 5 \
       --json databaseId,event,status,conclusion,createdAt \
       --jq '.[] | "\(.databaseId)  \(.event)  \(.status)  \(.conclusion // "-")  \(.createdAt)"' 2>/dev/null; then :; else
    warn "could not list runs (gh auth?)"
  fi
  running=$(gh run list --repo "$REPO" --workflow watch.yml --limit 10 --json status --jq '[.[]|select(.status=="in_progress" or .status=="queued" or .status=="pending")]|length' 2>/dev/null || echo 0)
  if [ "${running:-0}" -gt 0 ]; then ok "$running run(s) active/queued — coverage present"; elif [ "${AWS_FRESH:-0}" = 1 ]; then warn "no Actions standby run queued (AWS primary is covering)"; else bad "no active or queued watcher run"; VERDICT=1; fi

  hdr "6. Watchdog (latest 3)"
  gh run list --repo "$REPO" --workflow ga6-watchdog --limit 3 \
    --json databaseId,status,conclusion,createdAt \
    --jq '.[] | "\(.databaseId)  \(.status)  \(.conclusion // "-")  \(.createdAt)"' 2>/dev/null || warn "watchdog workflow not found"

  hdr "7. Pages build"
  gh api "repos/$REPO/pages/builds/latest" --jq '"status: \(.status)  commit: \(.commit[0:7])  at: \(.created_at)"' 2>/dev/null || warn "could not read Pages build status"

  hdr "8. Secrets (names only)"
  gh secret list --repo "$REPO" 2>/dev/null || warn "could not list secrets"
else
  hdr "5-8. GitHub checks skipped (gh CLI missing)"
  VERDICT=1
fi

# ---------------------------------------------------------------- verdict
hdr "Verdict"
if [ "$VERDICT" = "0" ]; then
  printf '  %sHEALTHY%s — nothing to do. The 30s checks are running.\n' "$GRN" "$NC"
else
  printf '  %sNEEDS ATTENTION%s — see the ✘/! lines above.\n' "$RED" "$NC"
  printf '  %sQuick fixes:%s\n' "$DIM" "$NC"
  case "${running:-1}" in
    0) printf '    gh workflow run watch.yml --repo %s\n' "$REPO" ;;
  esac
  printf '    gh run list --repo %s --limit 5\n' "$REPO"
  printf '    gh run view <id> --repo %s --log\n' "$REPO"
fi
printf '\n'
exit "$VERDICT"
