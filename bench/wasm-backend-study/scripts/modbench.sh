#!/bin/bash
# modbench.sh COMPILER STDLIB TAG [PKGS...]: builds the modules benchmarks for wasm32-wasip1 --release with
# --backend direct (BACKEND env overrides) using COMPILER and STDLIB, under the heavy lock, into
# $S/v/<pkg>.<TAG>.{wasm,cwasm}; prints cold build seconds and wasm size per package.
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
C=$(realpath "$1"); STD=$(realpath "$2"); tag=$3; shift 3
pkgs=${@:-crdt-bench font-parse-bench font-shape-bench css-layout-first-bench}
be=${BACKEND:-direct}
exec 9>$S/heavy.lock; flock -x 9
while pgrep -f "WasmCorpus.ts corpus" > /dev/null; do sleep 10; done
export PATH=$S/bin:$PATH SILK_CLANG=${SILK_CLANG:-/root/.silk/toolchains/0.1.0-dev.109+17bfab96ada9/lib/silk/llvm/bin/clang}; mkdir -p $S/v; cd $S/mods
for p in $pkgs; do
  rm -rf build/wasm32-wasip1/release/$p.wasm* $S/cache-mb-$tag
  t0=$(date +%s.%N)
  $C build -p $p --target wasm32-wasip1 --release --backend $be --stdlib $STD --ignore-silk-version --cache-dir $S/cache-mb-$tag --progress never > $S/v/$p.$tag.log 2>&1; rc=$?
  t=$(echo "$(date +%s.%N)-$t0"|bc)
  if [ $rc = 0 ]; then cp build/wasm32-wasip1/release/$p.wasm $S/v/$p.$tag.wasm; wasmtime compile -W max-wasm-stack=8388608 $S/v/$p.$tag.wasm -o $S/v/$p.$tag.cwasm; fi
  printf "%-24s %-12s rc=%s cold=%6.2fs size=%s\n" $p $tag $rc $t $(stat -c%s $S/v/$p.$tag.wasm 2>/dev/null)
  [ $rc = 0 ] || tail -5 $S/v/$p.$tag.log
done
rm -rf $S/cache-mb-$tag
