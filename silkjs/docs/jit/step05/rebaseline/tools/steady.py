#!/usr/bin/env python3
"""steady.py --rounds N --cpu C --warm DIR --out OUT.json NAME='cmd args' ...

Runs the make_warm.py runners (w-<bench>.js) under each engine, interleaved: every round runs
every benchmark once per engine, with the engine order rotated per round. Records the 20 raw
chunk times of every Octane benchmark in the file (Crypto and EarleyBoyer have two), the
in-script total, and whole-process user+sys CPU. Any failed sample fails the whole run.
The JSON is rewritten after every round.
"""
import argparse, json, os, platform, resource, shlex, statistics, subprocess, sys, time

BENCH = ["richards", "deltablue", "crypto", "raytrace", "earley-boyer", "regexp", "splay", "navier-stokes"]


def run(cmd, cpu, env):
    b = resource.getrusage(resource.RUSAGE_CHILDREN)
    t0 = time.monotonic()
    r = subprocess.run(["taskset", "-c", str(cpu), *cmd], capture_output=True, env=env)
    wall = time.monotonic() - t0
    a = resource.getrusage(resource.RUSAGE_CHILDREN)
    out = r.stdout.decode("utf-8", "replace")
    if r.returncode != 0 or "done" not in out:
        sys.exit(f"FAIL {cmd}: rc={r.returncode} {r.stderr.decode('utf-8','replace')[:400]} {out[-400:]}")
    parts, chunks = [], None
    for line in out.splitlines():
        if line.startswith("CHUNKS "):
            chunks = [float(x) for x in line.split()[1:]]
        elif line.startswith("TIMES "):
            f = line.split()
            kv = {f[i]: float(f[i + 1]) for i in range(1, len(f) - 1, 2)}
            last = sorted(chunks[10:])
            med = (last[4] + last[5]) / 2
            parts.append({"chunks": chunks, "total": sum(chunks), "steady_total": med * 20,
                          "excess": sum(chunks) - med * 20, "reported": kv})
    if not parts:
        sys.exit(f"FAIL {cmd}: no TIMES line")
    return {"cpu_ms": 1000 * ((a.ru_utime - b.ru_utime) + (a.ru_stime - b.ru_stime)),
            "wall_ms": 1000 * wall, "maxrss_kb": a.ru_maxrss, "parts": parts,
            "total": sum(p["total"] for p in parts), "steady_total": sum(p["steady_total"] for p in parts),
            "excess": sum(p["excess"] for p in parts)}


def stats(xs):
    s = sorted(xs)
    return {"min": round(s[0], 3), "median": round(statistics.median(s), 3), "max": round(s[-1], 3), "n": len(s)}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--rounds", type=int, default=15)
    p.add_argument("--cpu", type=int, default=1)
    p.add_argument("--warm", required=True)
    p.add_argument("--only", default=",".join(BENCH))
    p.add_argument("--out", required=True)
    p.add_argument("engines", nargs="+")
    a = p.parse_args()
    engines = [(e.split("=", 1)[0], shlex.split(e.split("=", 1)[1])) for e in a.engines]
    env = {k: v for k, v in os.environ.items() if k not in ("NODE_OPTIONS", "BUN_OPTIONS")}
    env["SILKJS_PREPARSE_THREADS"] = "0"
    benches = a.only.split(",")
    res = {"meta": {"rounds": a.rounds, "cpu": a.cpu, "warm_dir": a.warm, "platform": platform.platform(),
                    "engines": {n: c for n, c in engines}, "started": time.strftime("%Y-%m-%dT%H:%M:%S%z")},
           "raw": {b: {n: [] for n, _ in engines} for b in benches}, "summary": {}}
    for rnd in range(a.rounds):
        for b in benches:
            f = rnd % len(engines)
            for n, cmd in engines[f:] + engines[:f]:
                res["raw"][b][n].append(run([*cmd, f"{a.warm}/w-{b}.js"], a.cpu, env))
        for b in benches:
            res["summary"][b] = {n: {k: stats([r[k] for r in rs]) for k in ("steady_total", "total", "excess", "cpu_ms", "maxrss_kb")}
                                 for n, rs in res["raw"][b].items()}
        res["meta"]["rounds_done"] = rnd + 1
        with open(a.out, "w") as fp:
            json.dump(res, fp, indent=1)
        print(f"round {rnd + 1}/{a.rounds} done {time.strftime('%H:%M:%S')}", flush=True)
    print("bench".ljust(14) + "".join(n.rjust(14) for n, _ in engines))
    for b in benches:
        print(b.ljust(14) + "".join(f"{res['summary'][b][n]['steady_total']['median']:.1f}".rjust(14) for n, _ in engines))


if __name__ == "__main__":
    main()
