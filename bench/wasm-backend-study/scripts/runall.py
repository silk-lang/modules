#!/usr/bin/env python3
"""runall.py DIR [REPS] [VARIANTS...]: runs every workload of the suite for each variant
(default llvm direct), interleaved, REPS times; prints the median metric per workload and ratio."""
import subprocess, sys, time, re, statistics, os, json
S = "/tmp/claude-0/-home-user-modules/8753b6e7-d141-5c24-a3db-d5e5f13d7db6/scratchpad"
M = "/home/user/modules"
d = sys.argv[1]; reps = int(sys.argv[2]) if len(sys.argv) > 2 else 5
variants = sys.argv[3:] or ["llvm", "direct"]
W = f"{S}/bin/wasmtime"
ENGINE = os.environ.get("ENGINE", "wasmtime")
def run(mod, args):
    if ENGINE == "v8":
        cmd = ["node", "--no-warnings", "--stack-size=3000"] + os.environ.get("NODEFLAGS", "").split() + [f"{S}/v8run.mjs", f"{d}/{mod[:-6]}.wasm"] + args
    else:
        cmd = [W, "run", "--allow-precompiled", "-W", "max-wasm-stack=8388608", "--dir", "/", f"{d}/{mod}"] + args
    if os.environ.get("PIN"): cmd = ["taskset", "-c", os.environ["PIN"]] + cmd
    t0 = time.perf_counter(); p = subprocess.run(cmd, capture_output=True, text=True, timeout=600); t = time.perf_counter() - t0
    return p.returncode, p.stdout + p.stderr, t
corp = f"{M}/lib/fonts/modules/shape/bench/corpora"
F = f"{S}/fonts"
workloads = []  # (name, module, args, extractor) extractor(output, wall) -> dict name->value(lower better)
def crdt(o, t):
    return {"crdt/" + m.group(1).replace(" ", ""): float(m.group(2)) for m in re.finditer(r"^(\S+(?: x\d+)?) (\d+) ms", o, re.M)}
workloads.append(("crdt", "crdt-bench", [], crdt))
for w in ["cmap", "glyf", "hmtx"]:
    workloads.append((f"fparse/{w}", "font-parse-bench", [w, f"{F}/NotoSans-Regular.ttf"], lambda o, t, w=w: {f"fparse/{w}": t * 1000}))
for w in ["cff", "cffsub"]:
    workloads.append((f"fparse/{w}", "font-parse-bench", [w, f"{F}/NotoSansCJKsc-Regular.otf"], lambda o, t, w=w: {f"fparse/{w}": t * 1000}))
for mode in ["words", "lines"]:
    for font, txt in [("NotoSans-Regular.ttf", "latin-prose.txt"), ("NotoNaskhArabic-Regular.ttf", "arabic.txt"),
                      ("NotoSansDevanagari-Regular.ttf", "devanagari.txt"), ("NotoSansCJKsc-Regular.otf", "cjk.txt"), ("JetBrainsMono-Regular.ttf", "code.txt")]:
        key = f"shape/{mode}/{txt[:-4]}"
        workloads.append((key, "font-shape-bench", [mode, f"{F}/{font}", f"{corp}/{txt}"],
            lambda o, t, key=key: {key: float(re.search(r"ns/call ([\d.]+)", o).group(1))} if re.search(r"ns/call ([\d.]+)", o) else {}))
def css(o, t):
    r = {}; doc = None
    for line in o.splitlines():
        m = re.match(r"^(\w+)\b", line)
        if m and not line.startswith(" "): doc = m.group(1)
        m = re.search(r"first layout, median\s+([\d.]+) ms", line)
        if m: r[f"css/{doc}"] = float(m.group(1))
    return r
workloads.append(("css", "css-layout-first-bench", ["--runs", "5"], css))
extra = json.loads(os.environ.get("EXTRA", "[]"))
only = os.environ.get("ONLY")
res = {}
for rep in range(reps):
    for name, mod, args, ex in workloads:
        if only and not re.search(only, name): continue
        for v in variants:
            f = f"{mod}.{v}.cwasm"
            if not os.path.exists(f"{d}/{f}"): continue
            rc, o, t = run(f, args)
            if rc != 0:
                res.setdefault((name, v), {})["FAIL"] = o.strip().splitlines()[0][:100] if o.strip() else f"rc={rc}"
                continue
            for k, val in ex(o, t).items():
                res.setdefault((k, v), {}).setdefault("vals", []).append(val)
keys = sorted({k for k, _ in res})
print(f"{'workload':28}" + "".join(f"{v:>12}" for v in variants) + "".join(f"{v+'/llvm':>14}" for v in variants[1:]))
ratios = {v: [] for v in variants[1:]}
for k in keys:
    row = f"{k:28}"; meds = {}
    for v in variants:
        e = res.get((k, v), {})
        if "vals" in e: meds[v] = statistics.median(e["vals"]); row += f"{meds[v]:12.2f}"
        elif "FAIL" in e: row += f"{'FAIL':>12}"
        else: row += f"{'-':>12}"
    for v in variants[1:]:
        if v in meds and "llvm" in meds: r = meds[v] / meds["llvm"]; ratios[v].append(r); row += f"{r:14.3f}"
        else: row += f"{'-':>14}"
    print(row)
for v, rs in ratios.items():
    if rs: print(f"geomean {v}/llvm over {len(rs)} workloads: {statistics.geometric_mean(rs):.3f}  (worst {max(rs):.3f}, best {min(rs):.3f})")
for v in variants[1:]:
    mr = [min(res[(k, v)]["vals"]) / min(res[(k, "llvm")]["vals"]) for k in keys if "vals" in res.get((k, v), {}) and "vals" in res.get((k, "llvm"), {})]
    if mr: print(f"min-geomean {v}/llvm over {len(mr)} workloads: {statistics.geometric_mean(mr):.3f}")
json.dump({f"{k}|{v}": e for (k, v), e in res.items()}, open(f"{d}/results.json", "w"), indent=1)
