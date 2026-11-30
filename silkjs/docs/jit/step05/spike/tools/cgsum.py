#!/usr/bin/env python3
"""cgsum.py OUT.json CG_FILE...: totals of cachegrind --cache-sim=yes output files.

For each file: Ir, D1 misses (read + write), LL data misses (read + write), and per thousand
instructions. The file name's suffix after `cg.` is the key."""
import json, os, sys


def read(path):
    ev = summ = None
    for line in open(path):
        if line.startswith("events:"):
            ev = line.split()[1:]
        elif line.startswith("summary:"):
            summ = [int(x) for x in line.split()[1:]]
    d = dict(zip(ev, summ))
    ir = d["Ir"]
    d1 = d.get("D1mr", 0) + d.get("D1mw", 0)
    ll = d.get("DLmr", 0) + d.get("DLmw", 0)
    return {"Ir": ir, "D1": d1, "LLd": ll, "D1_per_kI": 1e3 * d1 / ir, "LL_per_kI": 1e3 * ll / ir,
            "Dr": d.get("Dr", 0), "Dw": d.get("Dw", 0)}


out = {}
for p in sys.argv[2:]:
    key = os.path.basename(p)[3:] if os.path.basename(p).startswith("cg.") else os.path.basename(p)
    out[key] = read(p)
json.dump(out, open(sys.argv[1], "w"), indent=1, sort_keys=True)
for k in sorted(out):
    v = out[k]
    print("%-28s Ir %8.1fM  D1 %7.2fM (%5.2f/kI)  LLd %7.2fM (%5.2f/kI)" % (k, v["Ir"] / 1e6, v["D1"] / 1e6, v["D1_per_kI"], v["LLd"] / 1e6, v["LL_per_kI"]))
