#!/bin/bash
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
cd $S/mods
for v in "$@"; do
  exec 9>$S/heavy.lock; flock 9
  rm -rf build/wasm32-wasip1/release/css-layout-first-bench.wasm* $S/cache-bis
  envs=""; for x in ${v//+/ }; do [ $x != none ] && envs="$envs SILK_SKIP_$x=1"; done
  env $envs $S/bin/silkc-bisect build -p css-layout-first-bench --target wasm32-wasip1 --release --backend direct --stdlib /home/user/silk/stdlib --ignore-silk-version --cache-dir $S/cache-bis --progress never > /dev/null 2>&1 || { echo "$v BUILD-FAIL"; continue; }
  out=$($S/bin/wasmtime run --dir / -W max-wasm-stack=8388608 build/wasm32-wasip1/release/css-layout-first-bench.wasm --runs 1 2>&1)
  if echo "$out" | grep -q "fatal trap"; then echo "$v TRAP $(echo "$out" | grep -m1 -A1 'fatal trap' | tr '\n' ' ')"; else echo "$v OK $(echo "$out" | grep -c 'first layout, median') docs"; fi
  flock -u 9
done
