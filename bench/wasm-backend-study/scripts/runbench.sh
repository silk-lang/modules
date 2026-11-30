#!/bin/bash
# runbench.sh REPS VARIANT... : times the modules benchmark workloads for each variant built by modbench.sh
# (plus the reference "llvm" build), pinned to core 3 under the heavy lock; prints the per-workload table and
# geomeans vs llvm. ONLY=<regex> limits workloads; ENGINE=v8 uses Node.
S=/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad
exec 9>$S/heavy.lock; flock -x 9
while pgrep -f "WasmCorpus.ts corpus" > /dev/null; do sleep 10; done
reps=$1; shift
cd $S/v && PIN=${PIN:-3} python3 $S/runall.py $S/v $reps llvm "$@"
