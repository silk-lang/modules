#!/usr/bin/env python3
"""micro.py --rounds N --cpu C --model DIR --out OUT.json NAME='cmd args' ...

Runs the evidence pack's model/calls.js, model/alloc.js and model/kernels.js under each engine,
interleaved and rotated per round, and records every number the models print. Any failure
stops the run.
"""
import argparse, json, os, re, resource, shlex, statistics, subprocess, sys, time

MODELS = ["calls.js", "alloc.js", "kernels.js"]
PAT = {
    "fib": re.compile(r"^fib best_ms=([\d.]+) med_ms=([\d.]+) source_calls=(\d+) best_ns_per_source_call=([\d.]+) med_ns_per_source_call=([\d.]+)"),
    "tree-sum": re.compile(r"^tree-sum best_ms=([\d.]+) med_ms=([\d.]+) source_calls=(\d+) best_ns_per_source_call=([\d.]+) med_ns_per_source_call=([\d.]+)"),
    "alloc": re.compile(r"^alloc ([\d.]+) ns/iteration"),
    "am3": re.compile(r"^am3 ([\d.]+) ns/inner-iteration"),
    "lin_solve": re.compile(r"^lin_solve ([\d.]+) ns/inner-iteration"),
}


def run(cmd, cpu, env):
    b = resource.getrusage(resource.RUSAGE_CHILDREN)
    r = subprocess.run(["taskset", "-c", str(cpu), *cmd], capture_output=True, env=env)
    a = resource.getrusage(resource.RUSAGE_CHILDREN)
    out = r.stdout.decode("utf-8", "replace")
    if r.returncode != 0:
        sys.exit(f"FAIL {cmd}: rc={r.returncode} {r.stderr.decode('utf-8','replace')[:400]}")
    vals = {}
    for line in out.splitlines():
        for k, p in PAT.items():
            m = p.match(line)
            if m:
                if k in ("fib", "tree-sum"):
                    vals[k] = {"best_ms": float(m[1]), "med_ms": float(m[2]), "source_calls": int(m[3]),
                               "best_ns": float(m[4]), "med_ns": float(m[5])}
                else:
                    vals[k] = {"ns": float(m[1])}
    return {"cpu_ms": 1000 * ((a.ru_utime - b.ru_utime) + (a.ru_stime - b.ru_stime)), "stdout": out, "values": vals}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--rounds", type=int, default=15)
    p.add_argument("--cpu", type=int, default=1)
    p.add_argument("--model", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("engines", nargs="+")
    a = p.parse_args()
    engines = [(e.split("=", 1)[0], shlex.split(e.split("=", 1)[1])) for e in a.engines]
    env = {k: v for k, v in os.environ.items() if k not in ("NODE_OPTIONS", "BUN_OPTIONS")}
    env["SILKJS_PREPARSE_THREADS"] = "0"
    res = {"meta": {"rounds": a.rounds, "cpu": a.cpu, "engines": {n: c for n, c in engines}},
           "raw": {m: {n: [] for n, _ in engines} for m in MODELS}, "summary": {}}
    for rnd in range(a.rounds):
        for m in MODELS:
            f = rnd % len(engines)
            for n, cmd in engines[f:] + engines[:f]:
                res["raw"][m][n].append(run([*cmd, f"{a.model}/{m}"], a.cpu, env))
        summ = {}
        for m in MODELS:
            for n, rs in res["raw"][m].items():
                for k in rs[0]["values"]:
                    for field, v in rs[0]["values"][k].items():
                        if field in ("source_calls",):
                            continue
                        xs = sorted(r["values"][k][field] for r in rs)
                        summ.setdefault(k, {}).setdefault(n, {})[field] = {"min": xs[0], "median": statistics.median(xs), "max": xs[-1], "n": len(xs)}
        res["summary"] = summ
        res["meta"]["rounds_done"] = rnd + 1
        with open(a.out, "w") as fp:
            json.dump(res, fp, indent=1)
        print(f"round {rnd + 1}/{a.rounds} done {time.strftime('%H:%M:%S')}", flush=True)


if __name__ == "__main__":
    main()
