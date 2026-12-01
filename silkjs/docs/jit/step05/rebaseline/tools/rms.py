#!/usr/bin/env python3
"""rms.py --rounds 15 --cpu 1 --warm WARM_DIR --out splay-rms.json NAME='cmd args' ...

Runs WARM_DIR/w-splay-rms.js (make_rms.py) under each engine, interleaved and rotated per round,
pinned to one core, and keeps the SPLAYRMS line each run prints: Octane's SplayRMS, the sample
count, the RMS pause in ms and the SplayLatency score it gives. Any run that fails or prints no
such line fails the tool. The output keeps every run per engine and a summary (median, min, max of
the RMS pause; the SplayRMS and score of the median run)."""
import argparse, json, os, platform, shlex, statistics, subprocess, sys


def run_once(cmd, cpu, path, env):
    r = subprocess.run(["taskset", "-c", str(cpu), *cmd, path], capture_output=True, env=env)
    for line in r.stdout.decode("utf-8", "replace").splitlines():
        if line.startswith("SPLAYRMS "):
            w = line.split()[1:]
            v = dict(zip(w[0::2], w[1::2]))
            if r.returncode != 0:
                break
            return {"SplayRMS": int(v["SplayRMS"]), "samples": int(v["samples"]), "rms_ms": float(v["rms_ms"]),
                    "octane_latency_score": int(v["octane_latency_score"])}
    sys.exit(f"rms.py: {' '.join(cmd)}: rc={r.returncode}, no SPLAYRMS line; {r.stderr.decode('utf-8', 'replace')[:200]}")


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--rounds", type=int, default=15)
    p.add_argument("--cpu", type=int, default=1)
    p.add_argument("--warm", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("engines", nargs="+")
    a = p.parse_args()
    engines = [(e.split("=", 1)[0], shlex.split(e.split("=", 1)[1])) for e in a.engines]
    env = {k: v for k, v in os.environ.items() if k not in ("NODE_OPTIONS", "BUN_OPTIONS")}
    env["SILKJS_PREPARSE_THREADS"] = "0"
    path = os.path.join(a.warm, "w-splay-rms.js")
    runs = {n: [] for n, _ in engines}
    for rnd in range(a.rounds):
        f = rnd % len(engines)
        for n, cmd in engines[f:] + engines[:f]:
            runs[n].append(run_once(cmd, a.cpu, path, env))
    summary = {}
    for n, _ in engines:
        ms = [r["rms_ms"] for r in runs[n]]
        mid = sorted(runs[n], key=lambda r: r["rms_ms"])[len(ms) // 2]
        summary[n] = {"median_rms_ms": round(statistics.median(ms), 4), "min_rms_ms": min(ms), "max_rms_ms": max(ms),
                      "median_run_SplayRMS": mid["SplayRMS"], "median_run_score": mid["octane_latency_score"]}
        s = summary[n]
        print(f"{n:16} {s['median_rms_ms']:.3f} ({s['min_rms_ms']:.3f} to {s['max_rms_ms']:.3f})  "
              f"SplayRMS {s['median_run_SplayRMS']}  score {s['median_run_score']}", flush=True)
    meta = {"rounds": a.rounds, "cpu": a.cpu, "runner": path, "platform": platform.platform(),
            "engines": {n: cmd for n, cmd in engines}}
    with open(a.out, "w") as fp:
        json.dump({"meta": meta, "summary": summary, "runs": runs}, fp, indent=1)


if __name__ == "__main__":
    main()
