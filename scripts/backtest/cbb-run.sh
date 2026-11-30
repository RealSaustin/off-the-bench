#!/bin/bash
# usage: runcbb.sh tag n [--set ...]
cd /workspace/propedge
tag=$1; n=$2; shift 2
for i in 0 1 2 3 4 5; do BT_SPORT=cbb npx tsx scripts/backtest/cbb.ts --n $n --from 20251117 --to 20251207 --shard $i/6 --out .cache/cbbbt/$tag-$i.json "$@" > .cache/cbbbt/$tag-$i.log 2>&1 & done
wait
npx tsx scripts/backtest/cbbReport.ts .cache/cbbbt/$tag-?.json ${REPORT:+--json $REPORT} > .cache/cbbbt/$tag.report.json
echo done $tag
