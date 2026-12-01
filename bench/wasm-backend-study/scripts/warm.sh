#!/bin/bash
# warm.sh TAG BACKEND [CLANG]: per package, cold build then two real code edits (leaf: the bench's own
# code, lib: a hot library function) each followed by a rebuild; prints wall times.
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
tag=$1; be=$2; cl=${3:+--clang $3}
export PATH=$S/bin:/root/.silk/bin:$PATH
cd $S/mods
declare -A leaf=([crdt-bench]="lib/crdt/modules/bench/src/main.silk:fn below(" [font-parse-bench]="lib/fonts/modules/parse/bench/src/workloads.silk:pub fn cmap<" [font-shape-bench]="lib/fonts/modules/shape/bench/src/main.silk:fn mix(" [css-layout-first-bench]="lib/css/modules/layout/bench/first-layout/src/main.silk:fn noteRequest(")
declare -A lib=([crdt-bench]="lib/crdt/modules/core/src/clock.silk:pub fn before(" [font-parse-bench]="lib/fonts/modules/parse/src/font_data.silk:pub fn remainingBytes(" [font-shape-bench]="lib/fonts/modules/parse/src/font_data.silk:pub fn remainingBytes(" [css-layout-first-bench]="lib/css/modules/layout/src/geometry.silk:pub fn unionWith(")
edit() { python3 - "$1" "$2" <<'PY'
import sys, random
f, needle = sys.argv[1], sys.argv[2]
lines = open(f).read().split("\n")
for i, l in enumerate(lines):
    if needle in l and l.rstrip().endswith("{"):
        ind = len(l) - len(l.lstrip()) + 2
        lines.insert(i + 1, " " * ind + f"let probe{random.randint(0, 10**9)}: u32 = {random.randint(0, 10**6)}")
        lines.insert(i + 2, " " * ind + "drop probe" if False else "")
        break
else:
    sys.exit("needle not found: " + needle)
open(f, "w").write("\n".join(lines))
PY
}
b() { local t0=$(date +%s.%N); silk build -p $1 --target wasm32-wasip1 --release --backend $be $cl --ignore-warnings --cache-dir $S/cache-warm-$tag --progress never > $S/warm-$1.$tag.log 2>&1; local rc=$?; printf "%s:%.2f" $rc $(echo "$(date +%s.%N)-$t0"|bc); }
for p in ${PKGS:-crdt-bench font-parse-bench font-shape-bench css-layout-first-bench}; do
  rm -rf build/wasm32-wasip1/release/$p.wasm* $S/cache-warm-$tag
  cold=$(b $p)
  edit "${leaf[$p]%%:*}" "${leaf[$p]#*:}"; le=$(b $p); git checkout -q -- "${leaf[$p]%%:*}"; back1=$(b $p)
  edit "${lib[$p]%%:*}" "${lib[$p]#*:}"; li=$(b $p); git checkout -q -- "${lib[$p]%%:*}"; back2=$(b $p)
  printf "%-24s %-9s cold=%s leaf-edit=%s revert=%s lib-edit=%s revert=%s\n" $p $tag $cold $le $back1 $li $back2
done
