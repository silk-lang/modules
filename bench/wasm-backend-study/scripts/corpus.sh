#!/bin/bash
# corpus.sh SILKC OUT.json [BASELINE.json] [extra WasmCorpus args...]: runs the native corpus for wasm32-wasip1 with
# --backend direct --optimization speed (override with --backend/--optimization in extra args) holding the heavy lock
# in SHARED mode (compiler builds wait for it). With BASELINE, exits 1 if a program that passed there fails now.
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
c=$(realpath "$1"); out=$2; base=$3; shift 3 2>/dev/null || shift $#
exec 9>$S/heavy.lock; flock -s 9
cd /home/user/silk && PATH=$S/bin:$PATH node --experimental-strip-types compiler/scripts/WasmCorpus.ts corpus --compiler "$c" --jobs 2 --json "$out" ${base:+--baseline "$base"} "$@"
