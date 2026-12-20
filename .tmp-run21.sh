#!/usr/bin/env bash
# Scratch: Run B only — section0.yaml, SECTION_0_ENABLED=true, 3 samples
cd /c/Users/Sherry/Documents/Convergent_AI/backend || exit 1
npm run build > ../.runall-build.log 2>&1 || { echo "build failed" >> ../.runall-status.log; exit 1; }
echo "build ok" >> ../.runall-status.log

SECTION_0_ENABLED=true node dist/agent.js start --simulation > ../.worker-run21.log 2>&1 &
WPID=$!
for i in $(seq 1 60); do grep -q "registered worker" ../.worker-run21.log && break; sleep 2; done
if ! grep -q "registered worker" ../.worker-run21.log; then
  echo "worker did not register" >> ../.runall-status.log; exit 1
fi
WINPID=$(ps -p $WPID | awk 'NR==2{print $4}')
echo "worker winpid=$WINPID" >> ../.runall-status.log

LK_SOURCE=skills lk agent simulate text --legacy-auth --agent-name ailana \
  --scenarios scenarios/.tmp-a10-long.yaml --samples 3 --pass-rate 1.0 --concurrency 1 \
  > ../.run21-a10-long.log 2>&1
EXIT=$?
TOTAL=$(grep -E 'total, ' ../.run21-a10-long.log | tail -1)
echo "run19-section0-C.log: exit=$EXIT | $TOTAL" >> ../.runall-status.log

taskkill //PID $WINPID //T //F > /dev/null 2>&1
sleep 3
echo "ALL DONE" >> ../.runall-status.log
