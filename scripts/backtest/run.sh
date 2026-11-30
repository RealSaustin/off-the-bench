#!/bin/bash
# usage: run.sh tag [--set ...]  (stride 1, 500 sims, 3 shards) then prints the summary split at 2026-01-15
tag=$1; shift
node scripts/backtest/go.mjs --tag $tag --n 500 --stride 1 --shards 3 "$@" > logs/bt-$tag.log 2>&1
npx tsx scripts/backtest/summ.ts $tag 20260201 > logs/bt-$tag.txt 2>&1
echo finished $tag
