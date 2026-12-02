#!/usr/bin/env python3
"""opdiff.py A B: two opclass.py outputs, the change of each operation's instructions per iteration (0.05 or more)."""
import sys
def load(p):
    d = {}
    for l in open(p):
        f = l.split()
        if len(f) > 4 and f[0] not in ("op", "optimized", "total", "checks") and not l.startswith(" "):
            try: d[f[0]] = float(f[3])
            except ValueError: pass
        if l.startswith("checks by"): break
    return d
a, b = load(sys.argv[1]), load(sys.argv[2])
for k in sorted(set(a) | set(b), key=lambda k: (b.get(k, 0) - a.get(k, 0))):
    if abs(b.get(k, 0) - a.get(k, 0)) >= 0.05: print("%-14s %8.2f %8.2f %+8.2f" % (k, a.get(k, 0), b.get(k, 0), b.get(k, 0) - a.get(k, 0)))
