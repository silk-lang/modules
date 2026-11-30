#!/usr/bin/env python3
"""regmodel.py ERR OPCLASS_JSON [--alpha A] [--beta B] [--spill S] [--counted]

Predicts what a register backend (step 1 design, section 6.9) would execute for the SSA that
today's optimizer ran, instance by instance, from the measured machine code of each SSA
instruction (opclass.py --json):
  - every SSA value lives in a register: moves to and from the 16-byte frame slots go (a load of
    an object pointer out of a slot becomes a register operand; a compare against a slot stays,
    as a compare against a register);
  - uncounted frames (1b): retain and release go, and so does the +1 of an owned field read;
    stores keep their counts (old value test, dec, new value inc), as model A does; --counted
    keeps them (1a, temporary retain/release templates);
  - box.*, const.i32, imm: no code; a compare that only a branch reads fuses into it (1);
    a branch on a bool fuses (1 jcc); a null/undefined branch on an optref is test + jcc (2);
  - register moves kept at ALPHA, jumps at BETA (block layout and parallel moves);
  - SPILL: extra fraction for spills and reloads under register pressure.
Front-end work is applied by frontend.py on top of this output.
"""
import json, sys, collections, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cgjit import regions_of

def arg(name, default):
    return float(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default

CMP = re.compile(r"(eq|ne|lt|gt|le|ge)\.i32|cmp\.i32")


def reg_cost(i, defs, ALPHA=0.5, BETA=0.5, COUNTED=False):
    op, ex, ir, r, ch = i["op"], i["execs"], i["Ir"], collections.Counter(i["roles"]), collections.Counter(i["checks"])
    if op in ("box.i32", "box.bool", "const.i32", "imm", "inline.frame"):
        reg = 0
    elif op in ("retain", "release"):
        reg = (2.5 * ex if op == "retain" else 3 * ex) if COUNTED else 0
    elif CMP.fullmatch(op):
        reg = 1 * ex
    elif op == "branch":
        m = re.match(r"branch (v\d+)", i["text"])
        src = defs.get((i["region"], m.group(1))) if m else None
        if src and CMP.fullmatch(src): reg = 1 * ex
        elif r["arith"] >= ex: reg = 2 * ex
        else: reg = ir - r["frame-move"] - (1 - ALPHA) * r["reg-move"] - (1 - BETA) * r["jump"]
    else:
        reg = ir - r["frame-move"] - (1 - ALPHA) * r["reg-move"] - (1 - BETA) * r["jump"]
        if op == "get.field" and not COUNTED:
            reg -= 3 * r["rc-update"] + 2 * ch["rc"]  # cmp tag, 6; ja; add [payload], 1
        if op == "poll": reg += ex
    return max(reg, 0)

def ssa_defs(regions):
    defs = {}
    for k, r in enumerate(regions):
        for t in r["insts"]:
            m = re.match(r"\s*(v\d+):[^=]*= (\S+)", t)
            if m: defs[(k, m.group(1))] = m.group(2)
    return defs

if __name__ == "__main__":
    err, jf = sys.argv[1], sys.argv[2]
    ALPHA = arg("--alpha", 0.5); BETA = arg("--beta", 0.5); SPILL = arg("--spill", 0.10)
    COUNTED = "--counted" in sys.argv
    d = json.load(open(jf)); iters = d["iters"] or 1.0
    defs = ssa_defs(regions_of(err))
    out = collections.defaultdict(collections.Counter)
    for i in d["instances"]:
        out[i["op"]]["today"] += i["Ir"]; out[i["op"]]["reg"] += reg_cost(i, defs, ALPHA, BETA, COUNTED); out[i["op"]]["execs"] += i["execs"]
    tot_t = sum(v["today"] for v in out.values()); tot_r = sum(v["reg"] for v in out.values())
    print("register model (%s, alpha %.2f, beta %.2f, spill %.0f%%), per iteration:" % ("1a counted" if COUNTED else "1b uncounted", ALPHA, BETA, SPILL * 100))
    print("%-14s %9s %9s %9s" % ("op", "execs", "today", "register"))
    for op, v in sorted(out.items(), key=lambda kv: -kv[1]["today"]):
        if v["today"] == 0: continue
        print("%-14s %9.2f %9.2f %9.2f" % (op, v["execs"] / iters, v["today"] / iters, v["reg"] / iters))
    print("%-14s %9s %9.2f %9.2f   with spills: %.2f" % ("total", "", tot_t / iters, tot_r / iters, tot_r * (1 + SPILL) / iters))
    json.dump({"iters": iters, "today": tot_t, "reg": tot_r, "spill": SPILL, "ops": {k: dict(v) for k, v in out.items()}}, open(jf.replace(".json", "") + (".reg1a.json" if COUNTED else ".reg1b.json"), "w"), indent=1)
