import sys, os, re, collections, bisect
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cgjit import regions_of, opname
err, cgf, pat = sys.argv[1], sys.argv[2], sys.argv[3]
regions = regions_of(err); starts = sorted((r["base"], k) for k, r in enumerate(regions))
names = {}; cfn = None; addr = 0; pending = False; incl = collections.Counter()
for l in open(cgf):
    if l.startswith(("fn=", "cfn=")):
        m = re.match(r"c?fn=\((\d+)\)(?: (.*))?", l.strip())
        if m.group(2): names[m.group(1)] = m.group(2)
        if l.startswith("cfn="): cfn = names.get(m.group(1), "")
        continue
    if l.startswith("calls="): pending = True; continue
    f = l.split()
    if not f: continue
    a = f[0]
    if a.startswith("0x"): addr = int(a, 16)
    elif a[0] in "+-" and a[1:].isdigit(): addr += int(a)
    elif a == "*": pass
    else: continue
    if pending:
        pending = False
        if cfn and re.search(pat, cfn):
            i = bisect.bisect_right(starts, (addr, 10**9)) - 1
            if i >= 0:
                b, k = starts[i]; r = regions[k]
                if addr < b + len(r["code"]):
                    off = addr - b; j = bisect.bisect_right(r["offs"], off) - 1
                    incl[(k, r["name"], r["insts"][j].strip()[:70] if 0 <= j < len(r["insts"]) and off < r["end"] else "(out of line)")] += int(f[2]) if len(f) > 2 else 0
for k, v in incl.most_common(10): print("%12d  %s" % (v, k))
