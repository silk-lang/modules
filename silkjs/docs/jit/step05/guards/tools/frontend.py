#!/usr/bin/env python3
"""frontend.py ERR OPCLASS_JSON [--spill S] : regmodel.py's register cost, then the front-end
work this study names, item by item, per iteration (each item's saving is on top of the ones above).

F1 constant globals: a get.var of a top-level binding never written after the code was compiled is
   a constant (a code dependency on the binding, or one hoisted guard): the read, the unbox.i32 of
   it and one of the two tag tests of an equals against it go.
F2 prototype watches as dependencies: a method read's test of each watched prototype's flag goes
   (3 instructions: movabs, test, je).
F3 ordinary objects by shape: the exotic-flag test of a method read goes (2 instructions) when an
   exotic object never shares a shape with an ordinary one.
F4 method reads with known shapes: a method read that probes the field cache in machine code (a
   site with no recorded shapes in the inlined body) becomes a tag test and a shape test (5).
F5 callee tests after a known method read: check.callee folds (FACT_KNOWN).
"""
import json, sys, collections, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cgjit import regions_of
from regmodel import reg_cost, ssa_defs

err, jf = sys.argv[1], sys.argv[2]
def arg(name, default): return float(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default
SPILL = arg("--spill", 0.10); ALPHA = arg("--alpha", 0.5); BETA = arg("--beta", 0.5)
d = json.load(open(jf)); iters = d["iters"] or 1.0
defs = ssa_defs(regions_of(err))
def operands(i): return re.findall(r"\b(v\d+)\b", i["text"].split(" = ", 1)[-1].split(" exit")[0].split(" frame")[0])
def defop(i, v): return defs.get((i["region"], v))
srcs = {}
for k, r in enumerate(regions_of(err)):
    for t in r["insts"]:
        m = re.match(r"\s*(v\d+):[^=]*= retain (v\d+)", t)
        if m: srcs[(k, m.group(1))] = m.group(2)
def root(i, v):
    n = 0
    while (i["region"], v) in srcs and n < 32: v = srcs[(i["region"], v)]; n += 1
    return v

def handle(i, op, ex, ch, r, reg):
    ops = operands(i)
    # F1
    if op == "get.var": items["F1 constant globals"] += reg; detail["get.var execs"] += ex; return
    if op == "unbox.i32" and ops and defop(i, ops[0]) == "get.var": items["F1 constant globals"] += reg; detail["unbox of get.var"] += ex; return
    if op == "equals" and any(defop(i, v) == "get.var" for v in ops): items["F1 constant globals"] += 2 * ex; detail["equals with get.var"] += ex
    # F4 (before F2/F3: a probed read becomes a plain shape-tested read)
    if op == "get.field" and ch["other"] >= 3 * ex * 0.9:
        items["F4 method reads with known shapes"] += max(reg - 5 * ex, 0); detail["probed method reads"] += ex; return
    # F2, F3
    if op == "get.field" and ch["holder"]: items["F2 prototype watches as dependencies"] += 3 * ch["holder"]; detail["holder tests"] += ch["holder"]
    if op == "get.field" and ch["class"]: items["F3 ordinary objects by shape"] += 2 * ch["class"]; detail["exotic tests"] += ch["class"]
    # F5
    if op == "check.callee": items["F5 callee tests after known reads"] += reg; detail["check.callee"] += ex; return
    # F6: tag tests of fresh reads
    if ch["tag"] and ops and defop(i, root(i, ops[0])) in ("get.field", "get.elem"):
        n = ch["tag"] if op != "equals" else ex
        items["F6 isel: tag test fused into the read"] += n; detail["fused tag tests"] += n

base = 0.0; items = collections.Counter(); detail = collections.Counter(); resid = collections.Counter(); execs = collections.Counter()
for i in d["instances"]:
    op, ex = i["op"], i["execs"]; ch = collections.Counter(i["checks"]); r = collections.Counter(i["roles"])
    reg = reg_cost(i, defs, ALPHA, BETA); base += reg
    before = sum(items.values()); execs[op] += ex
    handle(i, op, ex, ch, r, reg)
    resid[op] += reg - (sum(items.values()) - before)
after = base - sum(items.values())
print("register model on today's SSA: %.2f Ir/iteration (%.2f with %.0f%% spills)" % (base / iters, base * (1 + SPILL) / iters, SPILL * 100))
for k, v in items.items(): print("  %-40s -%6.2f" % (k, v / iters))
print("after front-end items: %.2f Ir/iteration (%.2f with spills)" % (after / iters, after * (1 + SPILL) / iters))
print("residual by op (execs, Ir per iteration):")
for k, v in sorted(resid.items(), key=lambda kv: -kv[1]):
    if v > 0.005 * iters: print("  %-14s %7.2f %7.2f" % (k, execs[k] / iters, v / iters))
print("dynamic counts per iteration:", {k: round(v / iters, 2) for k, v in detail.items()})
