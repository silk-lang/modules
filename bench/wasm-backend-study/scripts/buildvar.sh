#!/bin/bash
# buildvar.sh COMPILER TAG BACKEND [PKGS...]: builds PKGS (wasm32-wasip1, speed) with COMPILER into $S/v/<pkg>.<TAG>.{wasm,cwasm};
# prints cold (fresh cache), noop and edit (comment appended to the bench's main.silk) build times.
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
C=$1; tag=$2; be=$3; shift 3
pkgs=${@:-crdt-bench font-parse-bench font-shape-bench css-layout-first-bench}
export PATH=$S/bin:/root/.silk/bin:$PATH
mkdir -p $S/v; cd $S/mods
declare -A main=([crdt-bench]=lib/crdt/modules/bench/src/main.silk [font-parse-bench]=lib/fonts/modules/parse/bench/src/main.silk [font-shape-bench]=lib/fonts/modules/shape/bench/src/main.silk [css-layout-first-bench]=lib/css/modules/layout/bench/first-layout/src/main.silk)
SL=""; [ "$C" != silk ] && SL="--stdlib /home/user/silk-lang/silk107/stdlib"; [ -n "$CLANGW" ] && SL="$SL --clang $CLANGW"
b() { local t0=$(date +%s.%N); $C build -p $1 --target wasm32-wasip1 --release --backend $be $SL --cache-dir $S/cache-v-$tag --progress never > $S/v/$1.$tag.log 2>&1; local rc=$?; echo "$rc $(echo "$(date +%s.%N)-$t0"|bc)"; }
for p in $pkgs; do
  rm -rf build/wasm32-wasip1/release/$p.wasm* $S/cache-v-$tag
  read rc cold < <(b $p)
  cp build/wasm32-wasip1/release/$p.wasm $S/v/$p.$tag.wasm 2>/dev/null && wasmtime compile -W max-wasm-stack=8388608 $S/v/$p.$tag.wasm -o $S/v/$p.$tag.cwasm
  read rc2 noop < <(b $p)
  echo "// edit $(date +%N)" >> ${main[$p]}
  read rc3 edit < <(b $p)
  git checkout -- ${main[$p]}
  printf "%-24s %-10s rc=%s cold=%6.2fs noop=%5.2fs edit=%6.2fs size=%s\n" $p $tag $rc $cold $noop $edit $(stat -c%s $S/v/$p.$tag.wasm 2>/dev/null)
done
