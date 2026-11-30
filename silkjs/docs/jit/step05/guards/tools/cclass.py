#!/usr/bin/env python3
"""cclass.py BINARY CG ITERS FUNC... : the machine instructions of a C model's functions by role,
per iteration, from a callgrind --dump-instr=yes run of a non-PIE build. A conditional branch whose
target never ran is a check (a deopt guard); its kind comes from the compare in front of it."""
import collections, re, subprocess, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cgjit import addr_cost, MD, jtarget
binary, cgf, iters = sys.argv[1], sys.argv[2], float(sys.argv[3]); funcs = set(sys.argv[4:])
cost = addr_cost(cgf)
syms = {}
for l in subprocess.run(["nm", "-S", "--defined-only", binary], capture_output=True, text=True).stdout.splitlines():
    f = l.split()
    if len(f) == 4 and f[3] in funcs: syms[f[3]] = (int(f[0], 16), int(f[1], 16))
sec = subprocess.run(["readelf", "-S", "-W", binary], capture_output=True, text=True).stdout
m = re.search(r"\.text\s+PROGBITS\s+([0-9a-f]+)\s+([0-9a-f]+)\s+([0-9a-f]+)", sec)
tva, toff, tsz = int(m.group(1), 16), int(m.group(2), 16), int(m.group(3), 16)
data = open(binary, "rb").read()[toff:toff + tsz]
roles = collections.Counter(); kinds = collections.Counter(); total = 0
for name, (a, size) in syms.items():
    dis = list(MD.disasm(data[a - tva:a - tva + size], a))
    for i, d in enumerate(dis):
        n = cost[d.address]
        if not n: continue
        total += n; mn, o = d.mnemonic, d.op_str
        nxt = dis[i + 1] if i + 1 < len(dis) else None
        def is_check(x): return x is not None and x.mnemonic.startswith("j") and x.mnemonic != "jmp" and jtarget(x) is not None and cost[jtarget(x)] == 0
        if mn.startswith("j") and mn != "jmp":
            if is_check(d):
                p = dis[i - 1]; ps = p.mnemonic + " " + p.op_str
                if mn == "jo": k = "overflow"
                elif re.search(r"0x6[5-9a-f]$|0x[0-9a-f]{3,}$", ps) and "qword" in ps: k = "shape"
                elif re.search(r"0x20010", ps): k = "class"
                elif re.search(r"byte ptr .*, (7|6|9|0xa)$|, (7|6|9|0xa)$", ps): k = "tag"
                elif re.search(r"^cmp e\w+, dword ptr|^cmp dword ptr", ps): k = "bounds"
                else: k = "other(%s)" % ps
                kinds[k] += n; roles["check-jcc"] += n
            else: roles["branch"] += n
            continue
        if mn in ("cmp", "test") and is_check(nxt): roles["check-cmp"] += n; continue
        if mn == "jmp": roles["jump"] += n; continue
        if mn in ("add", "sub", "inc", "dec") and o.startswith("dword ptr [") and (o.endswith(", 1") or mn in ("inc", "dec")): roles["rc-update"] += n; continue
        if mn.startswith("call") or mn == "ret": roles["call"] += n; continue
        if mn in ("push", "pop"): roles["push/pop"] += n; continue
        if mn in ("cmp", "test") or mn.startswith("set"): roles["compare"] += n; continue
        if mn.startswith("mov") or mn == "lea" or mn.startswith("cmov"):
            if "[" in o and ("rsp" in o or "rbp" in o): roles["frame-move"] += n
            elif "[" in o and mn != "lea": roles["heap-move"] += n
            else: roles["reg-move"] += n
            continue
        roles["arith"] += n
print("Ir per iteration %.2f" % (total / iters))
for k, v in roles.most_common(): print("  %-12s %7.2f" % (k, v / iters))
print("checks by kind:")
for k, v in kinds.most_common(): print("  %-12s %7.2f" % (k, v / iters))
