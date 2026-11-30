#!/usr/bin/env python3
"""opclass.py ERR CG [--iters N] [--region K] [--json OUT]

Optimized code of a callgrind --dump-instr=yes run with --jit-dump, by SSA operation: how often
each SSA instruction ran (Ir of its first machine instruction), its Ir, and its machine
instructions by role. A conditional branch whose target never ran is a check (a guard, or a
fast-path test whose other side never ran); its kind comes from the compare in front of it.
"""
import collections, json, re, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cgjit import regions_of, addr_cost, opname, disasm, jtarget

err, cgf = sys.argv[1], sys.argv[2]
iters = float(sys.argv[sys.argv.index("--iters") + 1]) if "--iters" in sys.argv else None
only = int(sys.argv[sys.argv.index("--region") + 1]) if "--region" in sys.argv else None
jout = sys.argv[sys.argv.index("--json") + 1] if "--json" in sys.argv else None
regions = regions_of(err); cost = addr_cost(cgf)

RC_OPS = {"retain", "release"}
def check_kind(op, prev, prev2, d):
    m = d.mnemonic
    p0 = (prev.mnemonic + " " + prev.op_str) if prev else ""
    if op in RC_OPS: return "rc"
    if re.match(r"(cmp dword ptr \[\w+\], 1|sub dword ptr \[\w+\], 1|add dword ptr \[\w+\], 1)$", p0): return "rc"
    if m == "ja" and re.match(r"cmp (\w+b|al|byte ptr \[[^\]]+\]), 6$", p0): return "rc"
    if m == "jo": return "overflow"
    if op in ("check.callee", "is.callee"): return "callee"
    if op == "poll": return "poll"
    p = (prev.mnemonic + " " + prev.op_str) if prev else ""
    p2 = (prev2.mnemonic + " " + prev2.op_str) if prev2 else ""
    if re.match(r"cmp (qword ptr \[\w+ \+ 0x20\]|r\w+), 0x[0-9a-f]{3,}", p): return "shape"
    if re.match(r"test byte ptr \[r10 \+ 9\], 8", p): return "holder"
    if re.match(r"test byte ptr \[\w+ \+ 8\]|test r\w+d, (8|0x10|0x80)|cmp r\w+d?, 2$|movzx", p): return "class"
    if re.match(r"cmp (\w+, (dword|qword) ptr \[\w+ \+ 0x38\]|dword ptr \[\w+ \+ 0x38\], \w+)", p) or m in ("jae", "jbe", "jb") and "cmp" in p: return "bounds"
    if re.match(r"cmp (byte ptr \[[^\]]+\]|\w+b|al|r\w+d|eax|ecx|edx|r\d+b), (0x)?[0-9a-f]+$", p) and int(p.split(", ")[-1], 0) <= 16: return "tag"
    if re.match(r"test \w+, \w+$", p): return "test-reg"
    return "other"

def role(op, d, nxt_check):
    m, o = d.mnemonic, d.op_str
    if m.startswith("j") and m != "jmp": return None
    if m == "jmp": return "jump"
    if m in ("cmp", "test") and nxt_check: return "check-cmp"
    if m in ("add", "sub", "inc", "dec") and o.startswith("dword ptr [") and "rsp" not in o and "rbp" not in o and (o.endswith(", 1") or m in ("inc", "dec")): return "rc-update"
    if m.startswith("call") or m == "ret": return "call"
    if m in ("push", "pop"): return "push/pop"
    if m in ("cmp", "test") or m.startswith("set"): return "compare"
    if m.startswith("mov") or m == "lea" or m.startswith("cmov"):
        if "[" in o and ("rsp" in o or "rbp" in o): return "frame-move"
        if "[" in o and m != "lea": return "heap-move"
        return "reg-move"
    return "arith"

ops = collections.defaultdict(lambda: collections.Counter())
checks = collections.Counter(); checks_by_op = collections.Counter()
static = collections.Counter()
variants = collections.defaultdict(collections.Counter)
instances = []
regs = [(sum(cost[r["base"] + d.address] for d in disasm(r)), k) for k, r in enumerate(regions)]
for tot, k in sorted(regs, reverse=True):
    if tot == 0 or (only is not None and k != only): continue
    r = regions[k]; dis = disasm(r); at = r["at"]; base = r["base"]
    for j, ins in enumerate(r["insts"]):
        lo = r["offs"][j]; hi = r["offs"][j + 1] if j + 1 < len(r["offs"]) else r["end"]
        op = opname(ins); static[op] += 1
        rng = [d for d in dis if lo <= d.address < hi]
        if not rng: continue
        c0 = cost[base + rng[0].address]
        inst_checks = collections.Counter(); inst_rc = 0; inst_ir = 0; inst_roles = collections.Counter()
        ops[op]["execs"] += c0
        if c0: ops[op]["ran"] += 1
        for i, d in enumerate(rng):
            n = cost[base + d.address]
            if n == 0: continue
            ops[op]["Ir"] += n
            nxt = rng[i + 1] if i + 1 < len(rng) else None
            nxt_check = op != "branch" and nxt is not None and nxt.mnemonic.startswith("j") and nxt.mnemonic != "jmp" and cost[base + (jtarget(nxt) or -1)] == 0
            if d.mnemonic.startswith("j") and d.mnemonic != "jmp":
                t = jtarget(d)
                if op != "branch" and t is not None and cost[base + t] == 0:
                    kind = check_kind(op, rng[i - 1] if i else None, rng[i - 2] if i > 1 else None, d)
                    ops[op]["check-jcc"] += n; checks[kind] += n; checks_by_op[(op, kind)] += n; inst_checks[kind] += n
                else:
                    ops[op]["branch"] += n
                continue
            ops[op][role(op, d, nxt_check)] += n
            if role(op, d, nxt_check) == "rc-update": inst_rc += n
            inst_roles[role(op, d, nxt_check)] += n
        if c0:
            instances.append({"region": k, "j": j, "text": ins.strip(), "op": op, "execs": c0, "Ir": sum(cost[base + d.address] for d in rng),
                              "checks": dict(inst_checks), "roles": dict(inst_roles)})
            sig = (op, tuple(sorted((k, round(v / c0, 1)) for k, v in inst_checks.items())), round(inst_rc / c0, 1))
            variants[sig]["execs"] += c0; variants[sig]["Ir"] += sum(cost[base + d.address] for d in rng); variants[sig]["n"] += 1

cols = ["frame-move", "heap-move", "reg-move", "check-cmp", "check-jcc", "compare", "branch", "jump", "rc-update", "arith", "call", "push/pop"]
tot_ir = sum(v["Ir"] for v in ops.values())
div = iters if iters else 1.0
print("optimized Ir %d%s" % (tot_ir, "  (per iteration: %.1f)" % (tot_ir / iters) if iters else ""))
print("%-14s %6s %10s %9s %6s " % ("op", "static", "execs/it", "Ir/it", "Ir/ex") + " ".join("%8s" % c[:8] for c in cols))
for op, v in sorted(ops.items(), key=lambda kv: -kv[1]["Ir"]):
    if v["Ir"] == 0: continue
    print("%-14s %6d %10.2f %9.2f %6.1f " % (op, static[op], v["execs"] / div, v["Ir"] / div, v["Ir"] / max(v["execs"], 1)) + " ".join("%8.2f" % (v[c] / div) for c in cols))
print("%-14s %6s %10s %9.2f %6s " % ("total", "", "", tot_ir / div, "") + " ".join("%8.2f" % (sum(v[c] for v in ops.values()) / div) for c in cols))
print("checks by kind (per iteration):")
for k, n in checks.most_common(): print("  %-10s %8.2f" % (k, n / div))
print("checks by op and kind (per iteration):")
for (o, k), n in checks_by_op.most_common(40): print("  %-14s %-10s %8.2f" % (o, k, n / div))
print("variants (op, checks per exec, rc updates per exec): execs/it Ir/it Ir/exec static")
for sig, v in sorted(variants.items(), key=lambda kv: -kv[1]["Ir"])[:60]:
    print("  %-14s %-58s rc %.1f %8.2f %8.2f %6.1f %4d" % (sig[0], ",".join("%s:%g" % kv for kv in sig[1]), sig[2], v["execs"] / div, v["Ir"] / div, v["Ir"] / v["execs"], v["n"]))
if jout:
    json.dump({"Ir": tot_ir, "iters": iters, "ops": {o: dict(v) for o, v in ops.items()}, "static": static, "checks": checks,
               "checks_by_op": {"%s/%s" % k: n for k, n in checks_by_op.items()},
               "instances": instances, "variants": [[list(map(str, [sig[0], sig[1], sig[2]])), dict(v)] for sig, v in variants.items()]}, open(jout, "w"), indent=1)
