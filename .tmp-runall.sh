#!/usr/bin/env bash
# Scratch: full Section 0 regression battery, one worker at a time.
cd /c/Users/Sherry/Documents/Convergent_AI/backend || exit 1
npm run build > ../.runall-build.log 2>&1 || { echo "build failed"; exit 1; }

start_worker() { # $1 = true|false, $2 = log
  SECTION_0_ENABLED=$1 node dist/agent.js start --simulation > "$2" 2>&1 &
  WPID=$!
  for i in $(seq 1 60); do grep -q "registered worker" "$2" && break; sleep 2; done
  grep -q "registered worker" "$2" || { echo "worker did not register ($2)"; exit 1; }
  WINPID=$(ps -p $WPID | awk 'NR==2{print $4}')
  echo "worker flag=$1 winpid=$WINPID"
}
stop_worker() { taskkill //PID $WINPID //T //F > /dev/null 2>&1; sleep 3; echo "worker $WINPID stopped"; }
sim() { # $1 = scenarios file, $2 = log
  LK_SOURCE=skills lk agent simulate text --legacy-auth --agent-name ailana --scenarios "$1" \
    --samples 3 --pass-rate 1.0 --concurrency 1 > "$2" 2>&1
  echo "$(basename $2): exit=$? | $(grep -E 'total, ' $2 | tail -1)"
}

start_worker true ../.worker-final-on.log
sim scenarios/section0.yaml          ../.run13-section0-A.log
sim scenarios/section0.yaml          ../.run14-section0-B.log
sim scenarios/tracks_regression.yaml ../.run15-tracks-on.log
sim scenarios/scenarios_proposed.yaml ../.run16-proposed.log
sim scenarios/section0_stress.yaml   ../.run17-stress.log
stop_worker

start_worker false ../.worker-final-off.log
sim scenarios/tracks_regression.yaml ../.run18-tracks-off.log
stop_worker
echo "ALL DONE"
