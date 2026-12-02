#!/usr/bin/env python3
"""frames.py ERR CG ALLOC [--region K] [--iters N]: frame moves of one optimized region, per home slot."""
import sys, re, collections, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../../../step05/guards/tools"))
from cgjit import regions_of, addr_cost, opname, disasm
err, cgf, alloc = sys.argv[1:4]
k = int(sys.argv[sys.argv.index("--region")+1]) if "--region" in sys.argv else 8
iters = float(sys.argv[sys.argv.index("--iters")+1]) if "--iters" in sys.argv else 3830889
regions = regions_of(err); cost = addr_cost(cgf); r = regions[k]; dis = disasm(r); base = r["base"]
home = {}
for l in open(alloc):
    m = re.match(r"(v\d+) (\w+):.* home (\d+)$", l.strip())
    if m: home[int(m.group(3))] = m.group(1)+" "+m.group(2); home[int(m.group(3))+8] = m.group(1)+" "+m.group(2)+" (payload)"
owner = []
for j, ins in enumerate(r["insts"]):
    lo = r["offs"][j]; hi = r["offs"][j+1] if j+1 < len(r["offs"]) else r["end"]
    owner.append((lo, hi, opname(ins), ins.strip()[:70]))
def own(a):
    for lo, hi, op, t in owner:
        if lo <= a < hi: return op, t
    return "?", "?"
by = collections.Counter(); kinds = collections.Counter(); byop = collections.Counter()
for d in dis:
    n = cost[base + d.address]
    if not n: continue
    m, o = d.mnemonic, d.op_str
    if not (m.startswith("mov") or m == "lea" or m.startswith("cmov")): continue
    mm = re.search(r"\[rsp(?: \+ (0x[0-9a-f]+|\d+))?\]", o)
    if not mm: continue
    off = int(mm.group(1), 0) if mm.group(1) else 0
    store = o.startswith("qword ptr [rsp") or o.startswith("dword ptr [rsp") or o.startswith("byte ptr [rsp")
    op, t = own(d.address)
    key = (home.get(off, "off %d" % off), "store" if store else "load")
    by[key] += n; kinds[key[1]] += n; byop[(op, key[1])] += n
print("frame moves per iteration: %.2f (stores %.2f, loads %.2f)" % (sum(kinds.values())/iters, kinds["store"]/iters, kinds["load"]/iters))
print("by op:")
for (op, kd), n in byop.most_common(20): print("  %-14s %-6s %6.2f" % (op, kd, n/iters))
print("by slot:")
for (h, kd), n in by.most_common(40): print("  %-30s %-6s %6.2f" % (h, kd, n/iters))
if "--top" in sys.argv:
    rows = []
    for d in dis:
        n = cost[base + d.address]
        if not n or not re.search(r"\[rsp", d.op_str) or not (d.mnemonic.startswith("mov")): continue
        op, t = own(d.address); rows.append((n, d.address, d.mnemonic + " " + d.op_str, t))
    for n, a, s, t in sorted(rows, reverse=True)[:int(sys.argv[sys.argv.index("--top")+1])]: print("%6.2f %6x %-40s %s" % (n/iters, a, s, t))
