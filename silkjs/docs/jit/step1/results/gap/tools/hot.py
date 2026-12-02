#!/usr/bin/env python3
"""hot.py ERR CG OP [--region K] [--n N]: the hottest instances of SSA op OP with their machine code and counts per iteration."""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../../step05/guards/tools"))
from cgjit import regions_of, addr_cost, opname, disasm
err, cgf, want = sys.argv[1:4]
k = int(sys.argv[sys.argv.index("--region")+1]) if "--region" in sys.argv else 8
n = int(sys.argv[sys.argv.index("--n")+1]) if "--n" in sys.argv else 5
iters = 3830889.0
regions = regions_of(err); cost = addr_cost(cgf); r = regions[k]; dis = disasm(r); base = r["base"]
rows = []
for j, ins in enumerate(r["insts"]):
    if opname(ins) != want: continue
    lo = r["offs"][j]; hi = r["offs"][j+1] if j+1 < len(r["offs"]) else r["end"]
    rng = [d for d in dis if lo <= d.address < hi]
    if not rng: continue
    rows.append((sum(cost[base+d.address] for d in rng), ins.strip(), rng))
for tot, t, rng in sorted(rows, key=lambda x: -x[0])[:n]:
    print("== %.2f/it  %s" % (tot/iters, t[:110]))
    for d in rng: print("   %5.2f  %-6s %s" % (cost[base+d.address]/iters, d.mnemonic, d.op_str))
