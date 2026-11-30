#!/usr/bin/env python3
"""tables.py REBASELINE_DIR: prints the README's markdown tables from steady.json, cold.json,
micro.json, rusage.json and cachegrind.json."""
import json, os, sys

d = sys.argv[1]
B = ["richards", "deltablue", "crypto", "raytrace", "earley-boyer", "regexp", "splay", "navier-stokes"]
NAMES = {"richards": "Richards", "deltablue": "DeltaBlue", "crypto": "Crypto", "raytrace": "RayTrace",
         "earley-boyer": "EarleyBoyer", "regexp": "RegExp", "splay": "Splay", "navier-stokes": "NavierStokes"}
E = ["opt", "baseline", "interp", "node22", "node24-maglev"]
V8 = "node24-maglev"


def f(x, nd=1):
    return f"{x:,.{nd}f}"


def load(n):
    p = os.path.join(d, n)
    return json.load(open(p)) if os.path.exists(p) else None


s = load("steady.json")
if s:
    print(f"### Steady state (in-script ms, median chunk of the last 10, x20; median / min over {s['meta']['rounds_done']} runs)\n")
    print("| Benchmark | " + " | ".join(E) + " | opt / node22 | opt / node24 |")
    print("| --- |" + " ---: |" * (len(E) + 2))
    for b in B:
        r = s["summary"].get(b)
        if not r: continue
        cells = [f"{f(r[e]['steady_total']['median'])} / {f(r[e]['steady_total']['min'])}" for e in E]
        o = r["opt"]["steady_total"]["median"]
        print(f"| {NAMES[b]} | " + " | ".join(cells) + f" | {o / r['node22']['steady_total']['median']:.2f}x | {o / r[V8]['steady_total']['median']:.2f}x |")
    print(f"\n### In-script total of the 20 chunks (ms, median / min) and warm-up excess (total minus steady state, median)\n")
    print("| Benchmark | " + " | ".join(f"{e} total" for e in E) + " | " + " | ".join(f"{e} excess" for e in E) + " |")
    print("| --- |" + " ---: |" * (2 * len(E)))
    for b in B:
        r = s["summary"].get(b)
        if not r: continue
        print(f"| {NAMES[b]} | " + " | ".join(f"{f(r[e]['total']['median'],0)} / {f(r[e]['total']['min'],0)}" for e in E) + " | "
              + " | ".join(f"{f(r[e]['excess']['median'],0)}" for e in E) + " |")
c = load("cold.json")
if c:
    print(f"\n### Cold whole-process CPU (user+sys ms, x20 runner; median / min / IQR over {c['meta']['rounds']} rounds)\n")
    print("| Benchmark | " + " | ".join(E) + " | opt / node22 | opt / node24 |")
    print("| --- |" + " ---: |" * (len(E) + 2))
    for b in B:
        r = c["benchmarks"].get(b)
        if not r: continue
        cells = [(f"{f(r[e]['median_ms'],0)} / {f(r[e]['min_ms'],0)} / {f(r[e]['iqr_ms'],0)}" if r[e]["ok"] else "FAIL") for e in E]
        o = r["opt"]["median_ms"]
        print(f"| {NAMES[b]} | " + " | ".join(cells) + f" | {o / r['node22']['median_ms']:.2f}x | {o / r[V8]['median_ms']:.2f}x |")
m = load("micro.json")
if m:
    print(f"\n### Micro models (ns; median over {m['meta']['rounds_done']} processes of each process's figure, min in brackets)\n")
    print("| Kernel (figure) | " + " | ".join(E) + " | opt / node22 | opt / node24 |")
    print("| --- |" + " ---: |" * (len(E) + 2))
    rows = [("fib", "best_ns", "fib(27), best of 15 per process, ns/source call"), ("fib", "med_ns", "fib(27), median of 15 per process"),
            ("tree-sum", "best_ns", "tree-sum, best, ns/call"), ("tree-sum", "med_ns", "tree-sum, median, ns/call"),
            ("alloc", "ns", "alloc, best of 5, ns/iteration"), ("am3", "ns", "am3, best of 5, ns/inner iteration"),
            ("lin_solve", "ns", "lin_solve, best of 5, ns/inner iteration")]
    for k, fld, label in rows:
        r = m["summary"].get(k)
        if not r: continue
        cells = [f"{r[e][fld]['median']:.2f} ({r[e][fld]['min']:.2f})" for e in E]
        o = r["opt"][fld]["median"]
        print(f"| {label} | " + " | ".join(cells) + f" | {o / r['node22'][fld]['median']:.2f}x | {o / r[V8][fld]['median']:.2f}x |")
