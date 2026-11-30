#!/bin/bash
# variant.sh NAME PATCHSCRIPT : applies PATCHSCRIPT (bash, run in compiler/), builds, saves bin/silkc-NAME, reverts.
set -u
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
cd /home/user/silk-lang/silk107/compiler
git stash list >/dev/null
cp src/backend/MirInline.silk /tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad/.bak.MirInline
git diff > $S/.pre-$1.diff
bash -c "$2"
git diff --stat
t0=$(date +%s)
/root/.silk/toolchains/0.1.0-dev.107+86e19d7a5f2c/bin/silkc build --stdlib ../stdlib --backend direct --optimization speed --debug false --progress never --ignore-silk-version > $S/compiler-$1.log 2>&1
rc=$?
echo "$1 rc=$rc $(( $(date +%s)-t0 ))s"
[ $rc = 0 ] && cp ../build/x86_64-unknown-linux-gnu/release/silk-compiler $S/bin/silkc-$1
git checkout -- . && git apply $S/.pre-$1.diff
