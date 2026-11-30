import json, sys, collections
prof = json.load(open(sys.argv[1])); symf = sys.argv[2]; top = int(sys.argv[3]) if len(sys.argv) > 3 else 25
sym = {}
for line in open(symf):
    p = line.rstrip("\n").split("\t")
    if len(p) >= 3: sym[p[0]] = p[2].split("::")[-1][:90]
self_c = collections.Counter(); total_c = collections.Counter(); n = 0
for th in prof["threads"]:
    st = th["stringArray"]
    ft = th["funcTable"]; fr = th["frameTable"]; stk = th["stackTable"]; smp = th["samples"]
    def fname(frame):
        f = fr["func"][frame]; s = st[ft["name"][f]]
        return sym.get(s, s)
    for sidx in smp["stack"]:
        if sidx is None: continue
        n += 1; seen = set(); first = True; s = sidx
        while s is not None:
            nm = fname(stk["frame"][s])
            if first: self_c[nm] += 1; first = False
            if nm not in seen: total_c[nm] += 1; seen.add(nm)
            s = stk["prefix"][s]
print(f"samples {n}")
for nm, c in self_c.most_common(top): print(f"{100*c/n:5.1f}% self {100*total_c[nm]/n:5.1f}% total  {nm}")
