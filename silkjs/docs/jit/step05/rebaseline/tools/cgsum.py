#!/usr/bin/env python3
"""cgsum.py CG_DIR RUSAGE_JSON OUT_JSON: totals of cachegrind --cache-sim=yes runs named
cg.<engine>.<bench>, joined with rusage.json's median user CPU, peak RSS and page faults."""
import json, re, sys, glob, os

cgdir, rus, out = sys.argv[1:4]
ru = json.load(open(rus))["summary"]
EMAP = {"opt": "opt", "node22": "node22", "node24": "node24-maglev"}
res = {}
for p in sorted(glob.glob(os.path.join(cgdir, "cg.*.*"))):
    _, e, b = os.path.basename(p).split(".", 2)
    ev = summ = desc = None
    descs = []
    for l in open(p):
        if l.startswith("events:"): ev = l.split()[1:]
        elif l.startswith("summary:"): summ = [int(x) for x in l.split()[1:]]
        elif l.startswith("desc:"): descs.append(l[5:].strip())
    v = dict(zip(ev, summ))
    r = ru[b][EMAP[e]]
    d1 = v["D1mr"] + v["D1mw"]; ll = v["DLmr"] + v["DLmw"]; dref = v["Dr"] + v["Dw"]
    res.setdefault(b, {})[EMAP[e]] = {
        "cache_config": descs, "Ir": v["Ir"], "Dref": dref, "D1_miss": d1, "LL_miss_data": ll, "LL_miss_read": v["DLmr"],
        "I1_miss": v["I1mr"], "D1_miss_per_kIr": 1000 * d1 / v["Ir"], "LL_miss_per_kIr": 1000 * ll / v["Ir"],
        "D1_miss_rate": d1 / dref, "user_ms_median": r["user_ms"], "sys_ms_median": r["sys_ms"], "cpu_ms_median": r["cpu_ms"],
        "maxrss_mb_median": r["maxrss_kb"] / 1024, "minflt_median": r["minflt"],
        "G_instr_per_user_s": v["Ir"] / (r["user_ms"] / 1000) / 1e9}
json.dump(res, open(out, "w"), indent=1)
B = ["splay", "richards", "deltablue", "crypto", "raytrace", "earley-boyer", "regexp", "navier-stokes"]
print("| Benchmark | Engine | Instructions | G instr / user s | D1 misses / kI | 2 MiB LL misses / kI | LL data misses | User / sys CPU ms | Peak RSS MB | Minor faults |")
print("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
for b in B:
    for e in ("opt", "node22", "node24-maglev"):
        x = res.get(b, {}).get(e)
        if not x: continue
        print(f"| {b} | {e} | {x['Ir']/1e9:.2f}G | {x['G_instr_per_user_s']:.2f} | {x['D1_miss_per_kIr']:.2f} | {x['LL_miss_per_kIr']:.3f} | {x['LL_miss_data']/1e6:.2f}M | {x['user_ms_median']:.0f} / {x['sys_ms_median']:.0f} | {x['maxrss_mb_median']:.0f} | {x['minflt_median']:,.0f} |")
