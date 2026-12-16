---
name: ga6-night-chart
description: Check, explain and operate the GA6 "chart without a CSV" overnight watcher (GitHub Actions + Pages dashboard) in the repo 23f2003773/ga6-night-chart. Use when the user asks whether the watcher will catch the chart, wants a status/log check, a run triggered or cancelled, a secret rotated (GA6_QUERY, GEMINI_API_KEY), the dashboard fixed, or the watcher explained.
---

# GA6 night chart — watcher operations

**Since 2026-12-13 the PRIMARY watcher is the AWS server** (`ssh -i <key>.pem ubuntu@<server-ip>`,
systemd unit `ga6-watch`, code `~/ga6-night-chart`, secrets `~/ga6-night-chart.env` (600), log `~/ga6-night-chart.out`,
`status.json` has `"host":"aws"`). GitHub Actions is a STANDBY backup: each run queues its successor (GitHub cron never
fired on this repo) and only polls when AWS status is >15 min old. LLM fallback = Claude Code CLI with the tg-agent
subscription token (Read of chart.png only), then Gemini. Fresh chart link -> user runs `deploy/aws/ga6-set-link.sh` themselves.
Server checks: `systemctl status ga6-watch`, `tail ~/ga6-night-chart.out`.
Kill switch = `control.json` `{"paused": true}` (website button or edit on GitHub); notifications = `events.json` feed on the
dashboard (NO Telegram: user refused). Tests: `python tests/test_watcher.py --live` on the server (copy to a temp dir).

New setup or step-by-step ops: follow `AGENTS.md` (gated runbook) in the repo; server install = `deploy/aws/README.md`.

An unattended agent that polls the GA6 chart status **every 30 seconds** on GitHub Actions,
extracts the revenue values with headless Chromium when the chart opens, publishes
`report.json` in a public repo, and submits the commit permalink to the grader.

| Fact | Value |
|---|---|
| Repo | `23f2003773/ga6-night-chart` |
| Dashboard | https://23f2003773.github.io/ga6-night-chart/ |
| Grader base | `https://exam.sanand.workers.dev` |
| Question | `q-night-chart-server` (GA6, closes 2026-12-20 23:59:59 IST) |
| Poll interval | 30 s (`CHECK_SECONDS=30`) — do not change |
| Job length | 5 h 55 m (`POLL_SECONDS=21300`) |
| Cron | `0 */4 * * *` + concurrency `ga6-watch` |
| Watchdog | every 30 min, re-dispatches if status older than 35 min |

## First step for any request: run the health check

```bash
bash check.sh
```

If the repo is not cloned, fetch and run it directly:

```bash
curl -fsSL https://raw.githubusercontent.com/23f2003773/ga6-night-chart/main/check.sh | bash
```

It prints: question-window countdown, published `status.json` (updated/age/active/score/note),
log tail + error scan + measured 30 s cadence, dashboard HTTP codes, watcher runs, watchdog runs,
Pages build, secret names, and a **HEALTHY / NEEDS ATTENTION** verdict.

## Interpret the verdict

- **HEALTHY** → nothing to do; the 30 s checks are live.
- **No active/queued run** → `gh workflow run watch.yml --repo 23f2003773/ga6-night-chart`
- **Stale status (>35 min)** → the watchdog will dispatch within 30 min; dispatch manually if urgent.
- **`status error` in the log repeatedly** → `GA6_QUERY` is probably stale; see rotation below.
- **`submit HTTP 401/403`** → refresh `GA6_QUERY`, then dispatch a run.
- **score ≥ 1** → solved; stop. Disable workflows after the close date.

## Command reference

```bash
gh run list  --repo 23f2003773/ga6-night-chart --limit 5
gh run view  <id> --repo 23f2003773/ga6-night-chart --log
gh run cancel <id> --repo 23f2003773/ga6-night-chart
gh workflow run watch.yml --repo 23f2003773/ga6-night-chart
gh workflow run watch.yml --repo 23f2003773/ga6-night-chart -f poll_seconds=60   # short test
gh workflow run watchdog.yml --repo 23f2003773/ga6-night-chart -f stale_seconds=0 # force dispatch
gh workflow disable|enable watch.yml --repo 23f2003773/ga6-night-chart
gh secret list --repo 23f2003773/ga6-night-chart
curl -s https://raw.githubusercontent.com/23f2003773/ga6-night-chart/main/status.json
curl -s https://raw.githubusercontent.com/23f2003773/ga6-night-chart/main/logs.txt | tail
```

## How it decides an answer

1. Poll `/night-chart-status?email=…&quizSign=…` (30 s).
2. When `active`, open `/questionData` in headless Chromium and dump Chart.js / Plotly /
   ECharts / Highcharts data, SVG/DOM nodes, hover tooltips, and JSON responses.
3. Parse `D<digits>` → whole-dollar values; if <3 codes are found, ask Gemini
   (`gemini-flash-latest`, free tier) with the page text + screenshot.
4. Commit `report.json` (+ `extract.txt`) and POST the **commit permalink** to
   `/night-chart-submit`. Retry up to 8 times while the chart stays open; stop at score 1.

## Credentials

- `GA6_QUERY` — URL-encoded `email=…&quizSign=…&questionId=q-night-chart-server`
- `GEMINI_API_KEY` — optional free fallback (https://aistudio.google.com/apikey)

Rotate with:
```bash
gh secret set GA6_QUERY     --repo 23f2003773/ga6-night-chart   # paste value at prompt
gh secret set GEMINI_API_KEY --repo 23f2003773/ga6-night-chart
```

## Guardrails

- **Never print, echo, commit or paste secret values.** Check only with `gh secret list` (names).
- **Do not change `CHECK_SECONDS` from 30** — the question explicitly checks every 30 seconds.
- **Do not disable the watcher between 2026-12-08 and 2026-12-20** except for a deliberate fix;
  if you must restart, dispatch immediately (coverage gap is seconds).
- **Do not force-push `main`** while a run is active — the agent commits logs every ~7.5 min.
- Public repo: keep `logs.txt` free of tokens/emails (the code redacts; verify after edits).
- The dashboard only refreshes when the agent commits; a 7-minute-old timestamp is normal.

## Full manual

`OPERATIONS.md` in the repo: architecture, timeline, formats, failure modes, rotation, costs,
cleanup, and the verified-behaviour log.
