#!/usr/bin/env python3
"""breakdown.py ERR CG [--json out] : where a JIT shell run's instructions go.

ERR: stderr of a run with --jit-dump; CG: callgrind --dump-instr=yes output of the same run.
Prints self instructions by category (engine functions grouped by name, JIT code regions),
optimized code by SSA operation, and optimized + baseline code by machine-instruction class.
Regexp code (regions named by "jit: regexp code at" dump lines, step 5) is the category
code:regexp with a machine-class table of its own; the engine's matcher, js_regexp_matcher,
counts as regexp.
"""
import bisect, collections, json, re, sys
import capstone

err, cgf = sys.argv[1], sys.argv[2]
jout = sys.argv[sys.argv.index("--json") + 1] if "--json" in sys.argv else None

# ---- JIT regions from the dump
regions = []  # (addr, size, kind, code bytes, offs, end, insts)
cur = None; pending = []
for l in open(err, errors="replace"):
    if l.startswith("jit: optimized ssa"):
        cur = []; continue
    if l.startswith("jit: optimized map"):
        p = l.split()[3:]
        pending.append(([int(x) for x in p[:-1]], int(p[-1]), cur)); cur = None; continue
    if cur is not None and l.startswith("  "):
        cur.append(l.strip()); continue
    m = re.match(r"jit: (optimized|baseline|regexp) code at (\d+) ([0-9a-f]+)", l)
    if m:
        code = bytes.fromhex(m.group(3))
        if m.group(1) == "regexp":
            regions.append((int(m.group(2)), len(code), "regexp", code, None, None, None))
        elif m.group(1) == "optimized":
            offs, end, insts = pending.pop(0)
            regions.append((int(m.group(2)), len(code), "opt", code, offs, end, insts))
        else:
            regions.append((int(m.group(2)), len(code), "base", code, None, None, None))
regions.sort(key=lambda r: r[0])
starts = [r[0] for r in regions]

def region_of(a):
    i = bisect.bisect_right(starts, a) - 1
    if i >= 0 and a < regions[i][0] + regions[i][1]:
        return i
    return -1

# ---- callgrind parse: per-address self cost, and per-function self cost
names = {}
fncost = collections.Counter()
addrcost = collections.Counter()
fn = None; addr = 0; after_call = False; total = 0
for l in open(cgf):
    if l.startswith("fn="):
        m = re.match(r"fn=\((\d+)\)(?: (.*))?", l.strip())
        if m.group(2): names[m.group(1)] = m.group(2)
        fn = names.get(m.group(1), m.group(1)); continue
    if l.startswith(("cfn=", "cfi=", "cob=", "fl=", "fi=", "fe=", "ob=")):
        m = re.match(r"cfn=\((\d+)\) (.*)", l.strip())
        if m: names[m.group(1)] = m.group(2)
        continue
    if l.startswith("calls="):
        after_call = True; continue
    f = l.split()
    if not f: continue
    a = f[0]
    if a.startswith("0x"): addr = int(a, 16)
    elif a[0] == "+" and a[1:].isdigit(): addr += int(a[1:])
    elif a[0] == "-" and a[1:].isdigit(): addr -= int(a[1:])
    elif a == "*": pass
    else: continue
    if after_call:
        after_call = False; continue
    if len(f) >= 3:
        n = int(f[2]); total += n
        addrcost[addr] += n
        fncost[fn] += n

# ---- categories
CATS = [
    ("regexp", r"js_regexp_matcher"),
    ("rc/free", r"js_gc\.silk::(release|destroy|drain|queue|decrement|free|finalize|detach|deferZero|queueZero|releaseLast|releaseHeap|releaseProperty)|Strings::release|releaseString|destroyFlat|js_strings\.silk::release|releaseDeferred|js_heap\.silk::destroy"),
    ("collector", r"js_gc\.silk::(collect|decrementPass|unreachablePass|scan|mark|trace|sweep|ageYoung|tenure|gcPass|restore|freeCycles|incrementPass)|Tracer::|traceCorePayload|traceClass"),
    ("alloc", r"runtime_memory|allocate|Allocator|arrayWithCapacity|takeSpare|malloc|calloc|realloc|_int_free|cfree|\bfree\b|memset|ThinList|Arena|arena"),
    ("jit-compiler", r"silkjs-jit:|ssa_|x64_|asm_x64|code_memory|baseline\.silk|jit_runtime|jit_recompile"),
    ("interpreter", r"js_vm\.silk::(run|interpret|execute|dispatch|step)|js_interpreter|genericStep|js_vm_dispatch"),
    ("vm-calls/frames", r"js_vm\.silk::baseline|js_vm_activation|js_baseline|callInlined|resumeInlined|STUB|js_vm\.silk::call|jitCall|enterFrame|leaveFrame|StackFrame"),
    ("property/IC", r"js_vm_property_ops|js_compiled_objects|js_compiled_inline|js_shapes|getField|putField|readField|findOwnProperty|js_properties|Shape"),
    ("regexp", r"regexp|lre_|libregexp"),
    ("strings", r"js_string|js_strings|rope|Rope|concat|atom"),
    ("builtins", r"intrinsics|js_array|js_math|js_number|js_object|js_function|pushOne"),
    ("parse/compile-bytecode", r"js_parse|js_compiler|js_lexer|preparse|js_scopes|emit"),
]
CATRE = [(c, re.compile(p)) for c, p in CATS]

def catof(name):
    for c, r in CATRE:
        if r.search(name or ""): return c
    return "other-engine"

cats = collections.Counter()
other = collections.Counter()
jit_by_kind = collections.Counter()
for a, n in addrcost.items():
    i = region_of(a)
    if i >= 0:
        jit_by_kind[regions[i][2]] += n
# function-level for non-JIT
for name, n in fncost.items():
    if name and name.startswith("0x"): continue
    c = catof(name)
    cats[c] += n
    if c == "other-engine": other[name] += n
# JIT code (fn names like 0x....)
for k, n in jit_by_kind.items():
    cats["code:" + k] += n
unk = total - sum(cats.values())
if unk: cats["unattributed"] += unk

# ---- per SSA op in optimized code, per machine-instruction class in jit code
md = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_64)
ops = collections.Counter()
mcls = {"opt": collections.Counter(), "base": collections.Counter(), "regexp": collections.Counter()}

def opname(t):
    t = t.split(" = ")[-1] if " = " in t else t
    return t.split()[0]

dis_cache = {}
def insn_at(i, off):
    if i not in dis_cache:
        r = regions[i]; d = {}
        for ins in md.disasm(r[3], 0):
            d[ins.address] = (ins.mnemonic, ins.op_str)
        dis_cache[i] = d
    return dis_cache[i].get(off)

def mclass(mn, op):
    if mn in ("add", "sub", "inc", "dec") and op.startswith("dword ptr [") and op.endswith(", 1") and "rsp" not in op and "rbp" not in op:
        return "rc-count"
    if mn.startswith("j") or mn in ("cmp", "test") and False:
        pass
    if mn.startswith("call") or mn == "ret": return "call/ret"
    if mn.startswith("j"): return "branch"
    if mn in ("cmp", "test"): return "compare"
    mem = "[" in op
    if mn.startswith("mov") or mn == "lea":
        if mem and ("rsp" in op or "rbp" in op): return "move frame/spill"
        if mem: return "move heap"
        return "move reg"
    if mn in ("push", "pop"): return "push/pop"
    if mn.startswith(("add", "sub", "imul", "and", "or", "xor", "shl", "shr", "sar", "inc", "dec", "neg", "not", "cvt", "mul", "div", "sqrt")):
        return "arith"
    return "other"

for a, n in addrcost.items():
    i = region_of(a)
    if i < 0: continue
    r = regions[i]; off = a - r[0]
    ins = insn_at(i, off)
    if ins: mcls[r[2]][mclass(*ins)] += n
    if r[2] == "opt":
        offs, end, insts = r[4], r[5], r[6]
        if off >= end: ops["(out-of-line)"] += n
        else:
            k = bisect.bisect_right(offs, off) - 1
            ops[opname(insts[k]) if 0 <= k < len(insts) else "(prologue)"] += n

def pct(v, t): return "%5.1f%%" % (100.0 * v / t) if t else "  -  "
print("total Ir %d" % total)
print("by category:")
for c, v in cats.most_common(): print("  %-24s %6s %14d" % (c, pct(v, total), v))
print("top other-engine:")
for c, v in other.most_common(12): print("    %-80s %12d" % (c[:80], v))
optt = jit_by_kind["opt"]
print("optimized code by SSA op (of %d):" % optt)
for c, v in ops.most_common(18): print("  %-22s %6s %13d" % (c, pct(v, optt), v))
for k in ("opt", "base", "regexp"):
    t = sum(mcls[k].values())
    if k == "regexp" and not t: continue
    print("%s code by machine class (of %d):" % (k, t))
    for c, v in mcls[k].most_common(): print("  %-22s %6s %13d" % (c, pct(v, t), v))
if jout:
    json.dump({"total": total, "cats": cats, "ops": ops, "mcls": mcls, "other": dict(other.most_common(40))}, open(jout, "w"), indent=1)
