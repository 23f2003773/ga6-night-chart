# AGENTS.md: runbook for AI agents

You are setting up or operating the GA6 "chart without a CSV" watcher for a student. Follow
these steps **in order**. Each step has a **Verify** line: do not continue until it passes. If a
step fails twice, stop and report the exact command and its output to the user.

Read [README.md](README.md) once for context. This file is its gated form. A ready-to-paste
prompt that starts an agent on this runbook is in [PROMPT.md](PROMPT.md).

---

## 0. Rules (never break these)

1. **Credentials come from the user, on request.** Ask for each one only at the step that
   needs it, one per message: say what it is, where to get it, and which permissions it needs.
   The user pastes it in the chat. Never guess or invent one, and never ask in advance.
2. **Store each credential right away, and never show it again.** Write it to its own file in
   `~/.ga6-secrets/` (dir 700, files 600, `.pem` 400). Never echo it back, and never put it in a
   command argument, commit, log, repo file or the dashboard. Pass it through stdin or files
   (`gh secret set X < file`, `gh auth login --with-token < file`). Check secrets by *name*
   only (`gh secret list`). The student's email and `quizSign` count as secrets.
   Credential files: `gh_token`, `ga6_query`, `gemini_key`, `push_token`, `claude_token`,
   `server.pem`.
3. **Keep `CHECK_SECONDS=30`.** Don't change the poll cadence.
4. **Never force-push `main`** and never rewrite history. The watcher commits every ~7.5 min. If
   a push is rejected, use `git pull --rebase` and push again.
5. **Don't delete `README.md`, `dump_chart.py` or `extract.txt` generation.** The grader needs
   `README.md` + `report.json` + `extract.txt` in the same commit.
6. **Don't stop or pause the watcher before GA6 closes (2026-12-20 23:59:59 IST)** unless the
   user asks or you are applying a fix. When you restart, restart right away.
7. The repo must stay **public**. The grader opens the permalink.
8. Ask before outward or irreversible actions that the user did not request: creating repos,
   deleting secrets, disabling workflows, creating cloud servers.

## 1. Decide the mode

```bash
gh auth status && gh api user -q .login
```

* The user has **an existing watcher repo** and wants a check or a fix → go to **section 6 (Operate)**.
* The user wants **a new setup** → do sections 2–5 in order.

Record these values (ask the user if they're unknown): `OWNER` (GitHub login), `NAME` (repo
name, default `ga6-night-chart`), and whether to use an **AWS server** (recommended) or
**Actions only**.

## 2. Preflight

```bash
git --version && python3 --version && curl --version | head -1 && gh --version | head -1 && gh auth status
```

**Verify:** every command succeeds and `gh auth status` says "Logged in". If `gh` is not logged
in, ask the user either to run `gh auth login` themselves, or to paste a classic token with
scopes `repo` + `workflow` (https://github.com/settings/tokens). Save the token to
`~/.ga6-secrets/gh_token`, then run `gh auth login --with-token < ~/.ga6-secrets/gh_token` and
check `gh auth status` again.

## 3. Get and test the GA6 link

Ask the user to run this in the browser console on the GA6 exam page (signed in; **F12 →
Console**; Chrome may first ask them to type `allow pasting`) and to paste the printed line here:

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

The line is `email=...&quizSign=...&questionId=q-night-chart-server`. If the user pastes a full
URL instead, keep only the part after `?`. Add `&questionId=q-night-chart-server` if it is missing.
Save it to `~/.ga6-secrets/ga6_query` without printing it. If the snippet says "not found", the
page has not loaded or the user is not signed in: ask them to reload, sign in and run it again.
Fallback while a chart is open: right-click **Open your chart** → Copy link address.
Then test it:

```bash
mkdir -p ~/.ga6-secrets && chmod 700 ~/.ga6-secrets      # ga6_query written there, chmod 600
curl -s -o /dev/null -w "HTTP %{http_code}\n" -A ga6-night-chart-watcher \
  "https://exam.sanand.workers.dev/night-chart-status?$(cat ~/.ga6-secrets/ga6_query)"
```

**Verify:** `HTTP 200`. On `401`/`403`, tell the user the link expired: they must sign in to the
exam site again and paste a fresh link. Never print the value.

## 4. Create the repo (Actions watcher + dashboard)

Run exactly these blocks. Each block depends on the one before it.

```bash
OWNER=$(gh api user -q .login); NAME=${NAME:-ga6-night-chart}; REPO="$OWNER/$NAME"
gh repo view "$REPO" >/dev/null 2>&1 && echo "EXISTS: ask the user before reusing $REPO" || echo "free: $REPO"
```

**Verify:** `free: ...`. If the repo exists, ask the user whether to use another `NAME` or operate
that repo instead (section 6).

```bash
cd ~ && git clone --depth 1 https://github.com/23f2003773/ga6-night-chart.git "$NAME" && cd "$NAME" && rm -rf .git
: > logs.txt; echo '[]' > events.json
printf '{"paused": false, "by": "setup", "at": "%s"}\n' "$(date -u +%FT%TZ)" > control.json
rm -f status.json report.json extract.txt
sed -i "s#23f2003773/ga6-night-chart#$REPO#g" app.js check.sh
grep -c "$REPO" app.js check.sh
```

**Verify:** both counts are ≥ 1, and `grep -rn "23f2003773/ga6-night-chart" app.js check.sh`
prints nothing.

```bash
git init -b main && git config user.name "$OWNER" && git config user.email "$OWNER@users.noreply.github.com"
git add -A && git commit -qm "GA6 night-chart watcher" && gh repo create "$REPO" --public --source . --push
```

**Verify:** `gh repo view "$REPO" --json visibility -q .visibility` prints `PUBLIC`.

```bash
gh secret set GA6_QUERY --repo "$REPO" < ~/.ga6-secrets/ga6_query
gh secret list --repo "$REPO"
```

**Verify:** `GA6_QUERY` is listed. Then ask the user whether they want the optional free Gemini
fallback. If yes, ask for the key (https://aistudio.google.com/apikey), save it to
`~/.ga6-secrets/gemini_key`, and run `gh secret set GEMINI_API_KEY --repo "$REPO" < ~/.ga6-secrets/gemini_key`.

```bash
gh api -X POST "repos/$REPO/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null 2>&1 || true
sleep 60; gh api "repos/$REPO/pages" -q .html_url
```

**Verify:** a URL is printed (the dashboard). The first Pages build can take a few minutes.

```bash
gh workflow enable watch.yml --repo "$REPO" 2>/dev/null; gh workflow enable watchdog.yml --repo "$REPO" 2>/dev/null
gh workflow run watch.yml --repo "$REPO" -f poll_seconds=90
sleep 20; RID=$(gh run list --repo "$REPO" --workflow watch.yml --limit 1 --json databaseId -q '.[0].databaseId')
gh run watch "$RID" --repo "$REPO" --exit-status; gh run view "$RID" --repo "$REPO" --log | grep -E "no chart open|chart open|error" | tail -5
```

**Verify:** the run succeeds and the log shows `no chart open` lines about 30 s apart (or
`chart open`). `GA6_QUERY secret is missing` → redo the secret block. `HTTP 401/403` → redo
section 3.

```bash
gh workflow run watch.yml --repo "$REPO"     # the real self-chaining watcher
```

**Verify:** after ~1 min, `gh run list --repo "$REPO" --workflow watch.yml --limit 3` shows one run
`in_progress` (and later one `pending`, its queued successor).

For **Actions only**, skip to section 5.3.

## 5. AWS primary (if chosen)

### 5.1 Server access

Ask the user to create the EC2 instance (Ubuntu, t3.micro, SSH from their IP; see
[deploy/aws/README.md](deploy/aws/README.md), Step 1). Then ask for the public IP, and for the
`.pem` key as a file path or its pasted contents. Copy or save the key to
`~/.ga6-secrets/server.pem`.

```bash
HOST=ubuntu@<ip>; KEY=~/.ga6-secrets/server.pem; chmod 400 "$KEY"
ssh -o StrictHostKeyChecking=accept-new -i "$KEY" "$HOST" 'lsb_release -ds; free -m | head -2'
```

**Verify:** prints the OS and memory.

### 5.2 Install on the server

Run Steps 2, 4 and 6 of [deploy/aws/README.md](deploy/aws/README.md) over ssh, in order (skip
the swap commands if `swapon --show` already lists swap). For the secrets:

* Ask the user for a fine-grained token (Step 3: Contents read+write, this repo only), and save
  it to `~/.ga6-secrets/push_token`. Optionally ask for the Claude token (`claude setup-token`)
  and save it to `~/.ga6-secrets/claude_token`.
* Write each value into the server's env file over stdin. Never put it in the ssh command line.
  The helper below sets one key; use it for `GA6_QUERY`, `GH_PUSH_TOKEN` and, if given,
  `CLAUDE_CODE_OAUTH_TOKEN` and `GEMINI_API_KEY`:
  ```bash
  setenv(){ ssh -i "$KEY" "$HOST" "umask 077; V=\$(cat); E=~/ga6-night-chart.env; grep -v '^$1=' \$E > \$E.new; printf '%s=%s\n' '$1' \"\$V\" >> \$E.new; mv \$E.new \$E; chmod 600 \$E" < "$2"; }
  setenv GA6_QUERY ~/.ga6-secrets/ga6_query
  setenv GH_PUSH_TOKEN ~/.ga6-secrets/push_token
  ```
* Set `GITHUB_REPOSITORY=$REPO` in the env file (not secret, so `sed -i` is fine).

**Verify, in order:**
1. `.venv/bin/python -c ...` prints `chromium ok`.
2. The push dry-run prints `push ok`.
3. `systemctl is-active ga6-watch` → `active`, and `tail -5 ~/ga6-night-chart.out` shows
   `no chart open` lines about 30 s apart.
4. Within ~8 min: `curl -s https://raw.githubusercontent.com/$REPO/main/status.json` shows
   `"host": "aws"`.

### 5.3 Finish

```bash
bash check.sh        # in ~/$NAME
rm -f ~/.ga6-secrets/ga6_query ~/.ga6-secrets/push_token ~/.ga6-secrets/claude_token ~/.ga6-secrets/gemini_key
# keep server.pem (needed to reach the server) and gh_token only if the user wants; ask
```

**Verify:** the verdict is **HEALTHY**. Report to the user: the dashboard URL, the repo URL,
which host is primary, and how to refresh the link (README section 7).

## 6. Operate an existing watcher

```bash
REPO=<owner/name>; curl -fsSL "https://raw.githubusercontent.com/$REPO/main/check.sh" | REPO="$REPO" bash
```

Then act on what it shows:

| check.sh shows | Do |
|---|---|
| HEALTHY | nothing; report status and the time until close |
| score ≥ 1 | solved; tell the user. The watcher stops itself |
| status stale, host aws | ssh: `systemctl status ga6-watch`, `tail -50 ~/ga6-night-chart.out`; `sudo systemctl restart ga6-watch` |
| status stale, Actions only | `gh workflow run watch.yml --repo "$REPO"` |
| `HTTP 401/403` / `auth_error` | link expired → ask the user to sign in to GA6 again and rerun the console snippet (section 3), then `gh secret set GA6_QUERY --repo "$REPO" < ~/.ga6-secrets/ga6_query` and, on AWS, `setenv GA6_QUERY ...` (5.2) + `sudo systemctl restart ga6-watch` |
| `push failed` on the server | `GH_PUSH_TOKEN` expired → ask for a new fine-grained token, `setenv GH_PUSH_TOKEN ...`, restart |
| no runs and no AWS | `gh workflow enable watch.yml --repo "$REPO"`; then dispatch |
| paused (`control.json`) | ask the user before un-pausing |

After any fix, run check.sh again. **Verify:** HEALTHY.

## 7. Changing code

1. Edit in a clone, and run the tests on a copy:
   `PY=$PWD/.venv/bin/python; rm -rf /tmp/t && cp -r . /tmp/t && (cd /tmp/t && $PY tests/test_watcher.py)`.
   **Verify:** `60/60 passed`. Chromium needs `install-deps`: run it on the server if your machine
   lacks sudo.
2. Before committing, scan for leaks:
   `git diff --cached | grep -nE "quizSign=|github_pat_|ghp_|sk-ant-|AIza|@[a-z0-9.-]+\.(com|in)"`.
   **Verify:** no output.
3. `git pull --rebase && git push` (never force).
4. On the server: `cd ~/ga6-night-chart && git pull --rebase && sudo systemctl restart ga6-watch`.
   Actions picks up the change on its next run.

## 8. After GA6 closes

Ask the user first, then run README section 9 (disable the workflows, delete the secrets, stop
the service, remove the env file).
