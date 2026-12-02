#!/usr/bin/env python3
"""regmoves.py ERR CG: register moves of optimized region 8 (Richards function 9) per schedule-loop iteration, by operation and kind:
imm (a constant), reg (another register), self (a 32-bit move into the same register), zx (a zero-extension)."""
import os
import sys, re, collections
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../../step05/guards/tools"))
from cgjit import regions_of, addr_cost, opname, disasm
err, cgf = sys.argv[1:3]; k = 8; iters = 3830889.0
regions = regions_of(err); cost = addr_cost(cgf); r = regions[k]; dis = disasm(r); base = r["base"]
owner = []
for j, ins in enumerate(r["insts"]):
    lo = r["offs"][j]; hi = r["offs"][j+1] if j+1 < len(r["offs"]) else r["end"]; owner.append((lo, hi, opname(ins)))
def own(a):
    for lo, hi, op in owner:
        if lo <= a < hi: return op
c = collections.Counter()
for d in dis:
    n = cost[base+d.address]
    if not n: continue
    m, o = d.mnemonic, d.op_str
    if not (m.startswith("mov") or m == "lea" or m.startswith("cmov")) or "[" in o: continue
    kind = "imm" if re.search(r", (0x[0-9a-f]+|-?\d+)$", o) else ("zx" if m in ("movzx", "movsx", "movsxd") else ("self" if o.split(", ")[0][-2:] == o.split(", ")[1][-2:] and m == "mov" else "reg"))
    c[(own(d.address), m, kind)] += n
for key, n in c.most_common(25): print("%-14s %-7s %-5s %6.2f" % (key + (n/iters,)))
print("total %.2f" % (sum(c.values())/iters))
