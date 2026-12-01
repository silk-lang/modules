#!/bin/bash
# cbuild.sh REPO NAME: builds REPO/compiler (direct, speed) with the dev.109 seed while holding the
# machine-wide heavy lock (a compiler build needs ~13 GB), and installs it as $S/bin/silkc-NAME.
# Prints the build's errors on failure. Exit status is the build's.
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
repo=$(realpath "$1"); name=$2
exec 9>$S/heavy.lock; flock -x 9
# Corpus runs build many programs at once; wait for any (even unlocked ones) to finish so the ~13 GB build fits.
while pgrep -f 'WasmCorpus.ts corpus' > /dev/null; do sleep 10; done
cd "$repo/compiler" || exit 2
t0=$(date +%s)
/root/.silk/toolchains/0.1.0-dev.109+17bfab96ada9/bin/silkc build --stdlib ../stdlib --backend direct --optimization speed --debug false --progress never --ignore-silk-version > $S/tools/cbuild-$name.log 2>&1
rc=$?
echo "cbuild $name rc=$rc $(( $(date +%s)-t0 ))s"
if [ $rc = 0 ]; then cp "$repo/build/x86_64-unknown-linux-gnu/release/silk-compiler" $S/bin/silkc-$name; echo "installed $S/bin/silkc-$name"; else grep -E "error|Error" $S/tools/cbuild-$name.log | head -40; fi
exit $rc
