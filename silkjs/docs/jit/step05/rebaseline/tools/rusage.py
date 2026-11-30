#!/usr/bin/env python3
"""rusage.py --rounds N --cpu C --fixed DIR --out OUT.json NAME='cmd args' ...

Whole-process resource use of the fixed-work x20 runners, from wait4(): user and system CPU,
peak RSS (ru_maxrss), minor and major page faults, voluntary and involuntary context switches.
Interleaved and rotated per round, pinned to one core. Any failure stops the run.
"""
import argparse, json, os, shlex, statistics, subprocess, sys, time

BENCH = ["splay", "richards", "deltablue", "crypto", "raytrace", "earley-boyer", "regexp", "navier-stokes"]


def run(cmd, cpu, env):
    t0 = time.monotonic()
    p = subprocess.Popen(["taskset", "-c", str(cpu), *cmd], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env)
    out = p.stdout.read()
    _, status, ru = os.wait4(p.pid, 0)
    p.returncode = os.waitstatus_to_exitcode(status)
    wall = time.monotonic() - t0
    if p.returncode != 0 or b"done" not in out:
        sys.exit(f"FAIL {cmd}: rc={p.returncode}")
    return {"user_ms": ru.ru_utime * 1000, "sys_ms": ru.ru_stime * 1000, "cpu_ms": (ru.ru_utime + ru.ru_stime) * 1000,
            "wall_ms": wall * 1000, "maxrss_kb": ru.ru_maxrss, "minflt": ru.ru_minflt, "majflt": ru.ru_majflt,
            "nvcsw": ru.ru_nvcsw, "nivcsw": ru.ru_nivcsw}


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--rounds", type=int, default=5)
    a.add_argument("--cpu", type=int, default=1)
    a.add_argument("--fixed", required=True)
    a.add_argument("--out", required=True)
    a.add_argument("engines", nargs="+")
    a = a.parse_args()
    engines = [(e.split("=", 1)[0], shlex.split(e.split("=", 1)[1])) for e in a.engines]
    env = {k: v for k, v in os.environ.items() if k not in ("NODE_OPTIONS", "BUN_OPTIONS")}
    env["SILKJS_PREPARSE_THREADS"] = "0"
    res = {"meta": {"rounds": a.rounds, "cpu": a.cpu, "engines": {n: c for n, c in engines}},
           "raw": {b: {n: [] for n, _ in engines} for b in BENCH}, "summary": {}}
    for rnd in range(a.rounds):
        for b in BENCH:
            f = rnd % len(engines)
            for n, cmd in engines[f:] + engines[:f]:
                res["raw"][b][n].append(run([*cmd, f"{a.fixed}/x20-{b}.js"], a.cpu, env))
    for b in BENCH:
        res["summary"][b] = {n: {k: statistics.median([r[k] for r in rs]) for k in rs[0]} for n, rs in res["raw"][b].items()}
    with open(a.out, "w") as fp:
        json.dump(res, fp, indent=1)
    for b in BENCH:
        print(b, json.dumps(res["summary"][b]))


if __name__ == "__main__":
    main()
