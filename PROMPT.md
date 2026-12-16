# Prompt: give this to your AI agent

Copy everything in the box below into an AI coding agent that can run shell commands (Claude
Code, Codex CLI, Cursor agent, and so on). Start it in an empty folder on your computer. The
agent sets everything up from start to end, and **asks you for each credential only when it
needs it**. Paste the value into the chat when asked.

What it will ask for, in this order (have these ready):

| # | It asks for | Where you get it | Needed? |
|---|---|---|---|
| 1 | GitHub login: run `gh auth login` yourself, **or** paste a classic token with scopes `repo`, `workflow` | https://github.com/settings/tokens | yes |
| 2 | Your GA6 token line (`email=...&quizSign=...&questionId=...`) | the console snippet below, run on the signed-in GA6 page | yes |
| 3 | Gemini API key | https://aistudio.google.com/apikey | optional |
| 4 | Server public IP + the `.pem` key (a file path, or paste its contents) | AWS EC2 → Launch instance (Ubuntu, t3.micro, SSH from My IP) | only for AWS |
| 5 | Fine-grained GitHub token, **Contents: Read and write** on the new repo only | GitHub → Settings → Developer settings → Fine-grained tokens | only for AWS |
| 6 | Claude token (`claude setup-token` output) | run `claude setup-token` on your laptop | optional, AWS |

**Getting your GA6 token (item 2):** open the GA6 exam page and sign in, press **F12** → **Console**
(Chrome may ask you to type `allow pasting` first), paste this and press Enter:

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

Paste the printed line when the agent asks. It is your login for this question: share it only
with your agent.

---

```text
You are setting up and verifying my GA6 "The chart without a CSV" watcher (IIT Madras TDS,
question q-night-chart-server) from start to end, using the public template repo
https://github.com/23f2003773/ga6-night-chart .

FIRST, read these files from that repo completely and follow them exactly:
  - AGENTS.md            (gated runbook: do the steps in order, run every "Verify", never skip one)
  - README.md            (context, troubleshooting)
  - deploy/aws/README.md (only if I choose the AWS server)
Fetch them with: curl -fsSL https://raw.githubusercontent.com/23f2003773/ga6-night-chart/main/<file>

HOW TO WORK
1. Before you start, ask me two things in ONE message:
   a) the repo name to create (default: ga6-night-chart), and
   b) "Actions only" or "AWS server + Actions backup" (recommended: AWS).
2. Then go through AGENTS.md sections 2 -> 5 in order. After each step, show me a one-line result
   (e.g. "Step 4: repo created, PUBLIC ✓") and continue on your own. Do not stop to ask whether
   to continue: stop only when you need a credential from me or when a Verify fails twice.
3. If a Verify fails, read the error, fix the cause (use README.md "Troubleshooting"), and retry
   once. If it fails again, stop and show me the exact command and output.

CREDENTIALS: I will paste them in this chat when you ask
- Ask for each credential ONLY at the step that needs it, one per message. Say exactly what it
  is, where I get it (link/clicks), and which permissions it needs. Never ask for one in advance
  "just in case".
- The moment I paste one, save it to a private file without printing it, then refer only to
  the file. Never repeat its value back to me.
    mkdir -p ~/.ga6-secrets && chmod 700 ~/.ga6-secrets
    file per secret, chmod 600: gh_token, ga6_query, gemini_key, push_token, claude_token, server.pem (chmod 400)
- For my GA6 token, ask me to run the console snippet from AGENTS.md section 3 on the signed-in
  GA6 page, and give me that snippet in your message. I will paste the printed line
  (email=...&quizSign=...&questionId=...). If I paste a full URL, keep only the part after "?".
  Add "&questionId=q-night-chart-server" if it is missing. If it later returns HTTP 401/403, ask
  me to sign in to GA6 again and rerun the snippet.
- Pass secrets only through stdin or files, for example:
    gh auth login --with-token < ~/.ga6-secrets/gh_token
    gh secret set GA6_QUERY --repo "$REPO" < ~/.ga6-secrets/ga6_query
    ssh ... 'cat > file' < ~/.ga6-secrets/push_token
  Never put a secret in a command argument, a commit, a log, the dashboard, README, or any repo
  file. The repo is PUBLIC.
- Check that each credential works right after I give it (gh auth status; GA6 link -> HTTP 200 on
  /night-chart-status; ssh login; git push --dry-run -> "push ok"). If it fails, tell me exactly
  what is wrong (expired, wrong scope, wrong repo) and ask for a new one.
- My email and quizSign are secrets too: never print them and never write them to logs.

NON-NEGOTIABLE RULES (from AGENTS.md section 0)
- Keep CHECK_SECONDS=30. Never force-push main. Never delete README.md (the grader needs
  README.md + report.json + extract.txt in the same commit). The repo stays public.
- Don't pause or stop the watcher before GA6 closes (2026-12-20 23:59:59 IST) unless I ask.
- Ask me before anything costly or irreversible that this prompt does not already cover.

FINISH (AGENTS.md 5.3)
- Run check.sh; it must say HEALTHY. If AWS: status.json must show "host": "aws".
- Delete ~/.ga6-secrets/ga6_query and any secret files you no longer need (keep nothing on
  disk that the watcher does not use). Tell me which ones you deleted.
- Give me a short final report: repo URL, dashboard URL, which host is primary, current status
  line from the log, and the exact command for refreshing an expired chart link.
```

---

**After setup**, to check on it later, give the agent:

```text
Read https://raw.githubusercontent.com/23f2003773/ga6-night-chart/main/AGENTS.md section 6 and
check my watcher repo <owner/name>: run check.sh, look in the logs for any chart opening,
submission, score or error, and fix anything that is not HEALTHY. Ask me for a credential only if
a fix needs one (e.g. an expired GA6 token: give me the console snippet from AGENTS.md section 3) and never print it back.
```
