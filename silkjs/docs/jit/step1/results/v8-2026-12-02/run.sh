#!/bin/bash
set -e
export PATH="$HOME/.silk/bin:$PATH" SILK_CLANG="$HOME/llvm-22.1.8/bin/clang" SILKJS_PREPARSE_THREADS=0; unset NODE_OPTIONS BUN_OPTIONS
cd /home/user/wt/laneA/silkjs/modules/jit/shell
flock /home/user/.silk-build-slot-0 silk task release > <scratch>/build2.log 2>&1
cp /home/user/wt/laneA/build/x86_64-unknown-linux-gnu/release/silkjs-jit-shell /root/bin/sjs-head-f25c6e0
echo BUILT
cd /home/user/modules
flock -x /home/user/.jit-measure.lock flock /home/user/.silk-build-slot-0 flock /home/user/.silk-build-slot-1  python3 silkjs/docs/jit/step05/rebaseline/tools/steady.py --rounds 7 --cpu 1 --warm <scratch>/warm --out <scratch>/steady2.json  head="/root/bin/sjs-head-f25c6e0 --jit-opt=20 --jit-threshold=20"  m5b="/root/bin/sjs-laneA-6e35438 --jit-opt=20 --jit-threshold=20"  m0="/root/bin/sjs-laneA-025179d --jit-opt=20 --jit-threshold=20"  node24=<scratch>/step05/measure/dl-node24/node_modules/node-linux-x64/bin/node node22=/opt/node22/bin/node
