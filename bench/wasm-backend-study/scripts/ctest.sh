#!/bin/bash
# ctest.sh REPO ROOT [OPT]: runs one compiler test root (e.g. src/backend/SsaPassCases.silk) from REPO
# with the dev.109 seed under the heavy lock. OPT is the optimization (default none).
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
repo=$(realpath "$1"); root=$2; opt=${3:-none}
exec 9>$S/heavy.lock; flock 9
cd "$repo" || exit 2
/root/.silk/toolchains/0.1.0-dev.109+17bfab96ada9/bin/silkc test --manifest-path compiler/silk.toml --root "$root" --stdlib stdlib --optimization $opt --ignore-silk-version 2>&1 | grep -v "^    PASS" | tail -40
exit ${PIPESTATUS[0]}
