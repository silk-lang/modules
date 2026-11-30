#!/usr/bin/env python3
"""CPU ms (user+sys, whole process, pinned to one core) of the eight fixed-work x20 benchmarks
under named engine configurations, interleaved and rotated per round.

    FIXED=<dir of x20-*.js> engines.py --rounds 15 --cpu 1 --out out.json NAME='cmd args' NAME2='cmd args' ...

Every round must succeed (exit 0 and 'done' in stdout); any failure marks the cell FAIL
rather than silently dropping failed samples. Saves raw per-round samples, min, median, IQR,
max, and run metadata to --out.
"""
import argparse, json, os, platform, resource, shlex, statistics, subprocess, sys

FIXED = os.environ.get("FIXED", "modules/jit/prof/bench/fixed")  # lib-silkjs: the fixed-work x20 runners
BENCH = ["richards", "deltablue", "crypto", "raytrace", "earley-boyer", "regexp", "splay", "navier-stokes"]


def cpu_seconds(command, cpu, env):
    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    r = subprocess.run(["taskset", "-c", str(cpu), *command], capture_output=True, env=env)
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    if r.returncode != 0 or b"done" not in r.stdout:
        return None, r.returncode, r.stderr.decode("utf-8", "replace")[:200]
    return (after.ru_utime - before.ru_utime) + (after.ru_stime - before.ru_stime), 0, ""


def summarize(samples_ms, failures):
    if failures or not samples_ms:
        return {
            "ok": False,
            "samples_ms": samples_ms,
            "n": len(samples_ms),
            "failures": failures,
            "median_ms": None,
        }
    s = sorted(samples_ms)
    q = statistics.quantiles(s, n=4) if len(s) >= 4 else [s[0], statistics.median(s), s[-1]]
    return {
        "ok": True,
        "samples_ms": [round(x, 3) for x in samples_ms],
        "n": len(samples_ms),
        "failures": 0,
        "min_ms": round(s[0], 3),
        "median_ms": round(statistics.median(s), 3),
        "iqr_ms": round(q[2] - q[0], 3),
        "max_ms": round(s[-1], 3),
    }


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--rounds", type=int, default=15)
    p.add_argument("--cpu", type=int, default=1)
    p.add_argument("--only", default=",".join(BENCH))
    p.add_argument("--out")
    p.add_argument("engines", nargs="+")
    a = p.parse_args()
    engines = []
    for e in a.engines:
        name, cmd = e.split("=", 1)
        engines.append((name, shlex.split(cmd)))
    env = {k: v for k, v in os.environ.items() if k not in ("NODE_OPTIONS", "BUN_OPTIONS")}
    env["SILKJS_PREPARSE_THREADS"] = "0"
    result = {
        "meta": {
            "rounds": a.rounds,
            "cpu": a.cpu,
            "fixed_dir": FIXED,
            "platform": platform.platform(),
            "engines": {n: cmd for n, cmd in engines},
        },
        "benchmarks": {},
    }
    any_failed = False
    print("bench".ljust(14) + "".join(n.rjust(12) for n, _ in engines), flush=True)
    for b in a.only.split(","):
        path = f"{FIXED}/x20-{b}.js"
        times = {n: [] for n, _ in engines}
        fails = {n: 0 for n, _ in engines}
        for rnd in range(a.rounds):
            f = rnd % len(engines)
            for n, cmd in engines[f:] + engines[:f]:
                t, rc, err = cpu_seconds([*cmd, path], a.cpu, env)
                if t is None:
                    fails[n] += 1
                    any_failed = True
                    print(f"FAIL {b} {n} round {rnd}: rc={rc} {err}", file=sys.stderr, flush=True)
                else:
                    times[n].append(t * 1000.0)
        result["benchmarks"][b] = {n: summarize(times[n], fails[n]) for n, _ in engines}
        row = []
        for n, _ in engines:
            cell = result["benchmarks"][b][n]
            row.append(f"{cell['median_ms']:.1f}".rjust(12) if cell["ok"] else "FAIL".rjust(12))
        print(b.ljust(14) + "".join(row), flush=True)
    if a.out:
        with open(a.out, "w") as fp:
            json.dump(result, fp, indent=2)
    if any_failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
