#!/usr/bin/env bash
# Give the AWS GA6 watcher a fresh "Open your chart" link, then (re)start it.
# The link is read silently and sent straight to the server: it never appears on screen or in chat.
set -euo pipefail
HOST="${GA6_HOST:?set GA6_HOST=ubuntu@<server-ip>}"; KEY="${GA6_KEY:?set GA6_KEY=/path/to/key.pem}"
read -rsp "Paste the line from the GA6 console snippet (or the full chart link; input hidden), then Enter: " URL; echo
Q="${URL#*\?}"
[[ "$Q" == *quizSign=* && "$Q" == *email=* ]] || { echo "No email/quizSign in that - rerun the console snippet on the signed-in GA6 page."; exit 1; }
[[ "$Q" == *questionId=* ]] || Q="$Q&questionId=q-night-chart-server"
printf '%s' "$Q" | ssh -i "$KEY" "$HOST" 'umask 077; Q=$(cat); E=~/ga6-night-chart.env
  code=$(curl -s -o /dev/null -w "%{http_code}" -A ga6-night-chart-watcher "https://exam.sanand.workers.dev/night-chart-status?$Q")
  if [ "$code" != 200 ]; then echo "GA6 rejected this link (HTTP $code) - sign in to GA6 again and rerun the console snippet."; exit 1; fi
  grep -v "^GA6_QUERY=" $E > $E.new; printf "GA6_QUERY=%s\n" "$Q" >> $E.new; mv $E.new $E; chmod 600 $E
  sudo systemctl restart ga6-watch; sleep 20; systemctl is-active ga6-watch; tail -3 ~/ga6-night-chart.out'
echo "Done. Dashboard: https://23f2003773.github.io/ga6-night-chart/"
