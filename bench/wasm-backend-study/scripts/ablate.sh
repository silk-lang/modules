#!/bin/bash
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
export PATH=$S/bin:/root/.silk/bin:$PATH
mkdir -p $S/abl; cd /home/user/modules
for v in "$@"; do for p in crdt-bench font-parse-bench font-shape-bench css-layout-first-bench; do
  rm -rf build/wasm32-wasip1/release/$p.wasm build/wasm32-wasip1/release/$p.wasm.*
  t0=$(date +%s.%N)
  silk build -p $p --target wasm32-wasip1 --release --backend llvm --clang $S/bin/clang-$v --cache-dir $S/cache-$v --progress never > $S/abl/$p.$v.log 2>&1; rc=$?
  t1=$(date +%s.%N)
  [ $rc = 0 ] && cp build/wasm32-wasip1/release/$p.wasm $S/abl/$p.$v.wasm && wasmtime compile -W max-wasm-stack=8388608 $S/abl/$p.$v.wasm -o $S/abl/$p.$v.cwasm
  printf "%s %s rc=%s %.1fs\n" $p $v $rc $(echo "$t1-$t0"|bc)
done; done
