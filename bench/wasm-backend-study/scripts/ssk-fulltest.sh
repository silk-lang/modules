#!/bin/bash
# ssk-fulltest.sh ROOT LOG: runs one test root of the ssaskip worktree under the lock, full output to LOG.
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
exec 9>$S/heavy.lock; flock 9
cd $S/wt/ssaskip
/root/.silk/toolchains/0.1.0-dev.109+17bfab96ada9/bin/silkc test --manifest-path compiler/silk.toml --root "$1" --stdlib stdlib --optimization none --ignore-silk-version > "$2" 2>&1
echo "rc=$?" >> "$2"
