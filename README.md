# GA6 Night Chart: unattended watcher

An agent for the IIT Madras TDS GA6 question **"The chart without a CSV"**
(`q-night-chart-server`). The question's chart opens at unpredictable hours, and its status page
checks every **30 seconds**. This watcher checks on the same 30-second schedule, day and night,
with no laptop needed. When the chart opens it:

1. opens `/questionData` in headless Chromium (Playwright),
2. reads every plotted value, whatever the chart type (line, bar, ...) and whatever labels it uses,
   in layers: chart-library data (Chart.js / Plotly / ECharts / Highcharts, SVG/D3, inline scripts,
   JSON/CSV responses), then hover tooltips (DOM and canvas-drawn), then the screenshot + page text
   read by an AI (Claude Code CLI, then Gemini with a model picked from your key's model list),
3. writes `report.json` (`{"assignment": "...", "values": {"D01": 12345, ...}}`) plus `extract.txt`,
4. commits and pushes them, then submits the **commit permalink** to the grader,
5. retries every 2 minutes for as long as the chart stays open, and stops at a full mark. A failed or
   incomplete read commits a redacted `diagnostics/` bundle (page text, chart HTML, JSON/CSV
   responses, screenshot); it is refused if the email or quizSign survives redaction.

Live dashboard for this copy: **https://23f2003773.github.io/ga6-night-chart/**

> **Easiest way: let an AI agent do it.** Paste the prompt from **[PROMPT.md](PROMPT.md)** into
> Claude Code, Codex or a similar agent. It follows **[AGENTS.md](AGENTS.md)** from start to end
> and asks you for each credential (GitHub login, chart link, optional keys) at the step that
> needs it.

---

## Contents

1. [How it fits together](#1-how-it-fits-together)
2. [What you need](#2-what-you-need)
3. [Get your GA6 link (GA6_QUERY)](#3-get-your-ga6-link-ga6_query)
4. [Set up your own copy on GitHub (Actions + dashboard)](#4-set-up-your-own-copy-on-github)
5. [Optional, recommended: always-on AWS server](#5-optional-recommended-always-on-aws-server)
6. [Check that it works](#6-check-that-it-works)
7. [Day-to-day use](#7-day-to-day-use)
8. [Troubleshooting](#8-troubleshooting)
9. [After GA6 closes](#9-after-ga6-closes)
10. [Security rules](#10-security-rules)
11. [Files](#11-files)

---

## 1. How it fits together

```
 AWS server (primary, optional)          GitHub Actions (standby / only watcher)
 systemd unit "ga6-watch"                watch.yml: ~5h50m jobs, each queues the next
        │  every 30 s                           │ polls only if AWS status is >15 min old
        ▼                                       ▼
   GET /night-chart-status ──active──▶ Chromium reads chart ──▶ report.json ──▶ commit
        │                                                            │
        │ every ~7.5 min: logs.txt + status.json + events.json        ▼
        └────────────────────────────▶  GitHub repo (public)  ──▶ POST permalink to grader
                                                │
                                   GitHub Pages dashboard (index.html + app.js)
                                   status · full log · alerts · kill switch (control.json)
```

* **Without a server**, GitHub Actions alone does the job: each run polls for ~5 h 50 m and
  queues its successor first, so coverage never stops. The `ga6-watchdog` workflow restarts the
  chain if `status.json` is more than 35 min old.
* **With a server** (section 5), the server is the primary watcher and Actions waits on standby.
  We added this because GitHub's cron trigger proved unreliable: one night it never fired at all.
* **Kill switch:** `control.json` → `{"paused": true}`. Both watchers read it every tick.

## 2. What you need

| Item | Why | Get it |
|---|---|---|
| GitHub account | repo, Actions, Pages | https://github.com/signup |
| `gh` CLI, logged in | every command below | https://cli.github.com → `gh auth login` |
| `git`, `python3` (3.10+), `curl` | clone, scripts | `sudo apt install -y git python3 python3-venv curl` |
| Your GA6 chart link | the secret `GA6_QUERY` | section 3 |
| *(optional)* Gemini API key | free LLM fallback on Actions | https://aistudio.google.com/apikey |
| *(optional)* Linux server (e.g. AWS t3.micro, Ubuntu) | always-on primary | section 5 |

Check the tools first. All of these must print a version or "Logged in":

```bash
git --version && python3 --version && curl --version | head -1 && gh --version | head -1 && gh auth status
```

## 3. Get your GA6 link (GA6_QUERY)

The easiest way is a one-line script in the browser console on the exam page:

1. Open the GA6 exam page and **sign in**, then wait until the questions have loaded.
2. Press **F12** (Mac: **Cmd+Option+J**) and open the **Console** tab.
3. Paste this snippet and press Enter. Chrome may first ask you to type `allow pasting`:

```js
(() => {
  const a = [...document.querySelectorAll('a[href]')]
    .find(a => /questionData/.test(a.href) && /quizSign=/.test(a.href) && /q-night-chart-server/.test(a.href));
  if (!a) return console.warn('Chart link not found: open the GA6 page, sign in, wait for the questions to load, run again.');
  const q = a.href.split('?')[1];
  copy(q);                      // DevTools helper: puts it on your clipboard
  console.log(q);
})();
```

4. It prints one line, `email=...&quizSign=...&questionId=q-night-chart-server`, and copies it to
   your clipboard. **That line is `GA6_QUERY`.** It works even while no chart is open, because the
   page always contains the hidden "Open your chart" link.

Fallback: when a chart is open, right-click **Open your chart** → **Copy link address** and take
everything after the `?`.

Keep it secret: it signs you in as yourself.

Test it without it showing on screen or in your shell history. Paste the line (or the full link) when asked:

```bash
read -rsp "Paste the chart link: " URL; echo; Q="${URL#*\?}"
curl -s -o /dev/null -w "HTTP %{http_code}\n" -A ga6-night-chart-watcher \
  "https://exam.sanand.workers.dev/night-chart-status?$Q"
```

`HTTP 200` means it works. `401`/`403` means sign in to the exam site again and copy a fresh link.
Keep this terminal open: section 4 uses `$Q`.

## 4. Set up your own copy on GitHub

Run these in the **same terminal** as section 3, one block at a time.

**4.1 Choose names**

```bash
OWNER=$(gh api user -q .login)       # your GitHub username
NAME=ga6-night-chart                 # repo name (any)
REPO="$OWNER/$NAME"; echo "$REPO"
```

**4.2 Make a clean copy that points at your repo**

```bash
git clone --depth 1 https://github.com/23f2003773/ga6-night-chart.git "$NAME"
cd "$NAME" && rm -rf .git
: > logs.txt                                             # empty activity log
echo '[]' > events.json                                  # empty alert feed
printf '{"paused": false, "by": "setup", "at": "%s"}\n' "$(date -u +%FT%TZ)" > control.json
rm -f status.json report.json extract.txt                # written by the watcher
sed -i "s#23f2003773/ga6-night-chart#$REPO#g" app.js check.sh   # dashboard + health check use your repo
grep -n "const REPO" app.js                              # must show your repo
```

Do **not** delete `README.md`: the grader requires `README.md`, `report.json` and `extract.txt`
in the same commit.

**4.3 Create the public repo and push**

```bash
git init -b main
git config user.name  "$OWNER"
git config user.email "$OWNER@users.noreply.github.com"
git add -A && git commit -qm "GA6 night-chart watcher"
gh repo create "$REPO" --public --source . --push
```

The repo **must be public**, because the grader opens your permalink.

**4.4 Add the secrets** (values go straight from your shell to GitHub and are never printed)

```bash
printf '%s' "$Q" | gh secret set GA6_QUERY --repo "$REPO"
gh secret set GEMINI_API_KEY --repo "$REPO"          # optional: paste the key at the prompt
gh secret list --repo "$REPO"                        # names only
```

**4.5 Turn on the dashboard (GitHub Pages from `main`, root)**

```bash
gh api -X POST "repos/$REPO/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null \
  || echo "Pages may already be on: check Settings → Pages"
echo "Dashboard: https://$OWNER.github.io/$NAME/"
```

**4.6 Start the watcher**

```bash
gh workflow enable watch.yml --repo "$REPO"; gh workflow enable watchdog.yml --repo "$REPO"
gh workflow run watch.yml --repo "$REPO" -f poll_seconds=90   # 90-second smoke test first
sleep 150; gh run list --repo "$REPO" --workflow watch.yml --limit 3
```

The smoke-test run should finish **success**. Its log (`gh run view <id> --repo "$REPO" --log`)
shows `no chart open` lines about 30 s apart. Then start the real chain:

```bash
gh workflow run watch.yml --repo "$REPO"
```

Each run queues the next one, so this keeps going on its own until GA6 closes.

## 5. Optional, recommended: always-on AWS server

Follow **[deploy/aws/README.md](deploy/aws/README.md)**. It covers making a server, installing,
the git push token, the systemd unit, the Claude fallback, and the link-update script. Once it
runs, `status.json` shows `"host": "aws"` and the Actions runs wait on standby automatically.
You don't need to change any workflow.

## 6. Check that it works

```bash
bash check.sh            # inside your clone; or REPO=owner/name bash check.sh
```

It prints the question countdown, `status.json` (age, host, score), the last log lines with the
measured cadence (~30 s), dashboard HTTP codes, Actions runs, the watchdog, the Pages build and the
secret names, then **HEALTHY** or **NEEDS ATTENTION**.

Full self-test, about 2 minutes. It needs Chromium's system libraries (`--with-deps` needs sudo):

```bash
python3 -m venv .venv && .venv/bin/pip install -q playwright
sudo .venv/bin/python -m playwright install-deps chromium && .venv/bin/python -m playwright install chromium
PY="$PWD/.venv/bin/python"; rm -rf /tmp/ga6-test && cp -r . /tmp/ga6-test && (cd /tmp/ga6-test && "$PY" tests/test_watcher.py); rm -rf /tmp/ga6-test
```

Expected last line: `36/36 passed`. The tests mock the exam server and GitHub, so they send
nothing real. `--live` adds a check that the Claude CLI resists prompt injection (needs
`CLAUDE_CODE_OAUTH_TOKEN`).

## 7. Day-to-day use

| Task | How |
|---|---|
| See status / full log / alerts | open the dashboard; "View log" shows every 30-second check |
| Pause everything (kill switch) | dashboard → connect a fine-grained token (Contents: read & write on this repo only) → **Pause**; or edit `control.json` on GitHub to `{"paused": true}` |
| Resume | same button, or set `"paused": false` |
| Link expired (`auth_error` alert, `HTTP 401/403`) | sign in to the exam again, copy a fresh link, then: Actions → `printf '%s' "$Q" \| gh secret set GA6_QUERY --repo "$REPO"`; server → `deploy/aws/ga6-set-link.sh` |
| Score | dashboard, or `status.json` → `score` (1 = solved; the watcher then stops) |

The dashboard updates when the watcher commits (every ~7.5 min), so a timestamp a few minutes
old is normal.

## 8. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `GA6_QUERY secret is missing` in a run | secret not set / wrong name | redo 4.4 |
| `status error` / `HTTP 401`/`403` in the log | link expired | section 7 → link expired |
| Dashboard red "No update for N min" | no watcher running | `gh workflow run watch.yml --repo "$REPO"`; on the server `sudo systemctl restart ga6-watch` |
| No Actions runs at all | workflows disabled (forks/new repos) | `gh workflow enable watch.yml --repo "$REPO"` |
| Dashboard 404 | Pages not on or still building | 4.5; `gh api repos/$REPO/pages/builds/latest` |
| Dashboard shows someone else's data | `app.js` still points at the original repo | redo the `sed` in 4.2, then commit and push |
| Kill switch says token rejected | token lacks Contents: read & write on this repo | create a fine-grained token for this repo only |
| `push failed` in the server log | `GH_PUSH_TOKEN` missing or expired | deploy/aws/README.md → step 4 |
| `could not extract assignment/values` | unknown chart format and the LLM failed | inspect `extract.txt` / run log; set `GEMINI_API_KEY` or the Claude token |
| `gemini fallback HTTP 429` | free-tier rate limit | retried on the next attempt |
| Tests: `exitCode=127` for Chromium | missing system libraries | `sudo .venv/bin/python -m playwright install-deps chromium` |

[OPERATIONS.md](OPERATIONS.md) covers more: architecture, data formats, the security model,
costs, and verified behaviour.

## 9. After GA6 closes

The close time (**2026-12-20 23:59:59 IST**) is hard-coded in `.github/workflows/watch.yml`
(stops queuing runs) and `deploy/aws/ga6-watch.service` (exits 21 Dec 00:30 IST). Change both
if you reuse this for another window. To tidy up afterwards:

```bash
gh workflow disable watch.yml --repo "$REPO"; gh workflow disable watchdog.yml --repo "$REPO"
gh secret delete GA6_QUERY --repo "$REPO"; gh secret delete GEMINI_API_KEY --repo "$REPO"
# server: sudo systemctl disable --now ga6-watch && rm ~/ga6-night-chart.env
```

## 10. Security rules

* The repo is public. **Never commit** `GA6_QUERY`, your email, `quizSign`, or any token.
  Secrets live only in Actions secrets and in `~/ga6-night-chart.env` (mode 600) on the server.
* Every log line is redacted, and the commit guard refuses any staged change that contains a
  secret. `tests/test_watcher.py` checks both.
* The LLM fallback gets only the screenshot. Claude runs with Read-only access to `chart.png`, an
  empty HOME, and no tokens in its environment.
* The dashboard token stays in your browser and is sent only to `api.github.com`, which the CSP
  enforces.
* Keep `CHECK_SECONDS=30`, the cadence the question itself uses.

## 11. Files

| File | Purpose |
|---|---|
| `dump_chart.py` | the watcher: poll → extract → publish → submit |
| `watchdog.py` | restarts the Actions chain if `status.json` goes stale |
| `.github/workflows/watch.yml` | Actions watcher (self-chaining, standby when AWS is live) |
| `.github/workflows/watchdog.yml` | 30-minute watchdog |
| `index.html`, `app.js`, `sw.js` | dashboard (status, log, alerts, kill switch) |
| `status.json`, `logs.txt`, `events.json` | written by the watcher (do not edit by hand) |
| `control.json` | kill switch |
| `report.json`, `extract.txt` | the answer and the reproducible script, written when the chart opens |
| `check.sh` | one-command health check |
| `tests/test_watcher.py` | 36 offline checks (+ `--live`) |
| `deploy/aws/` | systemd unit, env template, link-update script, server guide |
| `AGENTS.md` | step-by-step runbook for AI agents |
| `PROMPT.md` | copy-paste prompt that starts an agent on AGENTS.md |
| `OPERATIONS.md` | full operations manual |
| `skills/ga6-night-chart/` | Claude Code skill (`cp -r skills/ga6-night-chart ~/.claude/skills/`) |
