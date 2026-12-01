#!/bin/bash
# Demo for SILK_SSA_SKIP: builds css-layout-first-bench with silkc-ssaskip under several skip sets.
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
C=$S/bin/silkc-ssaskip; STD=$S/wt/ssaskip/stdlib; P=css-layout-first-bench
exec 9>$S/heavy.lock; flock -x 9
export PATH=$S/bin:$PATH SILK_CLANG=/root/.silk/toolchains/0.1.0-dev.109+17bfab96ada9/lib/silk/llvm/bin/clang
cd $S/mods
mkdir -p $S/ssaskip-demo
b() { # tag cache skip
  rm -rf build/wasm32-wasip1/release/$P.wasm*
  t0=$(date +%s.%N)
  if [ "$3" = "-" ]; then env -u SILK_SSA_SKIP $C build -p $P --target wasm32-wasip1 --release --backend direct --stdlib $STD --ignore-silk-version --cache-dir $2 --progress never > $S/ssaskip-demo/$1.log 2>&1
  else SILK_SSA_SKIP=$3 $C build -p $P --target wasm32-wasip1 --release --backend direct --stdlib $STD --ignore-silk-version --cache-dir $2 --progress never > $S/ssaskip-demo/$1.log 2>&1; fi
  rc=$?; t=$(echo "$(date +%s.%N)-$t0"|bc)
  if [ $rc = 0 ]; then cp build/wasm32-wasip1/release/$P.wasm $S/ssaskip-demo/$1.wasm
    out=$(wasmtime run --dir / -W max-wasm-stack=8388608 $S/ssaskip-demo/$1.wasm --runs 1 2>&1); rrc=$?
    echo "$1 skip=$3 build rc=0 ${t}s sha=$(sha256sum $S/ssaskip-demo/$1.wasm|cut -c1-12) size=$(stat -c%s $S/ssaskip-demo/$1.wasm) run rc=$rrc trap=$(echo "$out"|grep -c 'trap') medians=$(echo "$out"|grep -c 'median')"
  else echo "$1 skip=$3 build rc=$rc ${t}s"; tail -3 $S/ssaskip-demo/$1.log; fi
}
rm -rf $S/cache-ssk-a $S/cache-ssk-b
b unset $S/cache-ssk-a -
b rotate $S/cache-ssk-b rotate
b warm-rotate-in-unset-cache $S/cache-ssk-a rotate
b warm-unset-in-unset-cache $S/cache-ssk-a -
b bogus $S/cache-ssk-b bogusname
