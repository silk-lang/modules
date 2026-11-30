#!/usr/bin/env python3
"""calib.py DIR: fits user CPU = a * instructions + b * (beyond-L2 data misses) over the model runs
(median user ms of model-time.json against cachegrind.json counts of the same cell), then applies
the fit to the real engines (real-splay.json, real-boyer.json against their cachegrind counts).
Prints the fit, its residuals, and predicted against measured user CPU for each real run."""
import json, os, statistics, sys

D = sys.argv[1]
mt = json.load(open(os.path.join(D, "model-time.json")))
cg = json.load(open(os.path.join(D, "cachegrind.json")))

rows = []
for name, rs in mt["raw"].items():
    b, n, v = name.split("-", 2)
    key = "%s_%s.%s" % (b, v, n)
    if key in cg:
        rows.append((key, cg[key]["Ir"], cg[key]["LLd"], statistics.median(x["user_ms"] for x in rs)))

# least squares without intercept: y = a x1 + b x2
s11 = sum(r[1] * r[1] for r in rows); s22 = sum(r[2] * r[2] for r in rows); s12 = sum(r[1] * r[2] for r in rows)
s1y = sum(r[1] * r[3] for r in rows); s2y = sum(r[2] * r[3] for r in rows)
det = s11 * s22 - s12 * s12
a = (s1y * s22 - s2y * s12) / det
b = (s2y * s11 - s1y * s12) / det
print("fit over %d model runs: user_ms = %.4f ns/instr * Ir + %.1f ns/miss * LLd" % (len(rows), a * 1e6, b * 1e6))
res = []
for key, ir, ll, y in rows:
    p = a * ir + b * ll
    res.append(abs(p - y) / y)
    print("  %-26s Ir %7.0fM LLd %6.2fM user %7.1f fit %7.1f (%+.0f%%) misses %.0f%% of fit" % (key, ir / 1e6, ll / 1e6, y, p, 100 * (p - y) / y, 100 * b * ll / p))
print("  median |error| %.0f%%, max %.0f%%" % (100 * statistics.median(res), 100 * max(res)))

print("real engines (measured user ms: median of the timed matrix; counts: cachegrind):")
for f, pre in (("real-splay.json", "s-splay-"), ("real-boyer.json", "s-boyer-")):
    p = os.path.join(D, f)
    if not os.path.exists(p):
        continue
    real = json.load(open(p))
    for name, rs in real["raw"].items():
        eng, size = name.rsplit("-", 1)
        key = "real-%s-%s%s" % (eng, pre, size)
        if key not in cg:
            continue
        y = statistics.median(x["user_ms"] for x in rs)
        ir, ll = cg[key]["Ir"], cg[key]["LLd"]
        pr = a * ir + b * ll
        print("  %-28s Ir %7.0fM LLd %6.2fM user %7.1f fit %7.1f (%+.0f%%) misses %.0f%% of fit" % (key, ir / 1e6, ll / 1e6, y, pr, 100 * (pr - y) / y, 100 * b * ll / pr))
