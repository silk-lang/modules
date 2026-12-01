#!/usr/bin/env python3
"""deltablue_loop.py ERR CG [--function 26] [--callee 27]

The per-iteration split of DeltaBlue's Plan.execute loop (guards README, section 5) from a callgrind
--dump-instr=yes run of x20-deltablue.js with --jit-dump. The region is the costliest optimized
region of the function (26, Plan.execute, by default); iterations are the executions of its poll.
Parts, per iteration:
- own code: the region's Ir up to the end of its SSA map (out-of-line exit code is not counted);
- each call made from the region, by SSA instruction: inclusive Ir of the calls whose call
  instruction lies in that SSA instruction's machine range (a general get.field's jitGetField, a
  general call's stubs and callee);
- the general call's inclusive Ir split into the callee's code (the own Ir of the costliest region of
  the callee function, 27, EqualityConstraint.execute, by default) and the rest (stubs, and what the
  callee itself calls). Callgrind cannot attribute jumps between unnamed JIT code to a call, so the
  callee is named, as the guards README's split did.
"""
import collections, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cgjit import regions_of, addr_cost, disasm, opname

err, cgf = sys.argv[1], sys.argv[2]
fn = sys.argv[sys.argv.index("--function") + 1] if "--function" in sys.argv else "26"
callee_fn = sys.argv[sys.argv.index("--callee") + 1] if "--callee" in sys.argv else "27"
regions = regions_of(err); cost = addr_cost(cgf)


def own(r):
    return sum(cost[r["base"] + d.address] for d in disasm(r) if d.address < r["end"])


def calls_by_site(cgf):
    """Inclusive Ir of every call, keyed by (call-site address, callee name)."""
    names = {}; cfn = None; addr = 0; pending = False; incl = collections.Counter()
    for l in open(cgf):
        if l.startswith(("fn=", "cfn=")):
            m = re.match(r"c?fn=\((\d+)\)(?: (.*))?", l.strip())
            if m.group(2): names[m.group(1)] = m.group(2)
            if l.startswith("cfn="): cfn = names.get(m.group(1), "")
            continue
        if l.startswith("calls="): pending = True; continue
        f = l.split()
        if not f: continue
        a = f[0]
        if a.startswith("0x"): addr = int(a, 16)
        elif a[0] in "+-" and a[1:].isdigit(): addr += int(a)
        elif a == "*": pass
        else: continue
        if pending:
            pending = False
            incl[(addr, cfn)] += int(f[2]) if len(f) > 2 else 0
    return incl


mine = [k for k, r in enumerate(regions) if r["name"] == fn]
if not mine:
    sys.exit(f"deltablue_loop.py: no optimized region of function {fn}")
k = max(mine, key=lambda k: own(regions[k])); r = regions[k]; base = r["base"]
dis = disasm(r)


def rng(j):
    lo = r["offs"][j]; hi = r["offs"][j + 1] if j + 1 < len(r["offs"]) else r["end"]
    return lo, hi


polls = [j for j, t in enumerate(r["insts"]) if opname(t) == "poll"]
iters = sum(cost[base + next(d.address for d in dis if d.address >= rng(j)[0])] for j in polls if rng(j)[0] < rng(j)[1])
if not iters:
    sys.exit("deltablue_loop.py: the region's poll never ran")

incl = calls_by_site(cgf)
print(f"function {fn}: region {k} of {len(mine)} ({', '.join(str(m) for m in mine)}), iterations {iters:,}")
mine_own = own(r)
print(f"  own code                         {mine_own:>14,}  {mine_own / iters:8.1f}")
total = mine_own
for j, text in enumerate(r["insts"]):
    lo, hi = rng(j)
    sites = [(a, c, v) for (a, c), v in incl.items() if base + lo <= a < base + hi]
    if not sites: continue
    for a, c, v in sorted(sites, key=lambda s: -s[2]):
        if v == 0: continue
        total += v
        print(f"  {text.strip()[:60]:60} -> {c[:40]:40} {v:>14,}  {v / iters:8.1f}")
    if opname(text) == "call":
        n = cost[base + next(d.address for d in dis if d.address >= lo)]
        v = sum(x for _, _, x in sites)
        theirs = [i for i, x in enumerate(regions) if x["name"] == callee_fn]
        if theirs:
            ck = max(theirs, key=lambda i: own(regions[i])); c_own = own(regions[ck])
            print(f"    the call ran {n:,} times ({n / iters:.2f} per iteration), {v / iters:.1f} inclusive per iteration:")
            print(f"    callee code, function {callee_fn} region {ck}  {c_own:>14,}  {c_own / iters:8.1f}")
            print(f"    stubs and the rest                {v - c_own:>14,}  {(v - c_own) / iters:8.1f}")
print(f"  total                            {total:>14,}  {total / iters:8.1f}")
print("optimized regions by own Ir (region, function, Ir, per iteration):")
for i in sorted(range(len(regions)), key=lambda i: -own(regions[i]))[:6]:
    print(f"  {i:4} {regions[i]['name']:>5} {own(regions[i]):>14,}  {own(regions[i]) / iters:8.1f}")
