#!/bin/bash
# usage: sweep.sh name "--set A=1 --set B=2" name2 "..." ...
while [ $# -gt 1 ]; do
  tag=$1; sets=$2; shift 2
  node scripts/backtest/go.mjs --tag $tag --n 500 --stride 1 --shards ${SHARDS:-8} $sets > logs/bt-$tag.log 2>&1
  npx tsx scripts/backtest/line.ts $tag >> logs/sweep.txt 2>&1
done
echo SWEEPDONE >> logs/sweep.txt
