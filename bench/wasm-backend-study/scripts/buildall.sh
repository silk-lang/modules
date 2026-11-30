#!/bin/bash
# buildall.sh OUTDIR PKG... : builds each package for wasm32-wasip1 release with both backends.
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
export PATH=$S/bin:/root/.silk/bin:$PATH
out=$1; shift; mkdir -p $out
cd /home/user/modules
for p in "$@"; do for b in direct llvm; do
  t0=$(date +%s.%N)
  silk build -p $p --target wasm32-wasip1 --release --backend $b --progress plain > $out/$p.$b.log 2>&1; rc=$?
  t1=$(date +%s.%N)
  [ $rc = 0 ] && cp build/wasm32-wasip1/release/$p.wasm $out/$p.$b.wasm
  printf "%s %s rc=%s %.2fs\n" $p $b $rc $(echo "$t1-$t0"|bc)
done; done
