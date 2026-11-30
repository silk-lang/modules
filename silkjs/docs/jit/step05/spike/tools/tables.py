#!/usr/bin/env python3
"""tables.py DIR: prints the README's tables from DIR/{real-splay,real-boyer,model-time,refruns}.json
and DIR/cachegrind.json (cgsum.py output). Figures are median (fastest) over the rounds."""
import json, math, os, statistics, sys

D = sys.argv[1]


def load(name):
    p = os.path.join(D, name)
    return json.load(open(p)) if os.path.exists(p) else None


def med(rs, k):
    return statistics.median(x[k] for x in rs)


def mn(rs, k):
    return min(x[k] for x in rs)


def mm(rs, k, fmt="%.0f"):
    return (fmt + " (" + fmt + ")") % (med(rs, k), mn(rs, k))


VARIANTS = [("v16h0m1d0", "16 B, SilkJS cells, RC runs, counted locals"),
            ("v16h0m1d1", "16 B, SilkJS cells, RC runs, deferred"),
            ("v16h0m3d1", "16 B, SilkJS cells, RC Immix, deferred"),
            ("v16h0m2d1", "16 B, SilkJS cells, tracing Immix"),
            ("v8h0m1d1", "8 B, SilkJS cells, RC runs, deferred"),
            ("v8h0m3d1", "8 B, SilkJS cells, RC Immix, deferred"),
            ("v8h0m2d1", "8 B, SilkJS cells, tracing Immix"),
            ("v16h1m1d1", "16 B, slim cells, RC runs, deferred"),
            ("v16h1m2d1", "16 B, slim cells, tracing Immix"),
            ("v8h1m1d0", "8 B, slim cells, RC runs, counted locals"),
            ("v8h1m1d1", "8 B, slim cells, RC runs, deferred"),
            ("v8h1m3d1", "8 B, slim cells, RC Immix, deferred"),
            ("v8h1m2d1", "8 B, slim cells, tracing Immix")]

real = load("real-splay.json")
if real:
    print("## real Splay, sized\n")
    print("| Engine | N | Setup | 80 runs | steady | TearDown | CPU | sys | peak RSS MB |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for eng in ("opt", "interp", "node22", "node24"):
        for n in (1000, 8000, 32000):
            rs = real["raw"]["%s-%d" % (eng, n)]
            print("| %s | %d | %s | %s | %s | %s | %s | %s | %.0f |" % (eng, n, mm(rs, "setup"), mm(rs, "runs"), mm(rs, "steady", "%.1f"),
                  mm(rs, "teardown"), mm(rs, "cpu_ms"), mm(rs, "sys_ms"), med(rs, "maxrss_mb")))
    print()

boy = load("real-boyer.json")
if boy:
    print("## real Boyer, sized\n")
    print("| Engine | keep | 40 runs | steady | slowest run | CPU | peak RSS MB |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    for eng in ("opt", "interp", "node22", "node24"):
        for k in (0, 8, 48):
            rs = boy["raw"]["%s-%d" % (eng, k)]
            print("| %s | %d | %s | %s | %s | %s | %.0f |" % (eng, k, mm(rs, "total"), mm(rs, "steady"), mm(rs, "max_run", "%.1f"),
                  mm(rs, "cpu_ms"), med(rs, "maxrss_mb")))
    print()

mt = load("model-time.json")
cg = load("cachegrind.json") or {}
if mt:
    print("## model Splay\n")
    print("| Variant | N | Setup | 80 runs | steady | TearDown | collector ms (max pause) | RMS pause | footprint MB | Ir | D1 / kI | LL / kI |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for n in (1000, 8000, 32000):
        for v, desc in VARIANTS:
            rs = mt["raw"]["splay-%d-%s" % (n, v)]
            c = cg.get("splay_%s.%d" % (v, n))
            cgs = "| %.0fM | %.2f | %.2f" % (c["Ir"] / 1e6, c["D1_per_kI"], c["LL_per_kI"]) if c else "| | |"
            gc = "%.0f (%.1f)" % (med(rs, "gc_ms"), med(rs, "gc_max")) if med(rs, "gcs") else "0"
            print("| %s | %d | %s | %s | %s | %s | %s | %.3f | %.0f %s |" % (desc, n, mm(rs, "setup", "%.1f"), mm(rs, "runs", "%.1f"),
                  mm(rs, "steady", "%.1f"), mm(rs, "teardown", "%.1f"), gc, med(rs, "rms"), med(rs, "footprint_mb"), cgs))
    print()
    print("## model EarleyBoyer (Boyer)\n")
    print("| Variant | keep | 40 runs | steady | slowest run | collector ms (max pause) | footprint MB | Ir | D1 / kI | LL / kI |")
    print("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |")
    for k in (1, 8, 48):
        for v, desc in VARIANTS:
            rs = mt["raw"]["eb-%d-%s" % (k, v)]
            c = cg.get("eb_%s.%d" % (v, k))
            cgs = "| %.0fM | %.2f | %.2f" % (c["Ir"] / 1e6, c["D1_per_kI"], c["LL_per_kI"]) if c else "| | |"
            gc = "%.0f (%.1f)" % (med(rs, "gc_ms"), med(rs, "gc_max")) if med(rs, "gcs") else "0"
            print("| %s | %d | %s | %s | %s | %s | %.0f %s |" % (desc, k, mm(rs, "total", "%.1f"), mm(rs, "steady", "%.1f"),
                  mm(rs, "max_run", "%.1f"), gc, med(rs, "footprint_mb"), cgs))
    print()
