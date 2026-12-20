#!/usr/bin/env bash
# Scratch: print one line each time another simulated conversation completes.
cd /c/Users/Sherry/Documents/Convergent_AI || exit 1
OUT="/c/Users/Sherry/Documents/Convergent_AI/.runall-status.log"
RUNS=".run21-a10-long.log"
prev="$(cat .tmp-progress.last 2>/dev/null)"
while true; do
  f=""; for r in $RUNS; do [ -f "$r" ] && f="$r"; done
  if [ -n "$f" ]; then
    cur="$(grep -ao '[0-9]*/[0-9]* completed' "$f" | tail -1)"
    key="$f $cur"
    if [ -n "$cur" ] && [ "$key" != "$prev" ]; then
      echo "${f#.}: $cur"; prev="$key"; echo "$prev" > .tmp-progress.last
    fi
    t="$(grep -a 'total, ' "$f" | tail -1)"
    if [ -n "$t" ] && ! grep -qF "$f $t" .tmp-progress.done 2>/dev/null; then
      echo "${f#.} FINISHED: $t"; echo "$f $t" >> .tmp-progress.done
    fi
  fi
  if grep -qE "ALL DONE|did not register|build failed" "$OUT" 2>/dev/null; then
    echo "battery ended: $(grep -E 'ALL DONE|did not register|build failed' "$OUT" | tail -1)"; exit 0
  fi
  sleep 5
done
