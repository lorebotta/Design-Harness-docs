#!/usr/bin/env bash
# Run one check; if it fails, put its last lines where anyone can read them:
# the full log on GitHub is only for people who are signed in.
set -uo pipefail
log="$(mktemp)"
bash -eo pipefail -c "$1" 2>&1 | tee "$log"
code=${PIPESTATUS[0]}
if [ "$code" -ne 0 ]; then
  lines="$(grep -E '✖|not ok|Error|error|panicked|expected|actual|left:|right:' "$log" | head -40; tail -n 30 "$log")"
  lines="${lines//'%'/%25}"; lines="${lines//$'\r'/}"
  echo "::error::${lines//$'\n'/%0A}"
fi
exit "$code"
