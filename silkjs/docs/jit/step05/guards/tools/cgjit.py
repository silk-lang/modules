"""Shared parsing: optimized regions from a --jit-dump stderr, per-address Ir from callgrind --dump-instr=yes."""
import bisect, collections, re
import capstone

def regions_of(err):
    regions = []; cur = None; pending = []; hdr = None; name = None
    for l in open(err, errors="replace"):
        if l.startswith("jit: optimizing "):
            name = l.split()[2].strip(); continue
        if l.startswith("jit: optimized ssa"):
            cur = []; continue
        if l.startswith("jit: optimized map"):
            p = l.split()[3:]
            pending.append(([int(x) for x in p[:-1]], int(p[-1]), cur, name)); cur = None; continue
        if cur is not None and l.startswith("  "):
            cur.append(l.rstrip()); continue
        m = re.match(r"jit: optimized code at (\d+) ([0-9a-f]+)", l)
        if m:
            offs, end, insts, nm = pending.pop(0)
            regions.append(dict(base=int(m.group(1)), code=bytes.fromhex(m.group(2)), offs=offs, end=end, insts=insts, name=nm))
    return regions

def addr_cost(cgf):
    cost = collections.Counter(); addr = 0; after = False
    for l in open(cgf):
        if l.startswith("calls="): after = True; continue
        f = l.split()
        if not f: continue
        a = f[0]
        if a.startswith("0x"): addr = int(a, 16)
        elif a[0] == "+" and a[1:].isdigit(): addr += int(a[1:])
        elif a[0] == "-" and a[1:].isdigit(): addr -= int(a[1:])
        elif a == "*": pass
        else: continue
        if after: after = False; continue
        if len(f) >= 3: cost[addr] += int(f[2])
    return cost

def opname(t):
    t = t.strip()
    t = t.split(" = ", 1)[1] if " = " in t.split("   @")[0] else t
    return t.split()[0]

MD = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_64)

def disasm(r):
    if "dis" not in r:
        r["dis"] = list(MD.disasm(r["code"], 0))
        r["at"] = {d.address: i for i, d in enumerate(r["dis"])}
    return r["dis"]

def jtarget(d):
    try: return int(d.op_str, 16)
    except ValueError: return None
