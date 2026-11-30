#!/usr/bin/env python3
"""CPU ms (user+sys, whole process, pinned to one core) of the eight fixed-work x20 benchmarks
under named engine configurations, interleaved and rotated per round; median per cell.

    FIXED=<dir of x20-*.js> engines.py --rounds 5 --cpu 1 --out out.json NAME='cmd args' NAME2='cmd args' ...
"""
import argparse, json, os, resource, shlex, statistics, subprocess, sys

FIXED = os.environ.get("FIXED", "modules/jit/prof/bench/fixed")  # lib-silkjs: the fixed-work x20 runners
BENCH = ["richards", "deltablue", "crypto", "raytrace", "earley-boyer", "regexp", "splay", "navier-stokes"]


def cpu_seconds(command, cpu, env):
    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    r = subprocess.run(["taskset", "-c", str(cpu), *command], capture_output=True, env=env)
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    if r.returncode != 0 or b"done" not in r.stdout:
        return None
    return (after.ru_utime - before.ru_utime) + (after.ru_stime - before.ru_stime)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--rounds", type=int, default=3)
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
    result = {}
    print("bench".ljust(14) + "".join(n.rjust(12) for n, _ in engines), flush=True)
    for b in a.only.split(","):
        path = f"{FIXED}/x20-{b}.js"
        times = {n: [] for n, _ in engines}
        for rnd in range(a.rounds):
            f = rnd % len(engines)
            for n, cmd in engines[f:] + engines[:f]:
                t = cpu_seconds([*cmd, path], a.cpu, env)
                if t is not None:
                    times[n].append(t)
        result[b] = {n: (round(statistics.median(v) * 1000, 1) if v else None) for n, v in times.items()}
        print(b.ljust(14) + "".join((f"{result[b][n]:.0f}" if result[b][n] is not None else "FAIL").rjust(12) for n, _ in engines), flush=True)
    if a.out:
        json.dump(result, open(a.out, "w"), indent=1)


if __name__ == "__main__":
    main()
