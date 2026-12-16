# GA6 Night Chart — Operations Manual

Everything about the unattended watcher for the GA6 question **“The chart without a CSV”**
(`q-night-chart-server`): what runs, where, how to check it, and how to fix it.

> **One command checks everything:** `bash check.sh`
> (prints status, log cadence, runs, watchdog, Pages build, secrets, and a verdict)

- **Repo:** https://github.com/23f2003773/ga6-night-chart
- **Dashboard:** https://23f2003773.github.io/ga6-night-chart/ 
- **Closes:** 2026-12-20 23:59:59 IST (18:29:59 UTC)

---

## 1. What the question asks

The GA6 page shows a chart with no CSV download. The **status page checks every 30 seconds**
whether a chart is open. When it is, you must read the revenue per date code (`D01`, `D02`, …),
publish a `report.json` in a **public GitHub repo**, and submit the link. The window opens at
unpredictable hours, so the agent must poll continuously, even with the laptop off.

### Graded contract (from the question text)

- `report.json` shape: `{"assignment": "<ID shown on the chart>", "values": {"D01": 12345}}`
  with **whole-dollar integers**; missing or wrong dates score zero.
- `README.md` and `extract.txt` must exist **at the same commit**; `extract.txt` should contain
  the script or reproducible agent instructions (ours embeds the full `dump_chart.py`).
- Submit a **public GitHub permalink to `report.json` at a commit, not a branch**:
  `https://github.com/<user>/<repo>/blob/<COMMIT>/report.json`.
- Do not publish sign-in links, tokens or student emails.
- Retries are allowed while the window is open; the **best recorded score** counts (max 1 mark).

## 2. Architecture

```
GitHub Actions (cloud, no laptop needed)
┌──────────────────────────────────────────────────────────────────────┐
│ watch.yml  (cron every 4h, one job runs ~5h50m)                      │
│                                                                      │
│  every 30s ──> GET /night-chart-status                                │
│                  │ active:false ──> log "no chart open", sleep 30     │
│                  │ active:true  ──> extract + submit                  │
│                  ▼                                                    │
│  Playwright headless Chromium                                        │
│    GET /questionData  → dump Chart.js / Plotly / ECharts /           │
│                          Highcharts, SVG/DOM, tooltips, JSON         │
│    direct parse ──( <3 dates )──> Gemini fallback (screenshot+DOM)   │
│                  ▼                                                    │
│  report.json → git commit → POST /night-chart-submit (permalink)      │
│  logs.txt + status.json → git commit every ~7.5 min                  │
└──────────────────────────────────────────────────────────────────────┘
        │ commit
        ▼
GitHub Pages (branch: main)  →  dashboard at /index.html
        │ fetch status.json + logs.txt
        ▼
Browser: status pill, last check, score, "View log" button (all lines)
```

Second workflow, **`ga6-watchdog.yml`** (cron every 30 min): if `status.json` is older than
35 minutes, or missing, it dispatches `watch.yml` again. It stays idle once the score is 1
or the GA6 window has closed.

## 3. Why coverage never stops

| Setting | Value | Reason |
|---|---|---|
| Poll interval | **30 s** (`CHECK_SECONDS`) | matches the question’s “checks every 30 seconds” |
| Job length | **5 h 50 m** (`POLL_SECONDS=21000`, timeout 360 min) | under GitHub’s 6 h job cap |
| Cron | **every 4 h** (`0 */4 * * *`) | a new run is always queued before the current ends |
| Concurrency | group `ga6-watch`, `cancel-in-progress: false` | one running + one pending run; clean hand-off |
| Watchdog | every 30 min, stale > 35 min | self-heals a stalled or skipped schedule |

Because the job (5 h 50 m) is longer than the cron gap (4 h), a run is always active or queued.
The only gap is the few seconds needed for the pending run to boot (~30–60 s every ~6 h).

**Measured today:** 135+ consecutive checks, spacing 30–31 s, zero errors.

## 4. Timeline when the chart opens

| When | What happens |
|---|---|
| ≤30 s | status returns `active: true`; page pill turns green “Chart is OPEN — solving” |
| +5–20 s | Chromium loads `/questionData`, dumps libraries + DOM + tooltips |
| +10–60 s | direct parse; ~120 hover points sampled for tooltip values |
| if <3 dates | Gemini reads page text + screenshot (free tier) |
| +5 s | `report.json` + `extract.txt` + `README.md` committed; permalink submitted |
| retries | up to 8 extraction attempts, 30 s apart, while the chart stays open |
| done | score 1 → run exits; status shows “Done — full mark recorded” |

A wrong or partial submission is harmless: the grader keeps the **best** score, and each
attempt resubmits the updated file.

## 5. Files

| File | Role |
|---|---|
| `dump_chart.py` | the watcher: status loop, Playwright dump, parsers, Gemini fallback, git, submit |
| `.github/workflows/watch.yml` | schedule, 30 s env, secret wiring |
| `.github/workflows/watchdog.yml` | self-healing re-dispatch every 30 min |
| `watchdog.py` | watchdog logic (staleness, close date, dispatch) |
| `check.sh` | one-command health report |
| `index.html` | dashboard (status + “View log”) |
| `logs.txt` | rolling log (one line per 30 s check, capped at 60k lines) |
| `status.json` | machine-readable status published to the page |
| `report.json` | the answer submitted to the grader (appears after the chart opens) |
| `extract.txt` | full source dump included in the submitted commit |
| `skills/ga6-night-chart/SKILL.md` | portable agent skill for operating this repo |

## 6. Data formats

`status.json`
```json
{ "updated": "2026-12-12T13:22:21Z", "active": false, "score": 0, "note": "no chart open" }
```

`report.json` (submitted)
```json
{ "assignment": "ga6-night-chart", "values": { "D01": 4120, "D02": 3375 } }
```

Submission payload: `{"email": …, "quizSign": …, "url": "<commit permalink>"}` to
`POST /night-chart-submit` — the permalink pins the exact commit, so later commits cannot
change what was graded.

## 7. Security model

- **Secrets** (Actions → Settings → Secrets): `GA6_QUERY` (email + quizSign + questionId) and
  `GEMINI_API_KEY`. They are encrypted, injected as env vars, and never written to the repo.
- **Redaction:** `log()` replaces the token and any email with `<redacted>` / `<email>`;
  `::add-mask::` hides them in the Actions run log.
- **Public repo contains:** code, logs, status, and `report.json` only — no credentials.
- **Rotation:** see §10.

## 8. Command cheat sheet

```bash
# one-command health report
bash check.sh

# latest runs
gh run list  --repo 23f2003773/ga6-night-chart --limit 5

# full log of a run
gh run view <run-id> --repo 23f2003773/ga6-night-chart --log

# a run's steps/status
gh run view <run-id> --repo 23f2003773/ga6-night-chart

# trigger a watcher run now
gh workflow run watch.yml --repo 23f2003773/ga6-night-chart

# trigger a short test (60 s)
gh workflow run watch.yml --repo 23f2003773/ga6-night-chart -f poll_seconds=60

# force the watchdog to dispatch (test)
gh workflow run watchdog.yml --repo 23f2003773/ga6-night-chart -f stale_seconds=0

# stop / restart everything
gh workflow disable watch.yml   --repo 23f2003773/ga6-night-chart
gh workflow enable  watch.yml   --repo 23f2003773/ga6-night-chart
gh run cancel <run-id>          --repo 23f2003773/ga6-night-chart

# live files
curl -s https://raw.githubusercontent.com/23f2003773/ga6-night-chart/main/status.json
curl -s https://raw.githubusercontent.com/23f2003773/ga6-night-chart/main/logs.txt | tail

# secrets (names only)
gh secret list --repo 23f2003773/ga6-night-chart
```

## 9. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| Page pill red “No update for N min” | no active run / wedged job | wait ≤35 min for the watchdog, or `gh workflow run watch.yml` |
| `status error: URLError` in log | network/Cloudflare blip | self-recovers next tick; if continuous, check `GA6_QUERY` |
| `submit HTTP 401/403` | expired/invalid `quizSign` | refresh `GA6_QUERY` (§10), then dispatch a run |
| `submit HTTP 422` / URL rejected | permalink not public yet | retried 6× with sleeps; check repo is public |
| `could not extract assignment/values` | unknown chart library + Gemini failed | read the run log; the dump is in `extract.txt` of that run |
| `gemini fallback HTTP 429` | free-tier per-minute quota | retries on the next attempt; not fatal |
| No runs at all | workflow disabled / schedule broken | `gh workflow enable watch.yml`; watchdog restores runs |
| Scores stay 0 but submissions succeed | values rounded/extraction wrong | inspect `report.json`; parser order is libraries → DOM → text → LLM |
| Pages 404 | Pages build failed/throttled | `gh api repos/.../pages/builds/latest`; commits keep retrying |

## 10. Rotating credentials

**`GA6_QUERY`** (email + quizSign + questionId, URL-encoded):
```bash
python3 - <<'EOF' | gh secret set GA6_QUERY --repo 23f2003773/ga6-night-chart
import urllib.parse
print(urllib.parse.urlencode({
  "email": "YOUR_EMAIL",
  "quizSign": "v2.<ts>.<sig>",
  "questionId": "q-night-chart-server",
}))
EOF
gh workflow run watch.yml --repo 23f2003773/ga6-night-chart
```

**`GEMINI_API_KEY`** (free tier, https://aistudio.google.com/apikey):
```bash
gh secret set GEMINI_API_KEY --repo 23f2003773/ga6-night-chart   # paste at prompt
```
Secrets are read at job start — no code change or restart needed.

## 11. Cost and limits

| Resource | Usage | Cost |
|---|---|---|
| Actions minutes | ~6 h per 4 h wall-clock, public repo | free (unlimited for public repos) |
| Pages builds | ~8/hour (log commit every 7.5 min) | free, under the 10/hour soft limit |
| Gemini | only when direct parsing fails; a few requests/day worst case | free tier (~10 RPM / ~1,500 RPD) |
| Storage | `logs.txt` ≤ 60k lines (~12 days) | negligible |

## 12. After GA6 closes (2026-12-20 23:59 IST)

```bash
gh workflow disable watch.yml    --repo 23f2003773/ga6-night-chart
gh workflow disable watchdog.yml --repo 23f2003773/ga6-night-chart
gh secret delete GEMINI_API_KEY  --repo 23f2003773/ga6-night-chart
```
The watchdog already goes idle automatically at the close date; disabling is for tidiness.

## 13. Verified behaviour (2026-12-12)

- 30 s cadence confirmed on GitHub: `12:00:33 → 12:01:04 → 12:01:34` and continuous runs since.
- Manual end-to-end run: success, exactly 30 s spacing, clean exit at the poll window.
- Gemini fallback tested twice: page text (4/4 values) and a chart image only (6/6 bar values).
- Watchdog tested: fresh → “healthy”, stale → dispatch, score 1 → idle, missing status → dispatch.
- Dashboard tested in headless Chromium: status renders, “View log” loads all lines, no console errors.
- Secret-leak scan of public `logs.txt`: 0 occurrences of token or email.
- **All three endpoints authenticated with the stored credentials** (live, 2026-12-12):
  - `GET /night-chart-status` → `200 {"active":false,"score":0,...}`
  - `GET /questionData` → `404 {"error":"No chart is currently available."}` (not `403 Unauthorized`)
  - `POST /night-chart-submit` → `403 {"error":"No chart is currently available."}`
    (authenticated; rejected only because the window is closed — not “Sign in again.”)
- Public repo scan: 0 occurrences of the student email, quizSign or API key in tracked files.

## 14. Known limitations

- **Hand-off gap:** ~30–60 s every ~6 h while a new job boots. A window would have to open and
  close inside that gap to be missed (not how this question behaves).
- **Cron punctuality:** GitHub may delay scheduled runs under load; absorbed by the ~2 h overlap
  and the watchdog.
- **Value precision:** bar heights can be ambiguous in an image; direct parsing is always tried
  first, so the image path is a last resort.
- **Token lifetime:** the quizSign has worked all day despite its nominal Google `exp`; if it ever
  stops, status returns errors and the dashboard shows it immediately.

## 2026-12-13: AWS primary, kill switch, notifications, tests

Setup from scratch: [README.md](README.md) (people), [AGENTS.md](AGENTS.md) (agents), [deploy/aws/README.md](deploy/aws/README.md) (server).

- **Primary watcher:** AWS server, systemd unit `ga6-watch` (`~/ga6-night-chart`, secrets in `~/ga6-night-chart.env`, mode 600).
  `status.json` has `"host": "aws"`. GitHub Actions is a standby backup: each run queues its successor, and it only
  polls when the AWS status is more than 15 min old (`STANDBY=1`).
- **Kill switch:** `control.json` (`{"paused": true|false}`). Both watchers read it before every 30 s check. While it's
  paused: no exam requests, no submissions, and a heartbeat every ~7.5 min. Flip it from the website (fine-grained token
  with Contents: Read and write on this repo) or by editing `control.json` on GitHub.
- **Notifications:** `events.json` (last 60 events), pushed immediately. The dashboard shows the feed and pops a browser
  notification with a beep for each new event while the page is open.
- **LLM fallback:** Claude Code CLI (subscription token) first, then Gemini. Claude gets a throwaway HOME and a minimal
  env, can only `Read(./chart.png)`, and its answer is sanitised (D-codes, 0 <= value < 1e9, plain assignment ids).
- **Leak guards:** log redaction by value and by token shape; every commit's added lines are scanned and a
  secret-bearing change is discarded; `publish()` refuses a report that looks like it carries a secret.
- **Tests:** `python tests/test_watcher.py [--live]` (fake GA6 + GitHub server, decoy secrets only; 39 checks).
